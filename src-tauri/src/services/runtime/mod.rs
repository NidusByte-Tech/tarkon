//! Local Runtime Supervisor managing the owned `llama-server` subprocess lifecycle and streaming inference.

pub mod installer;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Client;
use sysinfo::System;

use crate::adapters::backends::{
    detect_available_backends, locate_mlx_server_binary, RuntimeBackendInfo,
};
use crate::adapters::llama_cpp::{
    build_llama_server_args, check_health, detect_llama_server_version, find_mmproj_for_model,
    locate_llama_server_binary, pick_loopback_port, stream_chat_completion, HealthStatus,
};
use crate::adapters::platform::probe_memory_pressure;
use crate::domain::runtime::classify_runtime_error;
use crate::domain::{
    AccelerationBackend, AppError, ArtifactFormat, ChatMessage, ErrorCode, InferenceOptions,
    InstalledModelManifest, RuntimeConfig, RuntimeState, RuntimeStatusSnapshot,
};

const HEALTH_TIMEOUT: Duration = Duration::from_secs(30);

struct ActiveProcess {
    child: Child,
    model_id: String,
    port: u16,
    backend: AccelerationBackend,
    config: RuntimeConfig,
}

pub struct RuntimeSupervisor {
    runtimes_dir: PathBuf,
    http: Client,
    active: Mutex<Option<ActiveProcess>>,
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
        let binary_path = locate_llama_server_binary(&self.runtimes_dir);
        let active_guard = self.active.lock().ok();
        let (active_model_id, port, backend, config) = match active_guard.as_deref() {
            Some(Some(proc)) => (
                Some(proc.model_id.clone()),
                Some(proc.port),
                proc.backend,
                Some(proc.config.clone()),
            ),
            _ => (None, None, AccelerationBackend::Cpu, None),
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

    /// Starts `llama-server` for the selected installed model on loopback `127.0.0.1` with health checks.
    pub async fn start_model(
        &self,
        manifest: &InstalledModelManifest,
        mut config: RuntimeConfig,
        backend: AccelerationBackend,
    ) -> Result<RuntimeStatusSnapshot, AppError> {
        let _ = self.stop_model();
        self.clear_errors();
        if let Ok(mut warn) = self.preflight_memory_warning.lock() {
            *warn = None;
        }

        // Pre-flight live memory & swap/pressure re-check immediately before launching the model.
        let preflight_warning = self.preflight_check_memory(manifest, backend)?;
        if let Ok(mut warn) = self.preflight_memory_warning.lock() {
            *warn = preflight_warning;
        }

        let primary_file = manifest.files.first().ok_or_else(|| {
            AppError::invalid_input("Installed model manifest has no model files.")
        })?;
        let model_path = Path::new(&primary_file.local_path);
        if !model_path.is_file() {
            let msg = "Model file no longer exists on disk.".to_string();
            self.set_state(RuntimeState::Error);
            self.set_error(&msg);
            return Err(AppError::invalid_input(msg));
        }

        let port = pick_loopback_port()?;
        let (binary, args): (PathBuf, Vec<String>) = match manifest.format {
            ArtifactFormat::Gguf => {
                let Some(bin) = locate_llama_server_binary(&self.runtimes_dir) else {
                    self.set_state(RuntimeState::NotInstalled);
                    let msg = "llama-server binary was not found in app-data/runtimes/llama_cpp or PATH. Install a verified llama.cpp release binary first."
                        .to_string();
                    self.set_error(&msg);
                    return Err(AppError {
                        code: ErrorCode::NotFound,
                        message: msg,
                        retryable: false,
                        details: None,
                    });
                };
                if config.mmproj_path.is_none() {
                    if let Some(mmproj) = find_mmproj_for_model(model_path) {
                        config.mmproj_path = Some(mmproj.to_string_lossy().to_string());
                    }
                }
                if let Some(ref lora) = config.lora_path {
                    let trimmed = lora.trim();
                    if !trimmed.is_empty() {
                        let lora_file = Path::new(trimmed);
                        if !lora_file.is_file() {
                            let msg = format!("LoRA adapter file not found: {trimmed}");
                            self.set_state(RuntimeState::Error);
                            self.set_error(&msg);
                            return Err(AppError::invalid_input(msg));
                        }
                    }
                }
                let llama_args = build_llama_server_args(model_path, port, &config);
                (bin, llama_args)
            }
            ArtifactFormat::Mlx | ArtifactFormat::Safetensors => {
                if let Some(mlx_bin) = locate_mlx_server_binary(&self.runtimes_dir) {
                    let model_dir = model_path
                        .parent()
                        .unwrap_or_else(|| Path::new(&manifest.install_dir));
                    let mlx_args = vec![
                        "--model".to_string(),
                        model_dir.to_string_lossy().to_string(),
                        "--host".to_string(),
                        "127.0.0.1".to_string(),
                        "--port".to_string(),
                        port.to_string(),
                    ];
                    (mlx_bin, mlx_args)
                } else {
                    let msg = format!(
                        "Model format {:?} requires `mlx_lm.server` (Apple Silicon macOS: `pip install mlx-lm`) or local conversion to GGUF for llama.cpp.",
                        manifest.format
                    );
                    self.set_state(RuntimeState::Error);
                    self.set_error(&msg);
                    return Err(AppError {
                        code: ErrorCode::NotFound,
                        message: msg,
                        retryable: false,
                        details: None,
                    });
                }
            }
            ArtifactFormat::Onnx => {
                let msg = "ONNX models require an ONNX Runtime GenAI OpenAI-compatible server (`pip install onnxruntime-genai`) to execute locally."
                    .to_string();
                self.set_state(RuntimeState::Error);
                self.set_error(&msg);
                return Err(AppError {
                    code: ErrorCode::NotFound,
                    message: msg,
                    retryable: false,
                    details: None,
                });
            }
            ArtifactFormat::Other => {
                let msg = "Unsupported model artifact format for local execution.".to_string();
                self.set_state(RuntimeState::Error);
                self.set_error(&msg);
                return Err(AppError::invalid_input(msg));
            }
        };

        self.set_state(RuntimeState::Starting);
        let mut cmd = Command::new(&binary);
        cmd.args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let child = cmd.spawn().map_err(|e| {
            let msg = format!("Failed to spawn llama-server: {e}");
            self.set_state(RuntimeState::Error);
            self.set_error(&msg);
            AppError {
                code: ErrorCode::InternalError,
                message: msg,
                retryable: false,
                details: None,
            }
        })?;

        {
            let mut active = self
                .active
                .lock()
                .map_err(|_| AppError::state_lock_failed())?;
            *active = Some(ActiveProcess {
                child,
                model_id: manifest.id.clone(),
                port,
                backend,
                config,
            });
        }

        self.set_state(RuntimeState::Loading);

        // Poll /health until ready, exited, or timed out (no infinite restarts).
        let started_at = Instant::now();
        while started_at.elapsed() < HEALTH_TIMEOUT {
            if let Some(exit_msg) = self.check_unexpected_exit() {
                self.set_state(RuntimeState::Error);
                self.set_error(&exit_msg);
                return Err(AppError {
                    code: ErrorCode::InternalError,
                    message: exit_msg,
                    retryable: true,
                    details: None,
                });
            }

            match check_health(&self.http, port).await {
                HealthStatus::Ready => {
                    self.set_state(RuntimeState::Running);
                    return Ok(self.status());
                }
                HealthStatus::Loading | HealthStatus::Unavailable => {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
            }
        }

        let _ = self.stop_model();
        let timeout_msg =
            "Model load timed out waiting for llama-server /health check.".to_string();
        self.set_state(RuntimeState::Error);
        self.set_error(&timeout_msg);
        Err(AppError {
            code: ErrorCode::InternalError,
            message: timeout_msg,
            retryable: true,
            details: None,
        })
    }

    /// Safely terminates the owned `llama-server` subprocess (never kills arbitrary PIDs).
    pub fn stop_model(&self) -> Result<RuntimeStatusSnapshot, AppError> {
        self.set_state(RuntimeState::Stopping);
        if let Ok(mut guard) = self.active.lock() {
            if let Some(mut proc) = guard.take() {
                let _ = proc.child.kill();
                let _ = proc.child.wait();
            }
        }
        self.set_state(RuntimeState::Stopped);
        Ok(self.status())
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

    fn check_unexpected_exit(&self) -> Option<String> {
        let mut guard = self.active.lock().ok()?;
        let proc = guard.as_mut()?;
        match proc.child.try_wait() {
            Ok(Some(status)) => {
                let mut stderr_text = String::new();
                if let Some(mut stderr) = proc.child.stderr.take() {
                    use std::io::Read;
                    let mut buf = vec![0u8; 4096];
                    if let Ok(n) = stderr.read(&mut buf) {
                        stderr_text = String::from_utf8_lossy(&buf[..n]).trim().to_string();
                    }
                }
                let _ = guard.take();
                let (oom, hint) = classify_runtime_error(&stderr_text);
                self.oom_detected.store(oom, Ordering::Relaxed);
                if let Ok(mut fb) = self.suggested_fallback.lock() {
                    *fb = hint;
                }
                if stderr_text.is_empty() {
                    Some(format!("llama-server exited unexpectedly ({status})."))
                } else {
                    Some(format!(
                        "llama-server exited ({status}): {}",
                        stderr_text.lines().last().unwrap_or(&stderr_text)
                    ))
                }
            }
            _ => None,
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
            self.set_state(RuntimeState::Error);
            self.set_error(&msg);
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

impl Drop for RuntimeSupervisor {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(mut proc) = guard.take() {
                let _ = proc.child.kill();
                let _ = proc.child.wait();
            }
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
