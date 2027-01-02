//! Installed model, offline bundle, custom assistant, and per-model preference commands.

use super::*;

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

/// Returns all locally installed models from disk manifests (zero mocks).
#[tauri::command(async)]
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

/// Ids of the installed models that turn text into vectors, for the `embedding` slot.
#[tauri::command(async)]
pub fn models_embedding_ids(state: State<'_, AppState>) -> Result<Vec<String>, AppError> {
    let models = models_list(state)?;
    Ok(models
        .into_iter()
        .filter(crate::services::gguf_inspect::is_embedding_model)
        .map(|model| model.id)
        .collect())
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
#[tauri::command(async)]
pub fn models_delete(
    state: State<'_, AppState>,
    model_id: String,
    confirm: bool,
) -> Result<bool, AppError> {
    let slots = state.runtime.status().slots;
    if slots
        .iter()
        .any(|slot| slot.active_model_id.as_deref() == Some(model_id.as_str()))
    {
        return Err(AppError::invalid_input(
            "This model is running. Stop it on the AI Engine page before deleting it.",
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

/// Loads all saved per-model preferences keyed by model ID.
#[tauri::command(async)]
pub fn model_prefs_get_all(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, ModelPreferences>, AppError> {
    Ok(load_all_model_prefs(&state.storage.root))
}

/// Persists per-model Playground preferences atomically.
#[tauri::command(async)]
pub fn model_prefs_save(
    state: State<'_, AppState>,
    prefs: ModelPreferences,
) -> Result<ModelPreferences, AppError> {
    save_model_prefs(&state.storage.root, prefs)
}

/// Inspects the real binary GGUF v2/v3 header & metadata of an installed model.
#[tauri::command(async)]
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
#[tauri::command(async)]
pub fn assistants_list(
    state: State<'_, AppState>,
) -> Result<Vec<crate::services::assistants::CustomAssistantProfile>, AppError> {
    Ok(crate::services::assistants::list_assistants(
        &state.storage.root,
    ))
}

/// Saves or updates a local Custom Assistant profile atomically.
#[tauri::command(async)]
pub fn assistant_save(
    state: State<'_, AppState>,
    profile: crate::services::assistants::CustomAssistantProfile,
) -> Result<crate::services::assistants::CustomAssistantProfile, AppError> {
    crate::services::assistants::save_assistant(&state.storage.root, profile)
}

/// Deletes a local Custom Assistant profile by ID.
#[tauri::command(async)]
pub fn assistant_delete(state: State<'_, AppState>, id: String) -> Result<bool, AppError> {
    crate::services::assistants::delete_assistant(&state.storage.root, &id)
}
