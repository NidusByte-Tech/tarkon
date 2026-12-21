//! Settings, Hugging Face token, license acceptance, and workspace backup commands.

use super::*;

/// Returns current application settings.
#[tauri::command(async)]
pub fn settings_get(state: State<'_, AppState>) -> Result<Settings, AppError> {
    let guard = state
        .settings
        .lock()
        .map_err(|_| AppError::state_lock_failed())?;
    Ok(guard.clone())
}

/// Applies a typed settings patch, persists atomically to `settings.json`, and returns updated settings.
#[tauri::command(async)]
pub fn settings_update(
    app: AppHandle,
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

    if let Some(ref shortcut) = patch.widget_shortcut {
        if !crate::domain::models::is_valid_widget_shortcut(shortcut.trim()) {
            return Err(AppError::invalid_input("Unsupported widget shortcut."));
        }
    }
    let shortcut_changed = patch.widget_shortcut.is_some() || patch.chat_widget_enabled.is_some();

    if let Some(autostart_enabled) = patch.launch_at_login {
        set_os_autostart(autostart_enabled)?;
    }

    let language_changed = patch.language.is_some();
    let updated = {
        let mut guard = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        let previous = guard.clone();
        guard.apply_patch(patch);
        if shortcut_changed {
            if let Err(reason) = crate::apply_widget_shortcut(&app, &guard) {
                // Keep the old settings and put the old shortcut back.
                *guard = previous;
                let _ = crate::apply_widget_shortcut(&app, &guard);
                return Err(AppError::invalid_input(format!(
                    "The widget shortcut could not be registered; another application may be using it. ({reason})"
                )));
            }
        }
        guard.clone()
    };

    state.downloads.set_limits(
        usize::from(updated.max_concurrent_downloads),
        u64::from(updated.download_speed_limit_kbps) * 1024,
    );
    state.storage.save_settings_atomic(&updated)?;
    if language_changed {
        crate::apply_tray_language(&app, updated.language);
    }
    Ok(updated)
}

/// Returns whether a Hugging Face token is stored in the OS keychain (never returns the token itself).
#[tauri::command(async)]
pub fn hf_token_status() -> Result<HfTokenStatus, AppError> {
    Ok(HfTokenStatus {
        configured: credentials::has_hf_token()?,
    })
}

/// Saves an optional Hugging Face access token into the OS credential store.
#[tauri::command(async)]
pub fn hf_token_set(token: String) -> Result<HfTokenStatus, AppError> {
    credentials::set_hf_token(&token)?;
    Ok(HfTokenStatus { configured: true })
}

/// Removes the stored Hugging Face token and purges authenticated catalog cache entries.
#[tauri::command(async)]
pub fn hf_token_remove(state: State<'_, AppState>) -> Result<HfTokenStatus, AppError> {
    credentials::remove_hf_token()?;
    state.catalog.clear_authenticated_cache();
    Ok(HfTokenStatus { configured: false })
}

/// Exports the full local Tarkon workspace (settings, chats, assistants, prefs, benchmarks, dataset)
/// into a SHA-256 verified backup directory.
#[tauri::command(async)]
pub fn workspace_backup_export(
    state: State<'_, AppState>,
    target_dir: Option<String>,
) -> Result<crate::services::backup::WorkspaceBackupResult, AppError> {
    crate::services::backup::export_workspace_backup(&state.storage.root, target_dir.as_deref())
}

/// Verifies SHA-256 integrity and restores a Tarkon workspace backup directory.
#[tauri::command(async)]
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

/// Lists all locally recorded model license acceptances.
#[tauri::command(async)]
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
