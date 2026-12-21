use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::adapters::credentials;
use crate::domain::runtime::build_auto_config;
use crate::domain::{
    AccelerationBackend, AppError, AppInfo, BenchmarkResult, CatalogArtifactFile,
    CatalogModelDetails, CatalogSearchRequest, CatalogSearchResponse, ChatMessage,
    CompatibilityReport, DownloadJob, ErrorCode, HardwareSnapshot, HfTokenStatus,
    InferenceDeltaEvent, InferenceDoneEvent, InferenceOptions, InferenceStartResult,
    InstallationPlan, InstalledModelManifest, ModelProvenance, RuntimeProfile,
    RuntimeStatusSnapshot, Settings, SettingsPatch,
};
use crate::services::api_server::{ApiServerStartConfig, ApiServerStatus};
use crate::services::benchmark::{
    load_benchmarks, run_local_benchmark, save_benchmark_atomic, BenchmarkRunParams,
};
use crate::services::chats::{
    append_training_example, delete_chat_session, list_chat_sessions, load_all_model_prefs,
    save_chat_session, save_model_prefs, training_dataset_status as read_training_dataset_status,
    ChatSession, ModelPreferences, TrainingDatasetStatus,
};
use crate::services::compatibility::{create_installation_plan, evaluate_repo_compatibility};
use crate::services::downloads::StartDownloadParams;
use crate::services::hardware::perform_hardware_scan;
use crate::services::models::{delete_installed_model, import_local_gguf, list_installed_models};
use crate::services::offline::{export_offline_bundle, import_offline_bundle, OfflineExportResult};
use crate::services::runtime::installer::{install_llama_cpp_release, LLAMA_CPP_RELEASES_API};
use crate::services::system::set_os_autostart;
use crate::services::updater::{
    check_github_release, download_and_open_update, AppUpdateInfo, DownloadedUpdateInfo,
    DEFAULT_GITHUB_API_BASE,
};
use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareUpdatedEvent {
    pub seq: u64,
    pub snapshot: HardwareSnapshot,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUpdateCheckResult {
    pub model_id: String,
    pub repo_id: String,
    pub current_commit_sha: String,
    pub latest_commit_sha: Option<String>,
    pub has_update: bool,
    pub matching_files: Vec<CatalogArtifactFile>,
}

/// Returns basic runtime application metadata.
#[tauri::command]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "Tarkon".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        stage: "stage-9-release-ready".to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    })
}

/// Returns current application settings.
#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Result<Settings, AppError> {
    let guard = state
        .settings
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    Ok(guard.clone())
}

/// Applies a typed settings patch, persists atomically to `settings.json`, and returns updated settings.
#[tauri::command]
pub fn settings_update(
    state: State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<Settings, AppError> {
    if let Some(ref custom_dir) = patch.models_dir {
        let trimmed = custom_dir.trim();
        if !trimmed.is_empty() && trimmed.contains("..") {
            return Err(AppError::invalid_input(
                "Custom models directory path cannot contain parent traversal segments.",
            ));
        }
    }

    if let Some(autostart_enabled) = patch.launch_at_login {
        set_os_autostart(autostart_enabled)?;
    }

    let updated = {
        let mut guard = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        guard.apply_patch(patch);
        guard.clone()
    };

    state.storage.save_settings_atomic(&updated)?;
    Ok(updated)
}

use crate::adapters::platform::is_snapshot_stale;

/// Maximum age (seconds) for reusing a cached `HardwareSnapshot` before re-scanning live RAM/VRAM.
const HARDWARE_SNAPSHOT_TTL_SECS: u64 = 30;

/// Scans local hardware (CPU, GPU, RAM/VRAM, target disk) and emits `hardware.updated`.
#[tauri::command]
pub fn hardware_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    force: Option<bool>,
) -> Result<HardwareSnapshot, AppError> {
    let force_scan = force.unwrap_or(false);

    if !force_scan {
        let cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(snapshot) = cached.clone() {
            if !is_snapshot_stale(&snapshot.captured_at, HARDWARE_SNAPSHOT_TTL_SECS) {
                return Ok(snapshot);
            }
        }
    }

    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.models_dir.clone()
    };

    let snapshot = perform_hardware_scan(models_dir.as_deref());

    {
        let mut cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        *cached = Some(snapshot.clone());
    }

    let seq = state.hardware_event_seq.fetch_add(1, Ordering::Relaxed) + 1;
    let _ = app.emit(
        "hardware:updated",
        HardwareUpdatedEvent {
            seq,
            snapshot: snapshot.clone(),
        },
    );

    Ok(snapshot)
}

/// Searches the official Hugging Face Hub API with TTL caching and offline-mode enforcement.
#[tauri::command]
pub async fn catalog_search(
    state: State<'_, AppState>,
    request: CatalogSearchRequest,
) -> Result<CatalogSearchResponse, AppError> {
    let offline_mode = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.offline_mode
    };
    let token = credentials::get_hf_token().ok().flatten();
    state
        .catalog
        .search(&request, offline_mode, token.as_deref())
        .await
}

