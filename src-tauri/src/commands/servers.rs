//! Opt-in loopback API gateway and LAN Web UI commands.

use super::*;

/// Returns the current opt-in Local API gateway status (disabled by default).
#[tauri::command(async)]
pub fn api_server_status(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    Ok(state.api_gateway.status())
}

/// Starts the loopback-only (127.0.0.1) Local API gateway with Bearer auth and rate limiting.
#[tauri::command]
pub async fn api_server_start(
    app: AppHandle,
    state: State<'_, AppState>,
    config: Option<ApiServerStartConfig>,
) -> Result<ApiServerStatus, AppError> {
    let installed = Arc::new(move || models_list(app.state()).unwrap_or_default());
    state
        .api_gateway
        .start(
            config.unwrap_or_default(),
            Arc::clone(&state.runtime),
            installed,
        )
        .await
}

/// Stops the Local API gateway.
#[tauri::command(async)]
pub fn api_server_stop(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    state.api_gateway.stop()
}

/// Rotates the Local API Bearer key.
#[tauri::command(async)]
pub fn api_server_rotate_key(state: State<'_, AppState>) -> Result<ApiServerStatus, AppError> {
    state.api_gateway.rotate_key()
}

/// Returns the current opt-in LAN Web UI status (disabled by default).
#[tauri::command(async)]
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
#[tauri::command(async)]
pub fn lan_web_stop(
    state: State<'_, AppState>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    state.lan_web.stop()
}

/// Rotates the LAN Web UI 6-digit PIN and Bearer token (disconnecting prior sessions).
#[tauri::command(async)]
pub fn lan_web_rotate_pin(
    state: State<'_, AppState>,
) -> Result<crate::services::lan_web::LanWebStatus, AppError> {
    state.lan_web.rotate_pin()
}
