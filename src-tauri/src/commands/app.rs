//! Application metadata, update checks, external links, and main-window helpers.

use super::*;
use crate::domain::ModelSlot;

/// Returns basic runtime application metadata.
#[tauri::command(async)]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "Tarkon".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        stage: "stage-9-release-ready".to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    })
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

/// Returns and clears any `.gguf` file path passed via OS file association on app launch.
#[tauri::command(async)]
pub fn system_take_pending_gguf(state: State<'_, AppState>) -> Result<Option<String>, AppError> {
    let mut guard = state
        .pending_gguf_open
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    Ok(guard.take().map(|p| p.to_string_lossy().to_string()))
}

/// Updates both the main window (taskbar) icon and system tray icon from RGBA pixel data.
#[tauri::command(async)]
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

/// Opens a verified `https://` URL in the user's default system browser.
#[tauri::command(async)]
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

/// A model that runs or is about to. `model_id` is not known before its check has passed.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningModel {
    pub slot: ModelSlot,
    pub model_id: Option<String>,
}

/// Local work that is still active and would be interrupted by quitting the application.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuitBlockers {
    pub running_models: Vec<RunningModel>,
    pub api_server_running: bool,
    pub lan_web_running: bool,
    pub active_downloads: u32,
}

impl QuitBlockers {
    /// True when quitting would interrupt at least one running model, server or download.
    pub fn any(&self) -> bool {
        !self.running_models.is_empty()
            || self.api_server_running
            || self.lan_web_running
            || self.active_downloads > 0
    }
}

/// Reports which models, servers and downloads are currently active.
pub fn collect_quit_blockers(state: &AppState) -> QuitBlockers {
    use crate::domain::runtime::RuntimeState;
    use crate::domain::DownloadState;

    let running_models = state
        .runtime
        .status()
        .slots
        .into_iter()
        .filter(|slot| {
            matches!(
                slot.state,
                RuntimeState::Starting | RuntimeState::Loading | RuntimeState::Running
            )
        })
        .map(|slot| RunningModel {
            slot: slot.slot,
            model_id: slot.active_model_id,
        })
        .collect();
    let active_downloads = state
        .downloads
        .list_jobs()
        .iter()
        .filter(|job| {
            matches!(
                job.state,
                DownloadState::Queued
                    | DownloadState::Resolving
                    | DownloadState::Downloading
                    | DownloadState::Verifying
                    | DownloadState::Installing
            )
        })
        .count();
    QuitBlockers {
        running_models,
        api_server_running: state.api_gateway.status().running,
        lan_web_running: state.lan_web.status().running,
        active_downloads: u32::try_from(active_downloads).unwrap_or(u32::MAX),
    }
}

/// Stops the model runtime, both local servers and in-flight downloads before the process exits.
pub fn shutdown_services(state: &AppState) {
    state.downloads.cancel_paused_on_exit();
    let _ = state.lan_web.stop();
    let _ = state.api_gateway.stop();
    for slot in ModelSlot::ALL {
        state.runtime.stop_model(slot);
    }
}

/// Brings the main window back from the tray or the taskbar and focuses it.
pub fn show_main_window(app: &AppHandle) {
    let widget_was_open = app.get_webview_window("widget").is_some_and(|widget| {
        let visible = widget.is_visible().unwrap_or(false);
        let _ = widget.hide();
        visible
    });
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    if widget_was_open {
        // Same signal as the widget's own "expand" button, so the Playground reloads the
        // conversation the widget was working on.
        let _ = app.emit("widget:restored", true);
    }
}

/// Quits immediately when nothing is running; otherwise shows the main window and asks the UI
/// to confirm (`app:quit-requested`), so running work is never stopped without a warning.
pub fn request_quit(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        app.exit(0);
        return;
    };
    let blockers = collect_quit_blockers(&state);
    if blockers.any() {
        show_main_window(app);
        if app.emit("app:quit-requested", blockers).is_ok() {
            return;
        }
    }
    shutdown_services(&state);
    app.exit(0);
}

/// Stops every running model, server and download, then exits. Called after the user confirms.
#[tauri::command(async)]
pub fn app_quit(app: AppHandle, state: State<'_, AppState>) -> Result<bool, AppError> {
    shutdown_services(&state);
    app.exit(0);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::{ModelSlot, QuitBlockers, RunningModel};

    #[test]
    fn quit_blockers_report_any_running_work() {
        assert!(!QuitBlockers::default().any());
        for blockers in [
            QuitBlockers {
                running_models: vec![RunningModel {
                    slot: ModelSlot::Embedding,
                    model_id: None,
                }],
                ..Default::default()
            },
            QuitBlockers {
                api_server_running: true,
                ..Default::default()
            },
            QuitBlockers {
                lan_web_running: true,
                ..Default::default()
            },
            QuitBlockers {
                active_downloads: 1,
                ..Default::default()
            },
        ] {
            assert!(blockers.any(), "{blockers:?}");
        }
    }
}