/// Fetches model metadata, GGUF/Safetensors file tree, and sanitized README excerpt from Hugging Face.
#[tauri::command]
pub async fn catalog_details(
    state: State<'_, AppState>,
    repo_id: String,
    revision: Option<String>,
    force_refresh: Option<bool>,
) -> Result<CatalogModelDetails, AppError> {
    let offline_mode = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.offline_mode
    };
    let token = credentials::get_hf_token().ok().flatten();
    state
        .catalog
        .details(
            &repo_id,
            revision.as_deref(),
            force_refresh.unwrap_or(false),
            offline_mode,
            token.as_deref(),
        )
        .await
}

fn get_or_scan_hardware(state: &State<'_, AppState>) -> Result<HardwareSnapshot, AppError> {
    {
        let cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(snapshot) = cached.clone() {
            if !is_snapshot_stale(&snapshot.captured_at, HARDWARE_SNAPSHOT_TTL_SECS) {
                return Ok(snapshot);
            }
        }
    }

    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.models_dir.clone()
    };
    let snapshot = perform_hardware_scan(models_dir.as_deref());
    {
        let mut cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        *cached = Some(snapshot.clone());
    }
    Ok(snapshot)
}

/// Clears all cached Hugging Face catalog search and detail entries.
#[tauri::command]
pub fn catalog_clear_cache(state: State<'_, AppState>) -> Result<bool, AppError> {
    state.catalog.clear_all_cache();
    Ok(true)
}

/// Evaluates all executable artifact groups in a repository against local hardware.
#[tauri::command]
pub fn compatibility_evaluate(
    state: State<'_, AppState>,
    repo_id: String,
    files: Vec<CatalogArtifactFile>,
    profile: Option<RuntimeProfile>,
    task: Option<String>,
) -> Result<CompatibilityReport, AppError> {
    let snapshot = get_or_scan_hardware(&state)?;
    let chosen_profile = profile.unwrap_or_default();
    let chosen_task = task.unwrap_or_else(|| "general-chat".to_string());
    Ok(evaluate_repo_compatibility(
        &repo_id,
        &files,
        &snapshot,
        chosen_profile,
        &chosen_task,
    ))
}

/// Returns a structured Hardware Intelligence summary derived from the real OS hardware scan.
#[tauri::command]
pub fn hardware_intelligence(
    state: State<'_, AppState>,
) -> Result<crate::domain::compatibility::HardwareIntelligenceSummary, AppError> {
    let snapshot = get_or_scan_hardware(&state)?;
    Ok(crate::domain::compatibility::summarize_hardware_intelligence(&snapshot))
}

/// Inspects an installed GGUF model's real header dimensions to compute exact KV-cache memory,
/// recommended `--n-gpu-layers`, multi-GPU tensor split status, and max safe context window.
#[tauri::command]
pub fn compatibility_inspect_installed(
    state: State<'_, AppState>,
    model_id: String,
    context_tokens: Option<u32>,
    kv_cache_q8: Option<bool>,
) -> Result<crate::domain::compatibility::InstalledModelHardwarePlan, AppError> {
    let snapshot = get_or_scan_hardware(&state)?;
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
    let model = manifests
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Selected model was not found in local library.".to_string(),
            retryable: false,
            details: None,
        })?;
    let primary_file = model
        .files
        .first()
        .ok_or_else(|| AppError::invalid_input("Selected model has no installed files."))?;
    let report = crate::services::gguf_inspect::inspect_gguf_file(std::path::Path::new(
        &primary_file.local_path,
    ))?;
    let dims = crate::domain::compatibility::GgufArchitectureDims {
        block_count: report.block_count.unwrap_or(32),
        head_count: report.head_count,
        head_count_kv: report.head_count_kv,
        key_length: report.key_length,
        value_length: report.value_length,
        embedding_length: report.embedding_length,
        native_context_length: report.context_length,
    };
    Ok(crate::domain::compatibility::evaluate_installed_gguf_plan(
        &model.id,
        model.total_size_bytes,
        model.quantization.as_deref(),
        &dims,
        &snapshot,
        context_tokens.unwrap_or(4096),
        kv_cache_q8.unwrap_or(false),
    ))
}

/// Generates a transparent installation plan (files, disk budget, backend, context) for an artifact group.
#[tauri::command]
pub fn installation_plan(
    state: State<'_, AppState>,
    repo_id: String,
    commit_sha: Option<String>,
    group_id: String,
    files: Vec<CatalogArtifactFile>,
    profile: Option<RuntimeProfile>,
) -> Result<InstallationPlan, AppError> {
    let snapshot = get_or_scan_hardware(&state)?;
    create_installation_plan(
        &repo_id,
        commit_sha,
        &group_id,
        &files,
        &snapshot,
        profile.unwrap_or_default(),
    )
}

/// Returns whether a Hugging Face token is stored in the OS keychain (never returns the token itself).
#[tauri::command]
pub fn hf_token_status() -> Result<HfTokenStatus, AppError> {
    Ok(HfTokenStatus {
        configured: credentials::has_hf_token()?,
    })
}

