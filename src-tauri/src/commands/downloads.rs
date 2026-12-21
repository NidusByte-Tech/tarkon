//! Download queue commands (start, list, pause, resume, cancel).

use super::*;

/// Starts an asynchronous resumable download and installation job.
#[tauri::command(async)]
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

#[tauri::command(async)]
pub fn downloads_list(state: State<'_, AppState>) -> Result<Vec<DownloadJob>, AppError> {
    Ok(state.downloads.list_jobs())
}

#[tauri::command(async)]
pub fn download_pause(state: State<'_, AppState>, job_id: String) -> Result<DownloadJob, AppError> {
    state.downloads.pause_job(&job_id)
}

#[tauri::command(async)]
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

#[tauri::command(async)]
pub fn download_cancel(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<DownloadJob, AppError> {
    state.downloads.cancel_job(&job_id)
}

/// Moves a download that is waiting for a free slot to the front of the queue.
#[tauri::command(async)]
pub fn download_prioritize(state: State<'_, AppState>, job_id: String) -> Result<bool, AppError> {
    Ok(state.downloads.prioritize_job(&job_id))
}
