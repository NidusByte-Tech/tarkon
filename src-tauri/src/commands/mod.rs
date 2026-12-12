use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::domain::{
    AppError, AppInfo, HardwareSnapshot, InstalledModelSummary, Settings, SettingsPatch,
};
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
        stage: "stage-1-hardware".to_string(),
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

/// Returns installed models (empty until Stage 4; never returns fake/mock models).
#[tauri::command]
pub fn models_list() -> Result<Vec<InstalledModelSummary>, AppError> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_returns_package_version_and_stage_1() {
        let info = app_info().expect("app_info should succeed");
        assert_eq!(info.name, "NidusByte");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert_eq!(info.stage, "stage-1-hardware");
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