/// Saves an optional Hugging Face access token into the OS credential store.
#[tauri::command]
pub fn hf_token_set(token: String) -> Result<HfTokenStatus, AppError> {
    credentials::set_hf_token(&token)?;
    Ok(HfTokenStatus { configured: true })
}

/// Removes the stored Hugging Face token and purges authenticated catalog cache entries.
#[tauri::command]
pub fn hf_token_remove(state: State<'_, AppState>) -> Result<HfTokenStatus, AppError> {
    credentials::remove_hf_token()?;
    state.catalog.clear_authenticated_cache();
    Ok(HfTokenStatus { configured: false })
}

/// Starts an asynchronous resumable download and installation job.
#[tauri::command]
pub fn installation_start(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    commit_sha: Option<String>,
    group_id: String,
    files: Vec<CatalogArtifactFile>,
) -> Result<DownloadJob, AppError> {
    let (offline_mode, models_dir) = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        (
            settings.offline_mode,
            state
                .storage
                .models_dir_or_override(settings.models_dir.as_deref()),
        )
    };

    let resolved_commit_sha = commit_sha
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main")
        .to_string();

    // Enforce revision-bound license acceptance before enqueuing any Hugging Face download.
    crate::services::licenses::verify_license_acceptance(
        &state.storage.root,
        &repo_id,
        &resolved_commit_sha,
    )?;

    let job = state.downloads.enqueue_download(
        StartDownloadParams {
            repo_id,
            commit_sha: resolved_commit_sha,
            group_id,
            files,
        },
        offline_mode,
    )?;

    let manager = Arc::clone(&state.downloads);
    let job_id = job.id.clone();
    let token = credentials::get_hf_token().ok().flatten();

    tauri::async_runtime::spawn(async move {
        let _ = manager
            .run_job(&job_id, &models_dir, token.as_deref(), |payload| {
                let _ = app.emit("download:progress", &payload);
                let _ = app.emit("download:state", &payload);
            })
            .await;
    });

    Ok(job)
}

#[tauri::command]
pub fn downloads_list(state: State<'_, AppState>) -> Result<Vec<DownloadJob>, AppError> {
    Ok(state.downloads.list_jobs())
}

#[tauri::command]
pub fn download_pause(state: State<'_, AppState>, job_id: String) -> Result<DownloadJob, AppError> {
    state.downloads.pause_job(&job_id)
}

#[tauri::command]
pub fn download_resume(
    app: AppHandle,
    state: State<'_, AppState>,
    job_id: String,
) -> Result<DownloadJob, AppError> {
    let (offline_mode, models_dir) = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        (
            settings.offline_mode,
            state
                .storage
                .models_dir_or_override(settings.models_dir.as_deref()),
        )
    };

    let job = state.downloads.prepare_resume(&job_id, offline_mode)?;
    let manager = Arc::clone(&state.downloads);
    let token = credentials::get_hf_token().ok().flatten();

    tauri::async_runtime::spawn(async move {
        let _ = manager
            .run_job(&job_id, &models_dir, token.as_deref(), |payload| {
                let _ = app.emit("download:progress", &payload);
                let _ = app.emit("download:state", &payload);
            })
            .await;
    });

    Ok(job)
}

#[tauri::command]
pub fn download_cancel(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<DownloadJob, AppError> {
    state.downloads.cancel_job(&job_id)
}

/// Returns all locally installed models from disk manifests (zero mocks).
#[tauri::command]
pub fn models_list(state: State<'_, AppState>) -> Result<Vec<InstalledModelManifest>, AppError> {
    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    list_installed_models(&models_dir)
}

/// Imports a local model file into the library with `provenance: local` (external file is never deleted).
#[tauri::command]
pub async fn models_import_local(
    state: State<'_, AppState>,
    source_path: String,
) -> Result<InstalledModelManifest, AppError> {
    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    tokio::task::spawn_blocking(move || import_local_gguf(&models_dir, &source_path))
        .await
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Local import background task failed: {e}"),
            retryable: false,
            details: None,
        })?
}

/// Deletes an installed model record (requires explicit `confirm: true` and model must not be running).
#[tauri::command]
pub fn models_delete(
    state: State<'_, AppState>,
    model_id: String,
    confirm: bool,
) -> Result<bool, AppError> {
    if state.runtime.status().active_model_id.as_deref() == Some(model_id.as_str()) {
        return Err(AppError::invalid_input(
            "Stop the currently running model in Playground before deleting it.",
        ));
    }

    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    delete_installed_model(&models_dir, &model_id, confirm)
}

