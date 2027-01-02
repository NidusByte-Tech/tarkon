//! Runtime supervision, inference streaming, and benchmark commands.

use super::*;
use crate::domain::compatibility::MemoryPool;
use crate::domain::{GpuInfo, ModelSlot};

/// The graphics cards of the last hardware scan.
fn scanned_gpus(state: &AppState) -> Vec<GpuInfo> {
    let snapshot = state.last_hardware_snapshot.lock().ok();
    snapshot
        .and_then(|guard| guard.as_ref().map(|scan| scan.gpus.clone()))
        .unwrap_or_default()
}

/// Returns current local runtime supervisor status.
#[tauri::command(async)]
pub fn runtime_status(state: State<'_, AppState>) -> Result<RuntimeStatusSnapshot, AppError> {
    Ok(state.runtime.status())
}

/// Measures the memory that the models share, and what a further one could use.
#[tauri::command(async)]
pub fn runtime_memory(state: State<'_, AppState>) -> Result<Vec<MemoryPool>, AppError> {
    Ok(state.runtime.memory(&scanned_gpus(&state)))
}

/// Starts the local loopback `llama-server` for an installed model with auto-configured profile settings.
/// Without a `slot` this is the main model.
#[tauri::command]
pub async fn runtime_start(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
    profile: Option<RuntimeProfile>,
    force_cpu: Option<bool>,
    lora_path: Option<String>,
    slot: Option<ModelSlot>,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    let manifests = list_installed_models(&models_dir)?;
    let manifest = manifests
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Selected model is not installed.".to_string(),
            retryable: false,
            details: None,
        })?;

    let snapshot = state
        .last_hardware_snapshot
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let chosen_profile = profile.unwrap_or_default();
    let cpu_only = force_cpu.unwrap_or(false);
    let mut config = build_auto_config(snapshot.as_ref(), chosen_profile, cpu_only);
    config.lora_path = lora_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let backend = if cpu_only {
        AccelerationBackend::Cpu
    } else {
        snapshot
            .as_ref()
            .map(|s| s.capabilities.recommended_backend)
            .unwrap_or(AccelerationBackend::Cpu)
    };

    let gpus = scanned_gpus(&state);
    let slot = slot.unwrap_or(ModelSlot::Chat);
    let result = state
        .runtime
        .start_model(slot, &manifest, config, backend, &gpus)
        .await;
    let status = state.runtime.status();
    let _ = app.emit("runtime:state", &status);
    result.map(|_| status)
}

/// Stops the model in a slot, without one the main model.
#[tauri::command(async)]
pub fn runtime_stop(
    app: AppHandle,
    state: State<'_, AppState>,
    slot: Option<ModelSlot>,
) -> Result<RuntimeStatusSnapshot, AppError> {
    state.runtime.stop_model(slot.unwrap_or(ModelSlot::Chat));
    let status = state.runtime.status();
    let _ = app.emit("runtime:state", &status);
    Ok(status)
}

/// Rescans `app-data/runtimes/llama_cpp` and system PATH for `llama-server`.
#[tauri::command(async)]
pub fn runtime_rescan(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let status = state.runtime.rescan();
    let _ = app.emit("runtime:state", &status);
    Ok(status)
}

/// Downloads and installs the latest official `llama.cpp` release into `app-data/runtimes/llama_cpp`.
#[tauri::command]
pub async fn runtime_install_llama_cpp(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let offline_mode = {
        let guard = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        guard.offline_mode
    };
    let prefer_gpu = {
        let guard = state.last_hardware_snapshot.lock().ok();
        guard
            .as_deref()
            .and_then(|s| s.as_ref())
            .map(|s| !s.gpus.is_empty() || s.memory.is_unified_memory)
            .unwrap_or(true)
    };
    let runtimes_dir = state.runtime.runtimes_dir().to_path_buf();

    install_llama_cpp_release(
        LLAMA_CPP_RELEASES_API,
        &runtimes_dir,
        prefer_gpu,
        offline_mode,
    )
    .await?;

    let status = state.runtime.rescan();
    let _ = app.emit("runtime:state", &status);
    Ok(status)
}

