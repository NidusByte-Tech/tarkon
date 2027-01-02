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
use sysinfo::System;

use crate::adapters::backends::{
    check_backend_health, detect_available_backends, resolve_backend_launch_spec,
    RuntimeBackendInfo, RuntimeEngineId,
};
use crate::adapters::llama_cpp::{
    detect_llama_server_version, locate_llama_server_binary, pick_loopback_port,
    stream_chat_completion, HealthStatus,
};
use crate::adapters::platform::probe_memory_pressure;
use crate::domain::runtime::classify_runtime_error;
use crate::domain::{
    AccelerationBackend, AppError, ChatMessage, ErrorCode, InferenceOptions,
    InstalledModelManifest, RuntimeConfig, RuntimeState, RuntimeStatusSnapshot,
};

use process::EngineProcess;

/// A large model on a slow disk needs minutes. A start can be stopped at any time.
const LOAD_TIMEOUT: Duration = Duration::from_secs(5 * 60);

struct ActiveProcess {
    process: EngineProcess,
    /// The start that this process belongs to.
    start: u64,
    /// The model has loaded. Until then its start watches the process.
    ready: bool,
    model_id: String,
    engine_id: RuntimeEngineId,
    engine_name: String,
    port: u16,
    backend: AccelerationBackend,
    config: RuntimeConfig,
}

pub struct RuntimeSupervisor {
    runtimes_dir: PathBuf,
    http: Client,
    active: Mutex<Option<ActiveProcess>>,
    /// Number of the latest start or stop. An older start that is still going may not change
    /// anything any more. Changed only while `active` is locked.
    current_start: AtomicU64,
    /// A running model ended by itself and nobody was told yet.
    exit_unreported: AtomicBool,
    state: Mutex<RuntimeState>,
    last_error: Mutex<Option<String>>,
    oom_detected: AtomicBool,
    suggested_fallback: Mutex<Option<String>>,
    preflight_memory_warning: Mutex<Option<String>>,
    cached_version: Mutex<Option<(PathBuf, Option<String>)>>,
    cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    seq: AtomicU64,
}