/// Checks Hugging Face Hub for a newer commit SHA without overwriting the existing revision.
#[tauri::command]
pub async fn models_check_update(
    state: State<'_, AppState>,
    model_id: String,
) -> Result<ModelUpdateCheckResult, AppError> {
    let (offline_mode, models_dir) = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        (
            settings.offline_mode,
            state
                .storage
                .models_dir_or_override(settings.models_dir.as_deref()),
        )
    };

    if offline_mode {
        return Err(AppError {
            code: ErrorCode::OfflineBlocked,
            message: "Offline Mode is enabled. Disable Offline Mode to check for model updates."
                .to_string(),
            retryable: false,
            details: None,
        });
    }

    let model = list_installed_models(&models_dir)?
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Installed model was not found.".to_string(),
            retryable: false,
            details: None,
        })?;

    if model.provenance != ModelProvenance::Huggingface {
        return Err(AppError::invalid_input(
            "Revision update checks apply only to models installed from Hugging Face.",
        ));
    }

    let token = credentials::get_hf_token().ok().flatten();
    let latest = state
        .catalog
        .details(&model.repo_id, None, true, false, token.as_deref())
        .await?;

    let has_update = latest
        .commit_sha
        .as_deref()
        .map(|sha| !sha.eq_ignore_ascii_case(&model.commit_sha))
        .unwrap_or(false);

    let installed_rel_paths: std::collections::HashSet<&str> = model
        .files
        .iter()
        .map(|f| f.relative_path.as_str())
        .collect();
    let matching_files: Vec<CatalogArtifactFile> = latest
        .files
        .into_iter()
        .filter(|f| installed_rel_paths.contains(f.path.as_str()))
        .collect();

    Ok(ModelUpdateCheckResult {
        model_id: model.id,
        repo_id: model.repo_id,
        current_commit_sha: model.commit_sha,
        latest_commit_sha: latest.commit_sha,
        has_update,
        matching_files,
    })
}

/// Exports an installed model into a SHA-256 verified offline bundle (no tokens, chats, or logs).
#[tauri::command]
pub async fn offline_export(
    state: State<'_, AppState>,
    model_id: String,
    target_dir: Option<String>,
) -> Result<OfflineExportResult, AppError> {
    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    let app_data_root = state.storage.root.clone();
    let exports_dir = state.storage.root.join("exports");
    tokio::task::spawn_blocking(move || {
        export_offline_bundle(
            &models_dir,
            &exports_dir,
            &app_data_root,
            &model_id,
            target_dir.as_deref(),
        )
    })
    .await
    .map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Offline export background task failed: {e}"),
        retryable: false,
        details: None,
    })?
}

/// Imports a verified offline bundle completely offline (enforces path safety and SHA-256).
#[tauri::command]
pub async fn offline_import(
    state: State<'_, AppState>,
    bundle_dir: String,
) -> Result<InstalledModelManifest, AppError> {
    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        state
            .storage
            .models_dir_or_override(settings.models_dir.as_deref())
    };
    tokio::task::spawn_blocking(move || import_offline_bundle(&models_dir, &bundle_dir))
        .await
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Offline import background task failed: {e}"),
            retryable: false,
            details: None,
        })?
}

/// Returns current local runtime supervisor status.
#[tauri::command]
pub fn runtime_status(state: State<'_, AppState>) -> Result<RuntimeStatusSnapshot, AppError> {
    Ok(state.runtime.status())
}

/// Starts the local loopback `llama-server` for an installed model with auto-configured profile settings.
#[tauri::command]
pub async fn runtime_start(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
    profile: Option<RuntimeProfile>,
    force_cpu: Option<bool>,
    lora_path: Option<String>,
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

    let result = state.runtime.start_model(&manifest, config, backend).await;
    let status = state.runtime.status();
    let _ = app.emit("runtime:state", &status);
    result
}

/// Stops the currently running local `llama-server` subprocess.
#[tauri::command]
pub fn runtime_stop(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let status = state.runtime.stop_model()?;
    let _ = app.emit("runtime:state", &status);
    Ok(status)
}

/// Rescans `app-data/runtimes/llama_cpp` and system PATH for `llama-server`.
#[tauri::command]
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

