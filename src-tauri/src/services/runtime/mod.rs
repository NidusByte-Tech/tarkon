//! Local Runtime Supervisor managing the owned `llama-server` subprocess lifecycle and streaming inference.

mod engine_log;
pub mod installer;
pub(crate) mod process;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Client;

use crate::adapters::backends::{
    check_backend_health, detect_available_backends, resolve_backend_launch_spec,
    BackendLaunchSpec, RuntimeBackendInfo, RuntimeEngineId,
};
use crate::adapters::llama_cpp::{
    detect_llama_server_version, locate_llama_server_binary, pick_loopback_port,
    stream_chat_completion, HealthStatus,
};
use crate::adapters::platform::read_memory;
use crate::domain::compatibility::{
    check_start, estimate_memory_need, memory_pools, MemoryNeed, MemoryPlace, MemoryPool,
    MemoryReading, MemoryShortage, ModelLoad, PlannedStart, StartCheck,
};
use crate::domain::runtime::classify_runtime_error;
use crate::domain::{
    AccelerationBackend, AppError, ArtifactFormat, ChatMessage, ErrorCode, GpuInfo,
    InferenceOptions, InstalledModelManifest, InsufficientMemoryDetails, LoadedModel, ModelSlot,
    RuntimeConfig, RuntimeState, RuntimeStatusSnapshot, SlotStatus,
};
use crate::services::gguf_inspect::{inspect_gguf_file, is_embedding_model};

use process::EngineProcess;

/// A large model on a slow disk needs minutes. A start can be stopped at any time.
const LOAD_TIMEOUT: Duration = Duration::from_secs(5 * 60);

struct ActiveProcess {
    process: EngineProcess,
    /// The start that this process belongs to.
    start: u64,
    /// The model has loaded. Until then its start watches the process.
    ready: bool,
    need: MemoryNeed,
    model_id: String,
    engine_id: RuntimeEngineId,
    engine_name: String,
    port: u16,
    backend: AccelerationBackend,
    config: RuntimeConfig,
}

/// What is known about one [`ModelSlot`].
struct Slot {
    active: Option<ActiveProcess>,
    /// Number of the latest start or stop. An earlier start may not launch a process any more.
    latest: u64,
    state: RuntimeState,
    last_error: Option<String>,
    oom_detected: bool,
    suggested_fallback: Option<String>,
    memory_warning: Option<String>,
}

impl Slot {
    fn new() -> Self {
        Self {
            active: None,
            latest: 0,
            state: RuntimeState::Ready,
            last_error: None,
            oom_detected: false,
            suggested_fallback: None,
            memory_warning: None,
        }
    }

    fn clear_errors(&mut self) {
        self.oom_detected = false;
        self.last_error = None;
        self.suggested_fallback = None;
    }

    /// Finds out whether a model that had loaded has ended by itself, a crash for example.
    fn notice_exit(&mut self) {
        let Some(proc) = self.active.as_mut().filter(|proc| proc.ready) else {
            return;
        };
        let Some(status) = proc.process.exit() else {
            return;
        };
        self.last_error = Some(format!(
            "{} ended while the model was running ({status}). Start the model again.",
            proc.engine_name
        ));
        self.active = None;
        self.state = RuntimeState::Error;
    }

    /// Ends the process and keeps the reason.
    fn fail(&mut self, message: String, retryable: bool) -> StartEnd {
        self.active = None;
        self.state = RuntimeState::Error;
        self.last_error = Some(message.clone());
        StartEnd::Failed(AppError {
            code: ErrorCode::InternalError,
            message,
            retryable,
            details: None,
        })
    }
}

/// Why a start ended before its model was ready.
enum StartEnd {
    /// It was stopped, or a later start took its place. This is no error.
    Overtaken,
    Failed(AppError),
}

impl From<AppError> for StartEnd {
    fn from(error: AppError) -> Self {
        Self::Failed(error)
    }
}

/// A start that passed every check.
struct CheckedStart {
    launch: BackendLaunchSpec,
    port: u16,
    config: RuntimeConfig,
    need: MemoryNeed,
    warning: Option<String>,
}

type MemoryReader = dyn Fn(&[GpuInfo]) -> MemoryReading + Send + Sync;

