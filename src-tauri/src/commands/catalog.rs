//! Hugging Face catalog, compatibility evaluation, and installation planning commands.

use super::*;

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

/// Clears all cached Hugging Face catalog search and detail entries.
#[tauri::command(async)]
pub fn catalog_clear_cache(state: State<'_, AppState>) -> Result<bool, AppError> {
    state.catalog.clear_all_cache();
    Ok(true)
}

/// Evaluates all executable artifact groups in a repository against local hardware.
#[tauri::command(async)]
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

/// Inspects an installed GGUF model's real header dimensions to compute exact KV-cache memory,
/// recommended `--n-gpu-layers`, multi-GPU tensor split status, and max safe context window.
#[tauri::command(async)]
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
#[tauri::command(async)]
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