/// Starts streaming local inference on the active `llama-server` instance.
/// Emits `inference.delta` and `inference.done` events with monotonic sequence numbers.
#[tauri::command]
pub fn inference_generate(
    app: AppHandle,
    state: State<'_, AppState>,
    messages: Vec<ChatMessage>,
    options: Option<InferenceOptions>,
) -> Result<InferenceStartResult, AppError> {
    if messages.is_empty() {
        return Err(AppError::invalid_input(
            "At least one chat message is required.",
        ));
    }

    let (request_id, cancel_flag, port) = state.runtime.register_inference_request();
    if port == 0 {
        state.runtime.finish_inference_request(&request_id);
        return Err(AppError::invalid_input(
            "No local model is currently running. Start a model in Playground first.",
        ));
    }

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
#[tauri::command]
pub fn inference_cancel(state: State<'_, AppState>, request_id: String) -> Result<bool, AppError> {
    Ok(state.runtime.cancel_inference(&request_id))
}

/// Runs a local standardized benchmark (warmup + measured runs) against the active model.
#[tauri::command]
pub async fn benchmark_run(
    app: AppHandle,
    state: State<'_, AppState>,
    warmup_runs: Option<u32>,
    measured_runs: Option<u32>,
    max_tokens: Option<u32>,
) -> Result<BenchmarkResult, AppError> {
    let rt = state.runtime.status();
    let (Some(port), Some(model_id), Some(config)) = (rt.port, rt.active_model_id, rt.config)
    else {
        return Err(AppError::invalid_input(
            "Start a model in Playground before running a local benchmark.",
        ));
    };

    let snapshot_id = state
        .last_hardware_snapshot
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|s| s.id.clone()));

    let params = BenchmarkRunParams {
        port,
        model_id,
        backend: rt.backend,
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
#[tauri::command]
pub fn benchmark_list(state: State<'_, AppState>) -> Result<Vec<BenchmarkResult>, AppError> {
    Ok(load_benchmarks(&state.storage.root))
}

/// Returns the current opt-in Local API gateway status (disabled by default).
#[tauri::command]
pub fn api_server_status(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    Ok(state.api_gateway.status())
}

/// Starts the loopback-only (127.0.0.1) Local API gateway with Bearer auth and rate limiting.
#[tauri::command]
pub async fn api_server_start(
    state: State<'_, AppState>,
    config: Option<ApiServerStartConfig>,
) -> Result<ApiServerStatus, AppError> {
    state
        .api_gateway
        .start(config.unwrap_or_default(), Arc::clone(&state.runtime))
        .await
}

/// Stops the Local API gateway.
#[tauri::command]
pub fn api_server_stop(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    state.api_gateway.stop()
}

/// Rotates the Local API Bearer key.
#[tauri::command]
pub fn api_server_rotate_key(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    state.api_gateway.rotate_key()
}

/// Checks GitHub Releases (`NidusByte-Tech/tarkon`) for a newer Tarkon version.
#[tauri::command]
pub async fn app_check_update(state: State<'_, AppState>) -> Result<AppUpdateInfo, AppError> {
    let offline_mode = {
        let guard = state.settings.lock().map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to acquire settings lock".to_string(),
            details: None,
            retryable: true,
        })?;
        guard.offline_mode
    };
    check_github_release(
        DEFAULT_GITHUB_API_BASE,
        env!("CARGO_PKG_VERSION"),
        offline_mode,
    )
    .await
}

/// Downloads an official Tarkon GitHub Release installer to the Downloads folder and opens it.
#[tauri::command]
pub async fn app_download_update(
    state: State<'_, AppState>,
    download_url: String,
) -> Result<DownloadedUpdateInfo, AppError> {
    let offline_mode = {
        let guard = state.settings.lock().map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to acquire settings lock".to_string(),
            details: None,
            retryable: true,
        })?;
        guard.offline_mode
    };
    download_and_open_update(&download_url, offline_mode).await
}

/// Lists all locally saved chat sessions.
#[tauri::command]
pub fn chat_sessions_list(state: State<'_, AppState>) -> Result<Vec<ChatSession>, AppError> {
    Ok(list_chat_sessions(&state.storage.root))
}

/// Creates or updates a local chat session atomically.
#[tauri::command]
pub fn chat_session_save(
    state: State<'_, AppState>,
    session: ChatSession,
) -> Result<ChatSession, AppError> {
    save_chat_session(&state.storage.root, session)
}