/// Starts streaming local inference on the model in a slot, without one on the main model.
/// Emits `inference.delta` and `inference.done` events with monotonic sequence numbers.
#[tauri::command(async)]
pub fn inference_generate(
    app: AppHandle,
    state: State<'_, AppState>,
    messages: Vec<ChatMessage>,
    options: Option<InferenceOptions>,
    slot: Option<ModelSlot>,
) -> Result<InferenceStartResult, AppError> {
    if messages.is_empty() {
        return Err(AppError::invalid_input(
            "At least one chat message is required.",
        ));
    }

    let model = state.runtime.chat_model(slot.unwrap_or(ModelSlot::Chat))?;
    let port = model.port.unwrap_or_default();
    let (request_id, cancel_flag) = state.runtime.register_inference_request();
    let supervisor = Arc::clone(&state.runtime);
    let req_id_clone = request_id.clone();
    let opts = options.unwrap_or_default();

    tauri::async_runtime::spawn(async move {
        let res = supervisor
            .run_streaming_inference(port, &messages, &opts, &cancel_flag, |delta| {
                let seq = supervisor.next_seq();
                let _ = app.emit(
                    "inference:delta",
                    InferenceDeltaEvent {
                        seq,
                        request_id: req_id_clone.clone(),
                        delta,
                    },
                );
            })
            .await;

        let seq = supervisor.next_seq();
        match res {
            Ok(cancelled) => {
                let _ = app.emit(
                    "inference:done",
                    InferenceDoneEvent {
                        seq,
                        request_id: req_id_clone.clone(),
                        cancelled,
                        error: None,
                    },
                );
            }
            Err(err) => {
                let _ = app.emit(
                    "inference:done",
                    InferenceDoneEvent {
                        seq,
                        request_id: req_id_clone.clone(),
                        cancelled: false,
                        error: Some(err.message),
                    },
                );
            }
        }
        supervisor.finish_inference_request(&req_id_clone);
    });

    Ok(InferenceStartResult { request_id })
}

/// Cancels an active streaming inference request.
#[tauri::command(async)]
pub fn inference_cancel(state: State<'_, AppState>, request_id: String) -> Result<bool, AppError> {
    Ok(state.runtime.cancel_inference(&request_id))
}

/// Runs a local standardized benchmark (warmup + measured runs) against the model in a slot,
/// without one against the main model.
#[tauri::command]
pub async fn benchmark_run(
    app: AppHandle,
    state: State<'_, AppState>,
    warmup_runs: Option<u32>,
    measured_runs: Option<u32>,
    max_tokens: Option<u32>,
    slot: Option<ModelSlot>,
) -> Result<BenchmarkResult, AppError> {
    let model = state.runtime.chat_model(slot.unwrap_or(ModelSlot::Chat))?;
    let (Some(port), Some(model_id), Some(config)) =
        (model.port, model.active_model_id, model.config)
    else {
        return Err(AppError::invalid_input("The model has just been stopped."));
    };

    let snapshot_id = state
        .last_hardware_snapshot
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|s| s.id.clone()));

    let params = BenchmarkRunParams {
        port,
        model_id,
        backend: model.backend,
        context_size: config.context_size,
        gpu_layers: config.gpu_layers,
        hardware_snapshot_id: snapshot_id,
        warmup_runs: warmup_runs.unwrap_or(1),
        measured_runs: measured_runs.unwrap_or(3),
        max_tokens: max_tokens.unwrap_or(64),
    };

    let result = run_local_benchmark(&params, |progress| {
        let _ = app.emit("benchmark:progress", &progress);
    })
    .await?;

    save_benchmark_atomic(&state.storage.root, &result)?;
    Ok(result)
}

/// Lists saved local benchmark results.
#[tauri::command(async)]
pub fn benchmark_list(state: State<'_, AppState>) -> Result<Vec<BenchmarkResult>, AppError> {
    Ok(load_benchmarks(&state.storage.root))
}

/// Returns real detection status for all supported local inference backends (llama.cpp, MLX, ONNX).
#[tauri::command(async)]
pub fn runtime_backends(
    state: State<'_, AppState>,
) -> Result<Vec<crate::adapters::backends::RuntimeBackendInfo>, AppError> {
    Ok(state.runtime.available_backends())
}
