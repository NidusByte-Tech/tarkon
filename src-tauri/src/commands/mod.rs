use tauri::State;

use crate::domain::{AppError, AppInfo, InstalledModelSummary, Settings, SettingsPatch};
use crate::AppState;

/// Returns basic runtime application metadata.
#[tauri::command]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "NidusByte".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        stage: "stage-0-foundation".to_string(),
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

/// Stage 1 entry point: returns honest NOT_IMPLEMENTED until hardware scanning is built.
#[tauri::command]
pub fn hardware_scan(_force: Option<bool>) -> Result<(), AppError> {
    Err(AppError::not_implemented("hardware_scan"))
}

/// Returns installed models (empty in Stage 0; never returns fake/mock models).
#[tauri::command]
pub fn models_list() -> Result<Vec<InstalledModelSummary>, AppError> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_returns_package_version() {
        let info = app_info().expect("app_info should succeed");
        assert_eq!(info.name, "NidusByte");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert_eq!(info.stage, "stage-0-foundation");
    }

    #[test]
    fn hardware_scan_reports_not_implemented_in_stage_0() {
        let err = hardware_scan(Some(false)).expect_err("stage 0 must not fake hardware");
        assert_eq!(err.code, crate::domain::ErrorCode::NotImplemented);
        assert!(!err.retryable);
    }

    #[test]
    fn models_list_returns_empty_without_mocks() {
        let models = models_list().expect("models_list should succeed");
        assert!(models.is_empty());
    }
}