/// Deletes a local chat session by ID.
#[tauri::command]
pub fn chat_session_delete(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<bool, AppError> {
    delete_chat_session(&state.storage.root, &session_id)
}

/// Loads all saved per-model preferences keyed by model ID.
#[tauri::command]
pub fn model_prefs_get_all(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, ModelPreferences>, AppError> {
    Ok(load_all_model_prefs(&state.storage.root))
}

/// Persists per-model Playground preferences atomically.
#[tauri::command]
pub fn model_prefs_save(
    state: State<'_, AppState>,
    prefs: ModelPreferences,
) -> Result<ModelPreferences, AppError> {
    save_model_prefs(&state.storage.root, prefs)
}

/// Returns the local JSONL training dataset example count and path.
#[tauri::command]
pub fn training_dataset_status(
    state: State<'_, AppState>,
) -> Result<TrainingDatasetStatus, AppError> {
    Ok(read_training_dataset_status(&state.storage.root))
}

/// Appends one curated chat turn to `datasets/training_examples.jsonl`.
#[tauri::command]
pub fn training_example_save(
    state: State<'_, AppState>,
    system_prompt: Option<String>,
    user_content: String,
    assistant_content: String,
    model_id: Option<String>,
) -> Result<TrainingDatasetStatus, AppError> {
    append_training_example(
        &state.storage.root,
        system_prompt.as_deref(),
        &user_content,
        &assistant_content,
        model_id.as_deref(),
    )
}

/// Returns and clears any `.gguf` file path passed via OS file association on app launch.
#[tauri::command]
pub fn system_take_pending_gguf(state: State<'_, AppState>) -> Result<Option<String>, AppError> {
    let mut guard = state
        .pending_gguf_open
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    Ok(guard.take().map(|p| p.to_string_lossy().to_string()))
}

/// Returns real detection status for all supported local inference backends (llama.cpp, MLX, ONNX).
#[tauri::command]
pub fn runtime_backends(
    state: State<'_, AppState>,
) -> Result<Vec<crate::adapters::backends::RuntimeBackendInfo>, AppError> {
    Ok(state.runtime.available_backends())
}

/// Inspects the real binary GGUF v2/v3 header & metadata of an installed model.
#[tauri::command]
pub fn models_inspect_gguf(
    state: State<'_, AppState>,
    model_id: String,
) -> Result<crate::services::gguf_inspect::GgufMetadataReport, AppError> {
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
    let primary = manifest
        .files
        .first()
        .ok_or_else(|| AppError::invalid_input("Model manifest contains no files."))?;
    crate::services::gguf_inspect::inspect_gguf_file(std::path::Path::new(&primary.local_path))
}

/// Lists all locally saved Custom Assistant profiles.
#[tauri::command]
pub fn assistants_list(
    state: State<'_, AppState>,
) -> Result<Vec<crate::services::assistants::CustomAssistantProfile>, AppError> {
    Ok(crate::services::assistants::list_assistants(
        &state.storage.root,
    ))
}

/// Saves or updates a local Custom Assistant profile atomically.
#[tauri::command]
pub fn assistant_save(
    state: State<'_, AppState>,
    profile: crate::services::assistants::CustomAssistantProfile,
) -> Result<crate::services::assistants::CustomAssistantProfile, AppError> {
    crate::services::assistants::save_assistant(&state.storage.root, profile)
}

/// Deletes a local Custom Assistant profile by ID.
#[tauri::command]
pub fn assistant_delete(state: State<'_, AppState>, id: String) -> Result<bool, AppError> {
    crate::services::assistants::delete_assistant(&state.storage.root, &id)
}

/// Returns the current opt-in LAN Web UI status (disabled by default).
#[tauri::command]
pub fn lan_web_status(
    state: State<'_, AppState>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    Ok(state.lan_web.status())
}

/// Starts the opt-in LAN Web UI server on the host's private LAN IPv4 (never 0.0.0.0) with PIN auth.
#[tauri::command]
pub async fn lan_web_start(
    state: State<'_, AppState>,
    port: Option<u16>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    state
        .lan_web
        .start(port, false, Arc::clone(&state.runtime))
        .await
}

/// Stops the LAN Web UI server and disconnects all active client sessions.
#[tauri::command]
pub fn lan_web_stop(
    state: State<'_, AppState>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    state.lan_web.stop()
}

/// Rotates the LAN Web UI 6-digit PIN and Bearer token (disconnecting prior sessions).
#[tauri::command]
pub fn lan_web_rotate_pin(
    state: State<'_, AppState>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    state.lan_web.rotate_pin()
}

/// Exports the full local Tarkon workspace (settings, chats, assistants, prefs, benchmarks, dataset)
/// into a SHA-256 verified backup directory.
#[tauri::command]
pub fn workspace_backup_export(
    state: State<'_, AppState>,
    target_dir: Option<String>,
) -> Result<crate::services::backup::WorkspaceBackupResult, AppError> {
    crate::services::backup::export_workspace_backup(&state.storage.root, target_dir.as_deref())
}

/// Verifies SHA-256 integrity and restores a Tarkon workspace backup directory.
#[tauri::command]
pub fn workspace_backup_import(
    state: State<'_, AppState>,
    backup_dir: String,
) -> Result<crate::services::backup::WorkspaceBackupRestoreResult, AppError> {
    let result =
        crate::services::backup::import_workspace_backup(&state.storage.root, &backup_dir)?;
    if result.settings_restored {
        let reloaded = state.storage.load_settings();
        if let Ok(mut guard) = state.settings.lock() {
            *guard = reloaded;
        }
    }
    Ok(result)
}

/// Updates both the main window (taskbar) icon and system tray icon from RGBA pixel data.
#[tauri::command]
pub fn window_set_icon_rgba(
    app: AppHandle,
    rgba: Vec<u8>,
    width: u32,
    height: u32,
) -> Result<bool, AppError> {
    use tauri::Manager;
    let expected_len = (width as usize)
        .saturating_mul(height as usize)
        .saturating_mul(4);
    if width == 0 || height == 0 || rgba.len() != expected_len {
        return Err(AppError::invalid_input(
            "Invalid RGBA icon dimensions or buffer length.",
        ));
    }
    let image = tauri::image::Image::new_owned(rgba, width, height);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_icon(image.clone());
    }
    if let Some(tray) = app.tray_by_id("tarkon-tray") {
        let _ = tray.set_icon(Some(image));
    }
    Ok(true)
}

const WIDGET_WIDTH: f64 = 680.0;
const WIDGET_INITIAL_HEIGHT: f64 = 118.0;

fn compute_widget_top_center(app: &tauri::AppHandle) -> (f64, f64) {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor().max(1.0);
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let logical_w = (mon_size.width as f64) / scale;
        let logical_x = (mon_pos.x as f64) / scale;
        let logical_y = (mon_pos.y as f64) / scale;
        let x = logical_x + ((logical_w - WIDGET_WIDTH) / 2.0).max(16.0);
        let y = logical_y + 24.0;
        return (x, y);
    }
    (240.0, 24.0)
}

