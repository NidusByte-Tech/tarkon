//! Local chat session and training-example commands.

use super::*;

/// Lists all locally saved chat sessions.
#[tauri::command(async)]
pub fn chat_sessions_list(state: State<'_, AppState>) -> Result<Vec<ChatSession>, AppError> {
    Ok(list_chat_sessions(&state.storage.root))
}

/// Creates or updates a local chat session atomically.
#[tauri::command(async)]
pub fn chat_session_save(
    state: State<'_, AppState>,
    session: ChatSession,
) -> Result<ChatSession, AppError> {
    save_chat_session(&state.storage.root, session)
}

/// Deletes a local chat session by ID.
#[tauri::command(async)]
pub fn chat_session_delete(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<bool, AppError> {
    delete_chat_session(&state.storage.root, &session_id)
}

/// Exports one chat session as a Markdown file into the user's Downloads folder.
#[tauri::command(async)]
pub fn chat_session_export_markdown(
    state: State<'_, AppState>,
    session_id: String,
    labels: ChatExportLabels,
) -> Result<ExportedChat, AppError> {
    let target_dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| AppError::invalid_input("No Downloads folder is available."))?;
    let path = export_chat_markdown(&state.storage.root, &session_id, &labels, &target_dir)?;
    Ok(ExportedChat {
        path: path.to_string_lossy().to_string(),
    })
}

/// Returns the local JSONL training dataset example count and path.
#[tauri::command(async)]
pub fn training_dataset_status(
    state: State<'_, AppState>,
) -> Result<TrainingDatasetStatus, AppError> {
    Ok(read_training_dataset_status(&state.storage.root))
}

/// Appends one curated chat turn to `datasets/training_examples.jsonl`.
#[tauri::command(async)]
pub fn training_example_save(
    state: State<'_, AppState>,
    system_prompt: Option<String>,
    user_content: String,
    assistant_content: String,
    model_id: Option<String>,
) -> Result<TrainingDatasetStatus, AppError> {
    append_training_example(
        &state.storage.root,
        system_prompt.as_deref(),
        &user_content,
        &assistant_content,
        model_id.as_deref(),
    )
}