impl RuntimeSupervisor {
    pub fn new(runtimes_dir: PathBuf) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .build()
            .expect("runtime loopback HTTP client");
        Self {
            runtimes_dir,
            http,
            active: Mutex::new(None),
            current_start: AtomicU64::new(0),
            exit_unreported: AtomicBool::new(false),
            state: Mutex::new(RuntimeState::Ready),
            last_error: Mutex::new(None),
            oom_detected: AtomicBool::new(false),
            suggested_fallback: Mutex::new(None),
            preflight_memory_warning: Mutex::new(None),
            cached_version: Mutex::new(None),
            cancel_flags: Mutex::new(HashMap::new()),
            seq: AtomicU64::new(0),
        }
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
        let binary_path = locate_llama_server_binary(&self.runtimes_dir);
        if binary_path.is_some() {
            let current = self
                .state
                .lock()
                .map(|g| *g)
                .unwrap_or(RuntimeState::Stopped);
            if current == RuntimeState::NotInstalled || current == RuntimeState::Error {
                self.set_state(RuntimeState::Ready);
                self.clear_errors();
            }
        }
        self.status()
    }

    pub fn status(&self) -> RuntimeStatusSnapshot {
        self.notice_exit();
        let binary_path = locate_llama_server_binary(&self.runtimes_dir);
        let active_guard = self.active.lock().ok();
        let (active_model_id, active_engine_id, active_engine_name, port, backend, config) =
            match active_guard.as_deref() {
                Some(Some(proc)) => (
                    Some(proc.model_id.clone()),
                    Some(proc.engine_id.as_str().to_string()),
                    Some(proc.engine_name.clone()),
                    Some(proc.port),
                    proc.backend,
                    Some(proc.config.clone()),
                ),
                _ => (None, None, None, None, AccelerationBackend::Cpu, None),
            };

        let mut current_state = self
            .state
            .lock()
            .map(|g| *g)
            .unwrap_or(RuntimeState::Stopped);

        if binary_path.is_none() && active_model_id.is_none() {
            current_state = RuntimeState::NotInstalled;
        } else if binary_path.is_some() && current_state == RuntimeState::NotInstalled {
            current_state = RuntimeState::Ready;
        }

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

        RuntimeStatusSnapshot {
            state: current_state,
            active_model_id,
            active_engine_id,
            active_engine_name,
            port,
            backend,
            binary_path: binary_path.map(|p| p.to_string_lossy().to_string()),
            binary_version,
            managed_runtime_dir: Some(
                self.runtimes_dir
                    .join("llama_cpp")
                    .to_string_lossy()
                    .to_string(),
            ),
            config,
            last_error: self.last_error.lock().ok().and_then(|g| g.clone()),
            oom_detected: self.oom_detected.load(Ordering::Relaxed),
            suggested_fallback: self.suggested_fallback.lock().ok().and_then(|g| g.clone()),
            preflight_memory_warning: self
                .preflight_memory_warning
                .lock()
                .ok()
                .and_then(|g| g.clone()),
        }
    }

    /// Starts the engine for an installed model on loopback `127.0.0.1` and waits until the model
    /// has loaded. When the start is stopped or another one takes its place, this is no error:
    /// the result is the state at that moment.
    pub async fn start_model(
        &self,
        manifest: &InstalledModelManifest,
        config: RuntimeConfig,
        backend: AccelerationBackend,
    ) -> Result<RuntimeStatusSnapshot, AppError> {
        let start = self.take_turn();
        self.while_current(start, |_| {
            self.set_state(RuntimeState::Starting);
            self.clear_errors();
            self.set_memory_warning(None);
        });

        let Err((state, error)) = self.load_model(start, manifest, config, backend).await else {
            return Ok(self.status());
        };
        let mut failed = None;
        let was_current = self.while_current(start, |active| {
            failed = active.take();
            self.set_state(state);
            self.set_error(&error.message);
        });
        drop(failed);
        if was_current {
            Err(error)
        } else {
            Ok(self.status())
        }
    }

    /// Ends the running model, or the one that is loading.
    pub fn stop_model(&self) -> Result<RuntimeStatusSnapshot, AppError> {
        self.set_state(RuntimeState::Stopping);
        let stop = self.take_turn();
        self.while_current(stop, |_| self.set_state(RuntimeState::Stopped));
        Ok(self.status())
    }

    /// True once after a running model has ended by itself. `status` then describes it.
    pub fn take_exit_report(&self) -> bool {
        self.notice_exit();
        self.exit_unreported.swap(false, Ordering::SeqCst)
    }

    /// Ends the current process and every start that is still going.
    fn take_turn(&self) -> u64 {
        let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        let start = self.current_start.fetch_add(1, Ordering::SeqCst) + 1;
        // Dropping the process ends it and waits for its end.
        *active = None;
        start
    }

    /// Runs `change` only if no later start or stop came in between, and says whether it ran.
    fn while_current(&self, start: u64, change: impl FnOnce(&mut Option<ActiveProcess>)) -> bool {
        let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        let is_current = self.current_start.load(Ordering::SeqCst) == start;
        if is_current {
            change(&mut active);
        }
        is_current
    }

    async fn load_model(
        &self,
        start: u64,
        manifest: &InstalledModelManifest,
        mut config: RuntimeConfig,
        backend: AccelerationBackend,
    ) -> Result<(), (RuntimeState, AppError)> {
        let failed = |error: AppError| (RuntimeState::Error, error);
        // Its caller drops this error, because a later start or stop has already set the state.
        let overtaken = || failed(AppError::invalid_input("The start was stopped."));

        // Pre-flight live memory & swap/pressure re-check immediately before launching the model.
        let preflight_warning = self
            .preflight_check_memory(manifest, backend)
            .map_err(failed)?;
        self.while_current(start, |_| self.set_memory_warning(preflight_warning));

        let primary_file = manifest.files.first().ok_or_else(|| {
            failed(AppError::invalid_input(
                "Installed model manifest has no model files.",
            ))
        })?;
        let model_path = Path::new(&primary_file.local_path);
        if !model_path.is_file() {
            return Err(failed(AppError::invalid_input(
                "Model file no longer exists on disk.",
            )));
        }

        let port = pick_loopback_port().map_err(failed)?;
        let launch = resolve_backend_launch_spec(
            &self.runtimes_dir,
            manifest.format,
            model_path,
            &manifest.install_dir,
            port,
            &mut config,
        )
        .map_err(|error| {
            let no_engine = error.code == ErrorCode::NotFound
                && manifest.format == crate::domain::ArtifactFormat::Gguf;
            let state = if no_engine {
                RuntimeState::NotInstalled
            } else {
                RuntimeState::Error
            };
            (state, error)
        })?;
        let engine_name = launch.engine_name;
        let engine_failed = |message: String, retryable: bool| {
            failed(AppError {
                code: ErrorCode::InternalError,
                message,
                retryable,
                details: None,
            })
        };

        let mut spawn_error = None;
        let was_current = self.while_current(start, |active| {
            match EngineProcess::spawn(Command::new(&launch.binary).args(&launch.args)) {
                Ok(process) => {
                    *active = Some(ActiveProcess {
                        process,
                        start,
                        ready: false,
                        model_id: manifest.id.clone(),
                        engine_id: launch.engine_id,
                        engine_name: engine_name.clone(),
                        port,
                        backend,
                        config,
                    });
                    self.set_state(RuntimeState::Loading);
                }
                Err(e) => spawn_error = Some(e),
            }
        });
        if !was_current {
            return Err(overtaken());
        }
        if let Some(e) = spawn_error {
            return Err(engine_failed(
                format!("Failed to spawn {engine_name}: {e}"),
                false,
            ));
        }

        // Ask the engine until it is ready, has ended, or took too long (no restarts).
        let started_at = Instant::now();
        while started_at.elapsed() < LOAD_TIMEOUT {
            let mut exit = None;
            let was_current = self.while_current(start, |active| {
                exit = active.as_mut().and_then(|proc| {
                    let status = proc.process.exit()?;
                    let log = proc.process.log().last_lines();
                    Some(self.explain_failed_start(&engine_name, &status, &log))
                });
            });
            if !was_current {
                return Err(overtaken());
            }
            if let Some(message) = exit {
                return Err(engine_failed(message, true));
            }

            match check_backend_health(&self.http, port, launch.health_strategy).await {
                HealthStatus::Ready => {
                    let was_current = self.while_current(start, |active| {
                        if let Some(proc) = active.as_mut().filter(|proc| proc.start == start) {
                            proc.ready = true;
                            // Later lines could describe requests.
                            proc.process.log().forget();
                        }
                        self.set_state(RuntimeState::Running);
                    });
                    return if was_current {
                        Ok(())
                    } else {
                        Err(overtaken())
                    };
                }
                HealthStatus::Loading | HealthStatus::Unavailable => {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
            }
        }
        Err(engine_failed(
            format!("Model load timed out waiting for {engine_name} health check."),
            true,
        ))
    }

    /// Registers a cancellation token for an in-flight inference request.
    pub fn register_inference_request(&self) -> (String, Arc<AtomicBool>, u16) {
        let req_id = format!("inf-{}", self.next_seq());
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = self.cancel_flags.lock() {
            guard.insert(req_id.clone(), Arc::clone(&flag));
        }
        let port = self
            .active
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|p| p.port))
            .unwrap_or(0);
        (req_id, flag, port)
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
        if port == 0 {
            return Err(AppError::invalid_input(
                "No local model is currently running. Start a model first.",
            ));
        }
        stream_chat_completion(&self.http, port, messages, options, cancel_flag, on_delta).await
    }

    /// Finds out whether a model that had loaded has ended by itself, a crash for example.
    fn notice_exit(&self) {
        let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        let Some(proc) = active.as_mut().filter(|proc| proc.ready) else {
            return;
        };
        let Some(status) = proc.process.exit() else {
            return;
        };
        let message = format!(
            "{} ended while the model was running ({status}). Start the model again.",
            proc.engine_name
        );
        *active = None;
        self.set_state(RuntimeState::Error);
        self.set_error(&message);
        self.exit_unreported.store(true, Ordering::SeqCst);
    }

    fn explain_failed_start(&self, engine_name: &str, status: &str, log: &str) -> String {
        let (oom, hint) = classify_runtime_error(log);
        self.oom_detected.store(oom, Ordering::Relaxed);
        if let Ok(mut fallback) = self.suggested_fallback.lock() {
            *fallback = hint;
        }
        match log.lines().last() {
            Some(line) => format!("{engine_name} exited ({status}): {line}"),
            None => format!("{engine_name} exited unexpectedly ({status})."),
        }
    }

    /// Performs a live memory, swap, and macOS memory pressure check right before launching a model.
    fn preflight_check_memory(
        &self,
        manifest: &InstalledModelManifest,
        backend: AccelerationBackend,
    ) -> Result<Option<String>, AppError> {
        const GIB: f64 = 1024.0 * 1024.0 * 1024.0;
        let mut sys = System::new();
        sys.refresh_memory();

        let total_ram = sys.total_memory();
        let avail_ram = sys.available_memory();
        let swap_total = sys.total_swap();
        let swap_used = sys.used_swap();
        let pressure = probe_memory_pressure(total_ram, avail_ram, swap_total, swap_used);

        let model_bytes = manifest.total_size_bytes;
        let estimated_need = (model_bytes as f64 * 1.15) as u64 + 512 * 1024 * 1024;

        if avail_ram == 0 && total_ram > 0 {
            return Ok(Some(format!(
                "Live available RAM could not be measured before launch; falling back to total RAM ({:.1} GiB).",
                total_ram as f64 / GIB
            )));
        }

        // Hard safety guard on CPU-only execution when live available RAM is critically below model size
        if backend == AccelerationBackend::Cpu
            && avail_ram > 0
            && model_bytes > 0
            && estimated_need > avail_ram.saturating_add(2 * 1024 * 1024 * 1024)
        {
            let msg = format!(
                "Pre-start memory check blocked launch: model requires ~{:.1} GiB but only {:.1} GiB RAM is currently available. Close other apps or choose a smaller quantization.",
                estimated_need as f64 / GIB,
                avail_ram as f64 / GIB
            );
            return Err(AppError {
                code: ErrorCode::InternalError,
                message: msg,
                retryable: true,
                details: None,
            });
        }

        let mut warnings: Vec<String> = Vec::new();
        if avail_ram > 0 && model_bytes > 0 && estimated_need > avail_ram {
            warnings.push(format!(
                "Tight memory headroom before launch: ~{:.1} GiB estimated vs {:.1} GiB live available RAM.",
                estimated_need as f64 / GIB,
                avail_ram as f64 / GIB
            ));
        }
        if matches!(pressure.as_deref(), Some("warn" | "critical")) {
            warnings.push(format!(
                "System memory pressure is {} (swap {:.1}/{:.1} GiB).",
                pressure.as_deref().unwrap_or("elevated"),
                swap_used as f64 / GIB,
                swap_total as f64 / GIB
            ));
        }

        if warnings.is_empty() {
            Ok(None)
        } else {
            Ok(Some(warnings.join(" ")))
        }
    }

    fn set_state(&self, next: RuntimeState) {
        if let Ok(mut guard) = self.state.lock() {
            *guard = next;
        }
    }

    fn set_error(&self, msg: &str) {
        if let Ok(mut guard) = self.last_error.lock() {
            *guard = Some(msg.to_string());
        }
    }

    fn set_memory_warning(&self, warning: Option<String>) {
        if let Ok(mut guard) = self.preflight_memory_warning.lock() {
            *guard = warning;
        }
    }

    fn clear_errors(&self) {
        self.oom_detected.store(false, Ordering::Relaxed);
        if let Ok(mut guard) = self.last_error.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = self.suggested_fallback.lock() {
            *guard = None;
        }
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