/// Minimizes the main window to the system tray and opens the floating top-center Spotlight chat widget.
/// Must be `async fn` so Tauri executes it off the main UI thread (prevents WebView2 deadlock on Windows).
#[tauri::command]
pub async fn widget_open(app: tauri::AppHandle) -> Result<bool, AppError> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.hide();
    }

    let (x, y) = compute_widget_top_center(&app);

    if let Some(widget_win) = app.get_webview_window("widget") {
        let _ = widget_win.set_size(tauri::LogicalSize::new(WIDGET_WIDTH, WIDGET_INITIAL_HEIGHT));
        let _ = widget_win.set_position(tauri::LogicalPosition::new(x, y));
        let _ = widget_win.show();
        let _ = widget_win.set_focus();
        let _ = app.emit("widget:opened", true);
        return Ok(true);
    }

    let builder = tauri::WebviewWindowBuilder::new(
        &app,
        "widget",
        tauri::WebviewUrl::App("index.html?mode=widget".into()),
    )
    .title("Tarkon Widget")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .inner_size(WIDGET_WIDTH, WIDGET_INITIAL_HEIGHT)
    .position(x, y);

    let win = builder.build().map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to open floating chat widget: {e}"),
        retryable: true,
        details: None,
    })?;
    let _ = win.set_focus();
    Ok(true)
}

/// Closes/hides the floating chat widget and optionally restores the main window from the tray.
#[tauri::command]
pub async fn widget_close(app: tauri::AppHandle, restore_main: bool) -> Result<bool, AppError> {
    if let Some(widget_win) = app.get_webview_window("widget") {
        let _ = widget_win.hide();
    }
    if restore_main {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.show();
            let _ = main_win.unminimize();
            let _ = main_win.set_focus();
        }
        let _ = app.emit("widget:restored", true);
    }
    Ok(true)
}

/// Dynamically adjusts the floating widget window height to fit the open/closed response drawer.
#[tauri::command]
pub async fn widget_set_height(app: tauri::AppHandle, height: u32) -> Result<bool, AppError> {
    let clamped = height.clamp(108, 520) as f64;
    if let Some(widget_win) = app.get_webview_window("widget") {
        let _ = widget_win.set_size(tauri::LogicalSize::new(WIDGET_WIDTH, clamped));
    }
    Ok(true)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WidgetScreenshotCapturedPayload {
    name: String,
    data_url: String,
}

fn compute_primary_monitor_logical_rect(app: &tauri::AppHandle) -> (f64, f64, f64, f64) {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor().max(1.0);
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        return (
            (mon_pos.x as f64) / scale,
            (mon_pos.y as f64) / scale,
            (mon_size.width as f64) / scale,
            (mon_size.height as f64) / scale,
        );
    }
    (0.0, 0.0, 1920.0, 1080.0)
}

fn restore_widget_window(app: &tauri::AppHandle) {
    if let Some(widget_win) = app.get_webview_window("widget") {
        let _ = widget_win.show();
        let _ = widget_win.set_focus();
    }
}

/// Captures the primary display after briefly hiding the floating widget, then opens a
/// fullscreen region-selection overlay window (`snip`).
#[tauri::command]
pub async fn widget_screenshot_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, AppError> {
    if let Some(existing_snip) = app.get_webview_window("snip") {
        let _ = existing_snip.close();
    }

    if let Some(widget_win) = app.get_webview_window("widget") {
        let _ = widget_win.hide();
    }

    // Give the OS compositor a brief moment to remove the widget from the screen before capture.
    tokio::time::sleep(std::time::Duration::from_millis(160)).await;

    let capture_result =
        tokio::task::spawn_blocking(crate::services::screenshot::capture_primary_screen_data_url)
            .await
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Screenshot capture task failed: {e}"),
                retryable: true,
                details: None,
            })?;

    let data_url = match capture_result {
        Ok(url) => url,
        Err(err) => {
            restore_widget_window(&app);
            return Err(err);
        }
    };

    {
        let mut guard = state
            .pending_screenshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        *guard = Some(data_url);
    }

    let (x, y, width, height) = compute_primary_monitor_logical_rect(&app);

    let builder = tauri::WebviewWindowBuilder::new(
        &app,
        "snip",
        tauri::WebviewUrl::App("index.html?mode=snip".into()),
    )
    .title("Tarkon Screenshot")
    .decorations(false)
    .transparent(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .inner_size(width, height)
    .position(x, y);

    let snip_win = match builder.build() {
        Ok(w) => w,
        Err(e) => {
            if let Ok(mut guard) = state.pending_screenshot.lock() {
                *guard = None;
            }
            restore_widget_window(&app);
            return Err(AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to open screenshot selection overlay: {e}"),
                retryable: true,
                details: None,
            });
        }
    };
    let _ = snip_win.set_focus();
    Ok(true)
}