pub struct RuntimeSupervisor {
    runtimes_dir: PathBuf,
    http: Client,
    /// In the order of [`ModelSlot::ALL`].
    slots: Mutex<[Slot; 3]>,
    /// Held from the memory check until the process exists, so that two starts cannot both
    /// count on the same free memory.
    start_check: tokio::sync::Mutex<()>,
    read_memory: Arc<MemoryReader>,
    cached_version: Mutex<Option<(PathBuf, Option<String>)>>,
    cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    seq: AtomicU64,
}

impl RuntimeSupervisor {
    pub fn new(runtimes_dir: PathBuf) -> Self {
        Self::with_memory_reader(runtimes_dir, read_memory)
    }

    /// For tests that need a computer with a certain amount of free memory.
    pub fn with_memory_reader(
        runtimes_dir: PathBuf,
        read_memory: impl Fn(&[GpuInfo]) -> MemoryReading + Send + Sync + 'static,
    ) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .build()
            .expect("runtime loopback HTTP client");
        Self {
            runtimes_dir,
            http,
            slots: Mutex::new([Slot::new(), Slot::new(), Slot::new()]),
            start_check: tokio::sync::Mutex::new(()),
            read_memory: Arc::new(read_memory),
            cached_version: Mutex::new(None),
            cancel_flags: Mutex::new(HashMap::new()),
            seq: AtomicU64::new(0),
        }
    }

    fn with_slot<R>(&self, slot: ModelSlot, work: impl FnOnce(&mut Slot) -> R) -> R {
        let mut slots = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        work(&mut slots[slot as usize])
    }

    pub fn next_seq(&self) -> u64 {
        self.seq.fetch_add(1, Ordering::Relaxed) + 1
    }

    pub fn runtimes_dir(&self) -> &Path {
        &self.runtimes_dir
    }

    /// Returns real detection status for all supported local inference backends.
    pub fn available_backends(&self) -> Vec<RuntimeBackendInfo> {
        detect_available_backends(&self.runtimes_dir)
    }

    pub fn rescan(&self) -> RuntimeStatusSnapshot {
        if let Ok(mut ver) = self.cached_version.lock() {
            *ver = None;
        }
        if locate_llama_server_binary(&self.runtimes_dir).is_some() {
            for slot in ModelSlot::ALL {
                self.with_slot(slot, |slot| {
                    if matches!(slot.state, RuntimeState::NotInstalled | RuntimeState::Error) {
                        slot.state = RuntimeState::Ready;
                        slot.clear_errors();
                    }
                });
            }
        }
        self.status()
    }

    /// The engine, the main model in the `chat` slot, and every slot.
    pub fn status(&self) -> RuntimeStatusSnapshot {
        let binary_path = locate_llama_server_binary(&self.runtimes_dir);
        let binary_version = binary_path.as_ref().and_then(|path| {
            if let Ok(mut guard) = self.cached_version.lock() {
                if let Some((cached_path, cached_ver)) = guard.as_ref() {
                    if cached_path == path {
                        return cached_ver.clone();
                    }
                }
                let detected = detect_llama_server_version(path);
                *guard = Some((path.clone(), detected.clone()));
                detected
            } else {
                None
            }
        });

        let slots = ModelSlot::ALL.map(|slot| self.describe(slot, binary_path.is_some()));
        let chat = slots[ModelSlot::Chat as usize].clone();
        RuntimeStatusSnapshot {
            state: chat.state,
            active_model_id: chat.active_model_id,
            active_engine_id: chat.active_engine_id,
            active_engine_name: chat.active_engine_name,
            port: chat.port,
            backend: chat.backend,
            binary_path: binary_path.map(|path| path.to_string_lossy().to_string()),
            binary_version,
            managed_runtime_dir: Some(
                self.runtimes_dir
                    .join("llama_cpp")
                    .to_string_lossy()
                    .to_string(),
            ),
            config: chat.config,
            last_error: chat.last_error,
            oom_detected: chat.oom_detected,
            suggested_fallback: chat.suggested_fallback,
            preflight_memory_warning: chat.preflight_memory_warning,
            slots: slots.to_vec(),
        }
    }

    pub fn slot_status(&self, slot: ModelSlot) -> SlotStatus {
        self.describe(
            slot,
            locate_llama_server_binary(&self.runtimes_dir).is_some(),
        )
    }

    fn describe(&self, name: ModelSlot, engine_found: bool) -> SlotStatus {
        self.with_slot(name, |slot| {
            slot.notice_exit();
            let active = slot.active.as_ref();
            let state = match slot.state {
                _ if !engine_found && active.is_none() => RuntimeState::NotInstalled,
                RuntimeState::NotInstalled => RuntimeState::Ready,
                state => state,
            };
            SlotStatus {
                slot: name,
                state,
                active_model_id: active.map(|proc| proc.model_id.clone()),
                active_engine_id: active.map(|proc| proc.engine_id.as_str().to_string()),
                active_engine_name: active.map(|proc| proc.engine_name.clone()),
                port: active.map(|proc| proc.port),
                backend: active.map_or(AccelerationBackend::Cpu, |proc| proc.backend),
                config: active.map(|proc| proc.config.clone()),
                need: active.map(|proc| proc.need),
                last_error: slot.last_error.clone(),
                oom_detected: slot.oom_detected,
                suggested_fallback: slot.suggested_fallback.clone(),
                preflight_memory_warning: slot.memory_warning.clone(),
            }
        })
    }

    /// The memory of this computer, measured now, as a further model would find it.
    /// `gpus` are those of the last hardware scan.
    pub fn memory(&self, gpus: &[GpuInfo]) -> Vec<MemoryPool> {
        let reading = (self.read_memory)(gpus);
        let (mut running, mut loading) = (MemoryNeed::default(), MemoryNeed::default());
        for slot in ModelSlot::ALL {
            self.with_slot(slot, |slot| {
                if let Some(proc) = &slot.active {
                    let sum = if proc.ready {
                        &mut running
                    } else {
                        &mut loading
                    };
                    *sum = sum.plus(proc.need);
                }
            });
        }
        memory_pools(&reading, running, loading)
    }

    /// The running model of a slot that can answer messages.
    pub fn chat_model(&self, slot: ModelSlot) -> Result<SlotStatus, AppError> {
        if slot == ModelSlot::Embedding {
            return Err(AppError::invalid_input(
                "An embedding model turns text into vectors and cannot answer messages.",
            ));
        }
        let status = self.slot_status(slot);
        if status.state != RuntimeState::Running {
            return Err(AppError::invalid_input(
                "No local model is currently running. Start a model first.",
            ));
        }
        Ok(status)
    }

    /// Starts the engine for an installed model on loopback `127.0.0.1` and waits until the model
    /// has loaded. Everything is checked before the slot's current model is stopped, so a refused
    /// start leaves it running. When the start is stopped or a later one takes its place, this is
    /// no error: the result is the state at that moment.
    ///
    /// `gpus` are those of the last hardware scan.
    pub async fn start_model(
        &self,
        slot: ModelSlot,
        manifest: &InstalledModelManifest,
        config: RuntimeConfig,
        backend: AccelerationBackend,
        gpus: &[GpuInfo],
    ) -> Result<SlotStatus, AppError> {
        let start = self.with_slot(slot, |slot| {
            slot.latest += 1;
            slot.notice_exit();
            if slot.active.is_none() {
                slot.state = RuntimeState::Starting;
                slot.clear_errors();
                slot.memory_warning = None;
            }
            slot.latest
        });

        let launched = {
            let _one_at_a_time = self.start_check.lock().await;
            match self.check(slot, manifest, config, backend, gpus).await {
                Ok(checked) => self.launch(slot, start, manifest, backend, checked),
                Err(error) => Err(self.refuse(slot, start, manifest.format, error)),
            }
        };
        let result = match launched {
            Ok(launch) => self.wait_until_loaded(slot, start, &launch).await,
            Err(end) => Err(end),
        };
        match result {
            Ok(()) | Err(StartEnd::Overtaken) => Ok(self.slot_status(slot)),
            Err(StartEnd::Failed(error)) => Err(error),
        }
    }

    /// Ends the slot's model, whether it runs or still loads.
    pub fn stop_model(&self, slot: ModelSlot) -> SlotStatus {
        self.with_slot(slot, |slot| {
            slot.latest += 1;
            // Dropping the process ends it and waits for its end.
            slot.active = None;
            slot.state = RuntimeState::Stopped;
        });
        self.slot_status(slot)
    }

    /// State and model of every slot, cheap enough to look for changes all the time. Also notices
    /// a model that has ended by itself.
    pub fn slot_states(&self) -> [(RuntimeState, Option<String>); 3] {
        ModelSlot::ALL.map(|slot| {
            self.with_slot(slot, |slot| {
                slot.notice_exit();
                let model_id = slot.active.as_ref().map(|proc| proc.model_id.clone());
                (slot.state, model_id)
            })
        })
    }

    /// Finds out how the model would be started, and whether there is memory for it.
    async fn check(
        &self,
        slot: ModelSlot,
        manifest: &InstalledModelManifest,
        mut config: RuntimeConfig,
        backend: AccelerationBackend,
        gpus: &[GpuInfo],
    ) -> Result<CheckedStart, AppError> {
        let primary_file = manifest.files.first().ok_or_else(|| {
            AppError::invalid_input("Installed model manifest has no model files.")
        })?;
        let model_path = PathBuf::from(&primary_file.local_path);
        if !model_path.is_file() {
            return Err(AppError::invalid_input(
                "Model file no longer exists on disk.",
            ));
        }
        if slot == ModelSlot::Embedding && !is_embedding_model(manifest) {
            return Err(AppError::invalid_input(
                "This model cannot turn text into vectors. Choose an embedding model in GGUF format.",
            ));
        }

        let port = pick_loopback_port()?;
        let mut launch = resolve_backend_launch_spec(
            &self.runtimes_dir,
            manifest.format,
            &model_path,
            &manifest.install_dir,
            port,
            &mut config,
        )?;
        if launch.engine_id == RuntimeEngineId::LlamaCpp {
            // Its answers name the model. Without an alias that would be the path of the file.
            launch
                .args
                .extend(["--alias".to_string(), manifest.id.clone()]);
        }
        if slot == ModelSlot::Embedding {
            launch.args.push("--embeddings".to_string());
        }

        let (need, reading) = {
            let read_memory = Arc::clone(&self.read_memory);
            let (manifest, config, gpus) = (manifest.clone(), config.clone(), gpus.to_vec());
            tokio::task::spawn_blocking(move || {
                let need = estimate_need(&manifest, &model_path, &config, backend);
                (need, read_memory(&gpus))
            })
            .await
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("The memory check failed: {e}"),
                retryable: true,
                details: None,
            })?
        };
        let warning = self.check_memory(slot, manifest, need, &reading)?;
        Ok(CheckedStart {
            launch,
            port,
            config,
            need: if reading.unified { need.in_ram() } else { need },
            warning,
        })
    }

    /// Compares the model with the free memory and the models in the other slots.
    fn check_memory(
        &self,
        slot: ModelSlot,
        manifest: &InstalledModelManifest,
        need: MemoryNeed,
        reading: &MemoryReading,
    ) -> Result<Option<String>, AppError> {
        let mut planned = PlannedStart {
            need,
            reading,
            replaced: MemoryNeed::default(),
            loading: MemoryNeed::default(),
            running: MemoryNeed::default(),
            only_model: slot == ModelSlot::Chat,
        };
        let mut loaded_models = Vec::new();
        for other in ModelSlot::ALL {
            let found = self.with_slot(other, |state| {
                state.notice_exit();
                let proc = state.active.as_ref()?;
                Some((proc.model_id.clone(), proc.need, proc.ready))
            });
            let Some((model_id, other_need, ready)) = found else {
                continue;
            };
            if other == slot {
                planned.replaced = other_need;
                continue;
            }
            if model_id == manifest.id {
                return Err(AppError::invalid_input(
                    "This model is already running in another slot.",
                ));
            }
            planned.only_model = false;
            let sum = if ready {
                &mut planned.running
            } else {
                &mut planned.loading
            };
            *sum = sum.plus(other_need);
            loaded_models.push(LoadedModel {
                slot: other,
                model_id,
                need_bytes: other_need.total(),
            });
        }

        let mut warnings = Vec::new();
        match check_start(&planned) {
            StartCheck::Fits => {}
            StartCheck::Tight(shortage) => warnings.push(format!(
                "{} It may run slowly.",
                describe_shortage(&shortage)
            )),
            StartCheck::Refused(shortage) => {
                return Err(insufficient_memory(shortage, loaded_models));
            }
        }
        if reading.ram_free_bytes.is_none() {
            warnings.push("The free main memory could not be measured.".to_string());
        }
        warnings.extend(reading.pressure.clone());
        Ok((!warnings.is_empty()).then(|| warnings.join(" ")))
    }

    /// Ends a start that did not pass its check. A model that runs in the slot stays untouched.
    /// Missing memory is no fault of the slot: only the caller gets to know, with the details.
    fn refuse(
        &self,
        slot: ModelSlot,
        start: u64,
        format: ArtifactFormat,
        error: AppError,
    ) -> StartEnd {
        self.with_slot(slot, |slot| {
            if slot.latest != start {
                return StartEnd::Overtaken;
            }
            if slot.active.is_none() {
                slot.state = match error.code {
                    ErrorCode::InsufficientMemory => RuntimeState::Stopped,
                    ErrorCode::NotFound if format == ArtifactFormat::Gguf => {
                        RuntimeState::NotInstalled
                    }
                    _ => RuntimeState::Error,
                };
                if slot.state != RuntimeState::Stopped {
                    slot.last_error = Some(error.message.clone());
                }
            }
            StartEnd::Failed(error)
        })
    }

    /// Puts the new process in the place of the slot's current one.
    fn launch(
        &self,
        slot: ModelSlot,
        start: u64,
        manifest: &InstalledModelManifest,
        backend: AccelerationBackend,
        checked: CheckedStart,
    ) -> Result<BackendLaunchSpec, StartEnd> {
        self.with_slot(slot, |slot| {
            if slot.latest != start {
                return Err(StartEnd::Overtaken);
            }
            let launch = checked.launch;
            // The old process has to end first, because the new one needs its memory.
            slot.active = None;
            slot.clear_errors();
            slot.memory_warning = checked.warning;
            match EngineProcess::spawn(Command::new(&launch.binary).args(&launch.args)) {
                Ok(process) => {
                    slot.active = Some(ActiveProcess {
                        process,
                        start,
                        ready: false,
                        need: checked.need,
                        model_id: manifest.id.clone(),
                        engine_id: launch.engine_id,
                        engine_name: launch.engine_name.clone(),
                        port: checked.port,
                        backend,
                        config: checked.config,
                    });
                    slot.state = RuntimeState::Loading;
                    Ok(launch)
                }
                Err(e) => Err(slot.fail(
                    format!("Failed to spawn {}: {e}", launch.engine_name),
                    false,
                )),
            }
        })
    }

    /// Asks the engine until it is ready, has ended, or took too long (no restarts).
    async fn wait_until_loaded(
        &self,
        slot: ModelSlot,
        start: u64,
        launch: &BackendLaunchSpec,
    ) -> Result<(), StartEnd> {
        // The process may have been stopped or replaced since the last look.
        let own = |slot: &mut Slot| match slot.active.as_ref() {
            Some(proc) if proc.start == start => Ok(proc.port),
            _ => Err(StartEnd::Overtaken),
        };
        let engine_name = &launch.engine_name;
        let started_at = Instant::now();
        while started_at.elapsed() < LOAD_TIMEOUT {
            let port = self.with_slot(slot, |slot| {
                let port = own(slot)?;
                let ended = slot.active.as_mut().and_then(|proc| {
                    let status = proc.process.exit()?;
                    Some((status, proc.process.log().last_lines()))
                });
                let Some((status, log)) = ended else {
                    return Ok(port);
                };
                let (oom, hint) = classify_runtime_error(&log);
                slot.oom_detected = oom;
                slot.suggested_fallback = hint;
                let message = match log.lines().last() {
                    Some(line) => format!("{engine_name} exited ({status}): {line}"),
                    None => format!("{engine_name} exited unexpectedly ({status})."),
                };
                Err(slot.fail(message, true))
            })?;

            match check_backend_health(&self.http, port, launch.health_strategy).await {
                HealthStatus::Ready => {
                    return self.with_slot(slot, |slot| {
                        own(slot)?;
                        if let Some(proc) = slot.active.as_mut() {
                            proc.ready = true;
                            // Later lines could describe requests.
                            proc.process.log().forget();
                        }
                        slot.state = RuntimeState::Running;
                        Ok(())
                    });
                }
                HealthStatus::Loading | HealthStatus::Unavailable => {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
            }
        }
        self.with_slot(slot, |slot| {
            own(slot)?;
            Err(slot.fail(
                format!("Model load timed out waiting for {engine_name} health check."),
                true,
            ))
        })
    }

    /// Registers a cancellation token for an in-flight inference request.
    pub fn register_inference_request(&self) -> (String, Arc<AtomicBool>) {
        let req_id = format!("inf-{}", self.next_seq());
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = self.cancel_flags.lock() {
            guard.insert(req_id.clone(), Arc::clone(&flag));
        }
        (req_id, flag)
    }

    pub fn cancel_inference(&self, request_id: &str) -> bool {
        if let Ok(guard) = self.cancel_flags.lock() {
            if let Some(flag) = guard.get(request_id) {
                flag.store(true, Ordering::SeqCst);
                return true;
            }
        }
        false
    }

    pub fn finish_inference_request(&self, request_id: &str) {
        if let Ok(mut guard) = self.cancel_flags.lock() {
            guard.remove(request_id);
        }
    }

    pub async fn run_streaming_inference<F>(
        &self,
        port: u16,
        messages: &[ChatMessage],
        options: &InferenceOptions,
        cancel_flag: &AtomicBool,
        on_delta: F,
    ) -> Result<bool, AppError>
    where
        F: FnMut(String),
    {
        stream_chat_completion(&self.http, port, messages, options, cancel_flag, on_delta).await
    }
}

