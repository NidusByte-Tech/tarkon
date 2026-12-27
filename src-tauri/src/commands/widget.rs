//! Floating chat widget and region screenshot commands.

use super::*;

pub(super) const WIDGET_WIDTH: f64 = 680.0;
const WIDGET_INITIAL_HEIGHT: f64 = 118.0;

pub(super) fn compute_widget_top_center(app: &tauri::AppHandle) -> (f64, f64) {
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
    let widget_visible = app
        .get_webview_window("widget")
        .is_some_and(|w| w.is_visible().unwrap_or(false));
    if let Some(main_win) = app.get_webview_window("main") {
        // A minimized window stays where it is, so it never disappears from the taskbar.
        let on_screen =
            main_win.is_visible().unwrap_or(false) && !main_win.is_minimized().unwrap_or(false);
        if on_screen {
            let _ = main_win.hide();
        }
        if !widget_visible {
            MAIN_HIDDEN_BY_WIDGET.store(on_screen, Ordering::Relaxed);
        }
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

/// Whether opening the widget (from the main window or the global shortcut) hid the main
/// window, so closing it with the shortcut puts things back the way they were.
static MAIN_HIDDEN_BY_WIDGET: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// Opens the floating widget, or hides it again, from the system-wide shortcut.
pub fn toggle_widget(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let widget_visible = app
            .get_webview_window("widget")
            .is_some_and(|w| w.is_visible().unwrap_or(false));
        if widget_visible {
            let restore_main = MAIN_HIDDEN_BY_WIDGET.load(Ordering::Relaxed);
            let _ = widget_close(app, restore_main).await;
        } else {
            let _ = widget_open(app).await;
        }
    });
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
pub(super) struct WidgetScreenshotCapturedPayload {
    name: String,
    data_url: String,
}

pub(super) fn compute_primary_monitor_logical_rect(app: &tauri::AppHandle) -> (f64, f64, f64, f64) {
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

pub(super) fn restore_widget_window(app: &tauri::AppHandle) {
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
#[tauri::command(async)]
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