/// Returns the pending full-screen PNG data URL for the active `snip` overlay window.
#[tauri::command]
pub fn widget_screenshot_get_pending(
    state: State<'_, AppState>,
) -> Result<Option<String>, AppError> {
    let guard = state
        .pending_screenshot
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    Ok(guard.clone())
}

/// Completes a region screenshot selection: closes the overlay, restores the widget,
/// and emits the cropped PNG to the widget so it is automatically attached to the chat.
#[tauri::command]
pub async fn widget_screenshot_complete(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    data_url: String,
) -> Result<bool, AppError> {
    if !data_url.starts_with("data:image/png;base64,") || data_url.len() > 25 * 1024 * 1024 {
        return Err(AppError {
            code: ErrorCode::InvalidInput,
            message: "Invalid screenshot PNG payload.".to_string(),
            retryable: false,
            details: None,
        });
    }

    if let Ok(mut guard) = state.pending_screenshot.lock() {
        *guard = None;
    }

    if let Some(snip_win) = app.get_webview_window("snip") {
        let _ = snip_win.close();
    }

    restore_widget_window(&app);

    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let payload = WidgetScreenshotCapturedPayload {
        name: format!("screenshot-{secs}.png"),
        data_url,
    };
    let _ = app.emit_to("widget", "widget:screenshot-captured", payload);
    Ok(true)
}

/// Cancels an in-progress region screenshot selection and restores the widget window.
#[tauri::command]
pub async fn widget_screenshot_cancel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, AppError> {
    if let Ok(mut guard) = state.pending_screenshot.lock() {
        *guard = None;
    }

    if let Some(snip_win) = app.get_webview_window("snip") {
        let _ = snip_win.close();
    }

    restore_widget_window(&app);
    Ok(true)
}

/// Lists all locally recorded model license acceptances.
#[tauri::command]
pub fn license_acceptances_list(
    state: State<'_, AppState>,
) -> Result<Vec<crate::services::licenses::LicenseAcceptanceRecord>, AppError> {
    Ok(crate::services::licenses::list_license_acceptances(
        &state.storage.root,
    ))
}

/// Records the user's explicit license acceptance locally after independently verifying
/// authoritative license, gated status, and revision metadata against Hugging Face Hub.
#[tauri::command]
pub async fn license_accept(
    state: State<'_, AppState>,
    mut input: crate::services::licenses::RecordLicenseAcceptanceInput,
) -> Result<crate::services::licenses::LicenseAcceptanceRecord, AppError> {
    let offline_mode = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.offline_mode
    };
    let token = credentials::get_hf_token().ok().flatten();
    let rev_opt = Some(input.model_revision.as_str()).filter(|s| !s.trim().is_empty());

    let details = state
        .catalog
        .details(
            &input.model_id,
            rev_opt,
            false,
            offline_mode,
            token.as_deref(),
        )
        .await?;

    let upstream_license = details.summary.license.as_deref().unwrap_or("").trim();
    if crate::services::licenses::is_unspecified_license(upstream_license) {
        return Err(AppError::invalid_input(
            "Upstream Hugging Face repository has an unspecified license and cannot be accepted.",
        ));
    }
    if !input
        .license_type
        .trim()
        .eq_ignore_ascii_case(upstream_license)
    {
        return Err(AppError::invalid_input(format!(
            "License type mismatch: client supplied '{}' but upstream Hugging Face metadata declares '{}'.",
            input.license_type.trim(),
            upstream_license
        )));
    }

    input.license_type = upstream_license.to_string();
    input.gated = details.summary.gated;
    input.license_url = details.hub_url;
    if let Some(author) = details.summary.author {
        input.publisher = Some(author);
    }
    if let Some(commit_sha) = details.commit_sha.filter(|s| !s.trim().is_empty()) {
        input.model_revision = commit_sha;
    }

    crate::services::licenses::record_license_acceptance(&state.storage.root, input)
}

/// Opens a verified `https://` URL in the user's default system browser.
#[tauri::command]
pub fn system_open_url(url: String) -> Result<bool, AppError> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err(AppError::invalid_input(
            "Only https:// URLs can be opened in the external browser.",
        ));
    }
    let parsed =
        url::Url::parse(trimmed).map_err(|_| AppError::invalid_input("Invalid external URL."))?;
    let safe_url = parsed.as_str();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", safe_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to open browser: {e}"),
                retryable: false,
                details: None,
            })?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(safe_url)
            .spawn()
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to open browser: {e}"),
                retryable: false,
                details: None,
            })?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(safe_url)
            .spawn()
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to open browser: {e}"),
                retryable: false,
                details: None,
            })?;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_returns_package_version_and_stage_9() {
        let info = app_info().expect("app_info should succeed");
        assert_eq!(info.name, "Tarkon");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert_eq!(info.stage, "stage-9-release-ready");
    }

    #[test]
    fn hardware_service_produces_real_snapshot() {
        let snapshot = perform_hardware_scan(None);
        assert!(!snapshot.id.is_empty());
        assert!(snapshot.memory.total_bytes.is_some());
    }
}