/// Memory for the model file with the settings that it will really be started with.
fn estimate_need(
    manifest: &InstalledModelManifest,
    model_path: &Path,
    config: &RuntimeConfig,
    backend: AccelerationBackend,
) -> MemoryNeed {
    let dims = inspect_gguf_file(model_path)
        .ok()
        .map(|report| report.architecture_dims());
    let extra_files = [&config.mmproj_path, &config.lora_path];
    let extra_bytes = extra_files
        .into_iter()
        .flatten()
        // `total_size_bytes` already contains the installed files.
        .filter(|path| !manifest.files.iter().any(|file| &file.local_path == *path))
        .filter_map(|path| std::fs::metadata(path).ok())
        .map(|meta| meta.len())
        .sum();
    estimate_memory_need(&ModelLoad {
        weight_bytes: manifest.total_size_bytes,
        extra_bytes,
        quantization: manifest.quantization.as_deref(),
        dims: dims.as_ref(),
        context_tokens: config.context_size,
        gpu_layers: if backend == AccelerationBackend::Cpu {
            0
        } else {
            config.gpu_layers
        },
    })
}

fn describe_shortage(shortage: &MemoryShortage) -> String {
    let gib = |bytes: u64| bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    let place = match shortage.place {
        MemoryPlace::Gpu => "GPU memory",
        MemoryPlace::Ram => "main memory",
    };
    let need = gib(shortage.need_bytes);
    match shortage.usable_bytes {
        Some(usable) => format!(
            "The model needs about {need:.1} GiB of {place}, but only {:.1} GiB can be used.",
            gib(usable)
        ),
        None => format!(
            "The model needs about {need:.1} GiB of {place}, and how much is free is not known."
        ),
    }
}

