//! Local assistant tool commands. The UI asks the user to approve each call first.

use super::*;
use crate::services::tools::{execute_tool, tool_specs, ToolSpec};

/// Lists the local tools the assistant may ask to use.
#[tauri::command(async)]
pub fn tools_list() -> Vec<ToolSpec> {
    tool_specs()
}

/// Runs one tool call the user has approved and returns its result as text.
#[tauri::command(async)]
pub fn tool_execute(
    state: State<'_, AppState>,
    name: String,
    arguments: serde_json::Value,
) -> Result<String, AppError> {
    execute_tool(&state.storage.root, &name, &arguments)
}
