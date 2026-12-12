use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::adapters::credentials;
use crate::domain::{
    AppError, AppInfo, CatalogArtifactFile, CatalogModelDetails, CatalogSearchRequest,
    CatalogSearchResponse, CompatibilityReport, HardwareSnapshot, HfTokenStatus, InstallationPlan,
    InstalledModelSummary, RuntimeProfile, Settings, SettingsPatch,
};
use crate::services::compatibility::{create_installation_plan, evaluate_repo_compatibility};
use crate::services::hardware::perform_hardware_scan;
use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareUpdatedEvent {
    pub seq: u64,
    pub snapshot: HardwareSnapshot,
}

/// Returns basic runtime application metadata.
#[tauri::command]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "NidusByte".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        stage: "stage-3-compatibility".to_string(),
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

/// Applies a typed settings patch and returns the updated settings.
#[tauri::command]
pub fn settings_update(
    state: State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<Settings, AppError> {
    let mut guard = state
        .settings
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    guard.apply_patch(patch);
    Ok(guard.clone())
}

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
            return Ok(snapshot);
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
        "hardware.updated",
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
            return Ok(snapshot);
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

/// Returns installed models (empty until Stage 4; never returns fake/mock models).
#[tauri::command]
pub fn models_list() -> Result<Vec<InstalledModelSummary>, AppError> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_returns_package_version_and_stage_3() {
        let info = app_info().expect("app_info should succeed");
        assert_eq!(info.name, "NidusByte");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert_eq!(info.stage, "stage-3-compatibility");
    }

    #[test]
    fn hardware_service_produces_real_snapshot() {
        let snapshot = perform_hardware_scan(None);
        assert!(!snapshot.id.is_empty());
        assert!(snapshot.memory.total_bytes.is_some());
    }

    #[test]
    fn models_list_returns_empty_without_mocks() {
        let models = models_list().expect("models_list should succeed");
        assert!(models.is_empty());
    }
}
