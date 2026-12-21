//! Local knowledge source commands ("chat with your documents").

use super::*;
use crate::services::knowledge::{
    add_source, list_sources, remove_source, search, KnowledgeAddResult, KnowledgeHit,
    KnowledgeSource,
};

/// Lists the files indexed as local knowledge sources.
#[tauri::command(async)]
pub fn knowledge_sources_list(
    state: State<'_, AppState>,
) -> Result<Vec<KnowledgeSource>, AppError> {
    Ok(list_sources(&state.storage.root))
}

/// Indexes a text file, or every supported text file in a folder.
#[tauri::command(async)]
pub fn knowledge_source_add(
    state: State<'_, AppState>,
    source_path: String,
) -> Result<KnowledgeAddResult, AppError> {
    add_source(&state.storage.root, &source_path)
}

/// Removes one knowledge source from the index; the original file is not touched.
#[tauri::command(async)]
pub fn knowledge_source_remove(
    state: State<'_, AppState>,
    source_id: String,
) -> Result<Vec<KnowledgeSource>, AppError> {
    remove_source(&state.storage.root, &source_id)
}

/// Finds the indexed passages that best match a question.
#[tauri::command(async)]
pub fn knowledge_search(
    state: State<'_, AppState>,
    query: String,
    top_k: Option<u32>,
) -> Result<Vec<KnowledgeHit>, AppError> {
    Ok(search(
        &state.storage.root,
        &query,
        top_k.unwrap_or(4) as usize,
    ))
}