fn insufficient_memory(shortage: MemoryShortage, loaded_models: Vec<LoadedModel>) -> AppError {
    let advice = if shortage.fits_on_processor {
        "It can run on the processor, which is much slower."
    } else if loaded_models.is_empty() {
        "Close other programs or choose a smaller model."
    } else {
        "Stop another model or choose a smaller one."
    };
    AppError {
        code: ErrorCode::InsufficientMemory,
        message: format!("{} {advice}", describe_shortage(&shortage)),
        retryable: true,
        details: serde_json::to_string(&InsufficientMemoryDetails {
            shortage,
            loaded_models,
        })
        .ok(),
    }
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    #[tokio::test]
    async fn streams_tokens_from_loopback_mock_server_and_supports_cancel() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = socket.read(&mut buf).await;
            let body = concat!(
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hello \"}}]}\n\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"NidusByte\"}}]}\n\n",
                "data: [DONE]\n\n"
            );
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(resp.as_bytes()).await;
            let _ = socket.shutdown().await;
        });

        let tmp = tempfile::tempdir().unwrap();
        let supervisor = RuntimeSupervisor::new(tmp.path().to_path_buf());
        let cancel = AtomicBool::new(false);
        let mut collected = String::new();

        let cancelled = supervisor
            .run_streaming_inference(
                port,
                &[ChatMessage {
                    role: "user".to_string(),
                    content: "Hi".to_string(),
                    images: Vec::new(),
                }],
                &InferenceOptions::default(),
                &cancel,
                |delta| collected.push_str(&delta),
            )
            .await
            .expect("streaming should succeed");

        assert!(!cancelled);
        assert_eq!(collected, "Hello NidusByte");
    }
}
