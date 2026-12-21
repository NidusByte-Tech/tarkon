//! Local-only persistence for v0.2.0 Playground features:
//! - Chat sessions (`app-data/chats/<id>.json`)
//! - Per-model saved preferences (`app-data/model_prefs.json`)
//! - Curated JSONL training dataset capture (`app-data/datasets/training_examples.jsonl`)
//!
//! Security: never logs prompt or token contents; validates session IDs against path traversal;
//! writes atomically via temp file + rename.

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ChatMessage, ErrorCode, RuntimeProfile};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSession {
    pub id: String,
    pub title: String,
    pub model_id: Option<String>,
    pub system_prompt: Option<String>,
    pub messages: Vec<ChatMessage>,
    pub created_at: String,
    pub updated_at: String,
    /// Pinned sessions stay at the top of the history list.
    #[serde(default)]
    pub pinned: bool,
}

/// Result of exporting one chat session as a Markdown file.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedChat {
    pub path: String,
}

/// Role headings used in an exported chat; supplied by the UI so they follow its language.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatExportLabels {
    pub user: String,
    pub assistant: String,
    pub system: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPreferences {
    pub model_id: String,
    pub profile: RuntimeProfile,
    pub temperature: f32,
    pub max_tokens: u32,
    pub system_prompt: String,
    #[serde(default)]
    pub enable_thinking: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingDatasetStatus {
    pub count: usize,
    pub path: String,
}

fn validate_session_id(id: &str) -> Result<&str, AppError> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.len() > 80
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::invalid_input(
            "Invalid chat session ID (only ASCII alphanumeric, '-' and '_' allowed).",
        ));
    }
    Ok(trimmed)
}

fn chats_dir(root: &Path) -> PathBuf {
    root.join("chats")
}

fn model_prefs_path(root: &Path) -> PathBuf {
    root.join("model_prefs.json")
}

fn training_jsonl_path(root: &Path) -> PathBuf {
    root.join("datasets").join("training_examples.jsonl")
}

pub(crate) fn write_json_atomic<T: Serialize>(target: &Path, value: &T) -> Result<(), AppError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to create storage directory: {e}"),
            retryable: false,
            details: None,
        })?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to serialize data: {e}"),
        retryable: false,
        details: None,
    })?;
    let tmp = target.with_extension("json.tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write temporary file: {e}"),
        retryable: false,
        details: None,
    })?;
    if std::fs::rename(&tmp, target).is_err() {
        std::fs::copy(&tmp, target).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to commit data file: {e}"),
            retryable: false,
            details: None,
        })?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(())
}

/// Lists all saved local chat sessions sorted by `updated_at` descending.
pub fn list_chat_sessions(root: &Path) -> Vec<ChatSession> {
    let dir = chats_dir(root);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut sessions = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(session) = serde_json::from_str::<ChatSession>(&raw) {
                sessions.push(session);
            }
        }
    }
    sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    sessions
}

/// Saves (creates or updates) a local chat session atomically.
pub fn save_chat_session(root: &Path, mut session: ChatSession) -> Result<ChatSession, AppError> {
    let valid_id = validate_session_id(&session.id)?.to_string();
    session.id = valid_id.clone();
    let now = utc_now_iso8601();
    if session.created_at.trim().is_empty() {
        session.created_at = now.clone();
    }
    session.updated_at = now;
    if session.title.trim().is_empty() {
        session.title = "New Chat".to_string();
    }
    let target = chats_dir(root).join(format!("{valid_id}.json"));
    write_json_atomic(&target, &session)?;
    Ok(session)
}

/// Renders a chat session as Markdown: a title, then one section per message. Attached images
/// are not embedded. Pure function, no I/O.
pub fn render_chat_markdown(session: &ChatSession, labels: &ChatExportLabels) -> String {
    let mut out = format!("# {}\n", session.title.trim());
    if let Some(system) = session
        .system_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        out.push_str(&format!("\n## {}\n\n{system}\n", labels.system.trim()));
    }
    for message in &session.messages {
        let heading = match message.role.as_str() {
            "user" => labels.user.trim(),
            "assistant" => labels.assistant.trim(),
            "system" => labels.system.trim(),
            other => other,
        };
        out.push_str(&format!("\n## {heading}\n\n{}\n", message.content.trim()));
    }
    out
}

/// Writes the session as `<title>-<id>.md` into `target_dir` and returns the file path.
pub fn export_chat_markdown(
    root: &Path,
    session_id: &str,
    labels: &ChatExportLabels,
    target_dir: &Path,
) -> Result<PathBuf, AppError> {
    let valid_id = validate_session_id(session_id)?;
    let session = list_chat_sessions(root)
        .into_iter()
        .find(|s| s.id == valid_id)
        .ok_or_else(|| AppError::invalid_input("Chat session was not found."))?;
    let slug: String = session
        .title
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .chars()
        .take(40)
        .collect();
    let file_name = if slug.is_empty() {
        format!("{valid_id}.md")
    } else {
        format!("{slug}-{valid_id}.md")
    };
    let io_error = |e: std::io::Error| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to export chat session: {e}"),
        retryable: true,
        details: None,
    };
    std::fs::create_dir_all(target_dir).map_err(io_error)?;
    let target = target_dir.join(file_name);
    std::fs::write(&target, render_chat_markdown(&session, labels)).map_err(io_error)?;
    Ok(target)
}

/// Deletes a saved local chat session by ID.
pub fn delete_chat_session(root: &Path, session_id: &str) -> Result<bool, AppError> {
    let valid_id = validate_session_id(session_id)?;
    let target = chats_dir(root).join(format!("{valid_id}.json"));
    if !target.exists() {
        return Ok(false);
    }
    std::fs::remove_file(&target).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to delete chat session: {e}"),
        retryable: false,
        details: None,
    })?;
    Ok(true)
}

/// Loads all saved per-model preferences keyed by `model_id`.
pub fn load_all_model_prefs(root: &Path) -> HashMap<String, ModelPreferences> {
    let path = model_prefs_path(root);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return HashMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

/// Saves per-model preferences atomically.
pub fn save_model_prefs(
    root: &Path,
    prefs: ModelPreferences,
) -> Result<ModelPreferences, AppError> {
    if prefs.model_id.trim().is_empty() {
        return Err(AppError::invalid_input("Model ID cannot be empty."));
    }
    let mut all = load_all_model_prefs(root);
    all.insert(prefs.model_id.clone(), prefs.clone());
    write_json_atomic(&model_prefs_path(root), &all)?;
    Ok(prefs)
}

/// Returns the current count and file path of the local JSONL training dataset.
pub fn training_dataset_status(root: &Path) -> TrainingDatasetStatus {
    let path = training_jsonl_path(root);
    let count = std::fs::read_to_string(&path)
        .map(|content| content.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);
    TrainingDatasetStatus {
        count,
        path: path.to_string_lossy().to_string(),
    }
}

/// Appends one curated chat turn as an OpenAI-format JSONL training example.
pub fn append_training_example(
    root: &Path,
    system_prompt: Option<&str>,
    user_content: &str,
    assistant_content: &str,
    model_id: Option<&str>,
) -> Result<TrainingDatasetStatus, AppError> {
    if user_content.trim().is_empty() || assistant_content.trim().is_empty() {
        return Err(AppError::invalid_input(
            "Both user prompt and assistant response are required to save a training example.",
        ));
    }

    let path = training_jsonl_path(root);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to create datasets directory: {e}"),
            retryable: false,
            details: None,
        })?;
    }

    let mut messages = Vec::new();
    if let Some(sys) = system_prompt.map(str::trim).filter(|s| !s.is_empty()) {
        messages.push(serde_json::json!({ "role": "system", "content": sys }));
    }
    messages.push(serde_json::json!({ "role": "user", "content": user_content.trim() }));
    messages.push(serde_json::json!({ "role": "assistant", "content": assistant_content.trim() }));

    let record = serde_json::json!({
        "messages": messages,
        "sourceModel": model_id,
        "savedAt": utc_now_iso8601(),
    });
    let line = serde_json::to_string(&record).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to serialize training example: {e}"),
        retryable: false,
        details: None,
    })?;

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to open training dataset file: {e}"),
            retryable: false,
            details: None,
        })?;
    writeln!(file, "{line}").map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to append training example: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(training_dataset_status(root))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_lists_and_deletes_chat_sessions_and_rejects_traversal() {
        let dir = tempfile::tempdir().expect("tempdir");
        assert!(save_chat_session(
            dir.path(),
            ChatSession {
                id: "../evil".to_string(),
                title: "Bad".to_string(),
                model_id: None,
                system_prompt: None,
                messages: vec![],
                created_at: String::new(),
                updated_at: String::new(),
                pinned: false,
            }
        )
        .is_err());

        let saved = save_chat_session(
            dir.path(),
            ChatSession {
                id: "chat-1".to_string(),
                title: "Math Test".to_string(),
                model_id: Some("hf-qwen".to_string()),
                system_prompt: Some("Be concise.".to_string()),
                messages: vec![ChatMessage {
                    role: "user".to_string(),
                    content: "2+2?".to_string(),
                    images: Vec::new(),
                }],
                created_at: String::new(),
                updated_at: String::new(),
                pinned: false,
            },
        )
        .expect("save should succeed");

        assert_eq!(saved.id, "chat-1");
        assert_eq!(list_chat_sessions(dir.path()).len(), 1);
        assert!(delete_chat_session(dir.path(), "chat-1").expect("delete"));
        assert!(list_chat_sessions(dir.path()).is_empty());
    }

    #[test]
    fn persists_model_preferences_and_appends_jsonl_examples() {
        let dir = tempfile::tempdir().expect("tempdir");
        let prefs = ModelPreferences {
            model_id: "hf-qwen-4b".to_string(),
            profile: RuntimeProfile::Balanced,
            temperature: 0.4,
            max_tokens: 1536,
            system_prompt: "Answer in Turkish.".to_string(),
            enable_thinking: true,
        };
        save_model_prefs(dir.path(), prefs.clone()).expect("save prefs");
        let loaded = load_all_model_prefs(dir.path());
        assert_eq!(loaded.get("hf-qwen-4b"), Some(&prefs));

        let st = append_training_example(
            dir.path(),
            Some("Be helpful."),
            "Hello",
            "Hi there!",
            Some("hf-qwen-4b"),
        )
        .expect("append example");
        assert_eq!(st.count, 1);
        assert!(Path::new(&st.path).is_file());
    }

    #[test]
    fn exports_a_session_as_markdown_and_reads_sessions_saved_before_pinning() {
        let dir = tempfile::tempdir().expect("tempdir");
        // A session file written before the `pinned` field existed still loads, unpinned.
        let legacy = dir.path().join("chats");
        std::fs::create_dir_all(&legacy).expect("chats dir");
        std::fs::write(
            legacy.join("chat-old.json"),
            r#"{"id":"chat-old","title":"Trip: Rome / 2026?","modelId":null,"systemPrompt":"Be brief.","messages":[{"role":"user","content":"Hi"},{"role":"assistant","content":" Hello! "}],"createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z"}"#,
        )
        .expect("write legacy session");
        let sessions = list_chat_sessions(dir.path());
        assert_eq!(sessions.len(), 1);
        assert!(!sessions[0].pinned);

        let labels = ChatExportLabels {
            user: "You".to_string(),
            assistant: "Assistant".to_string(),
            system: "System prompt".to_string(),
        };
        let out_dir = dir.path().join("exports");
        let path = export_chat_markdown(dir.path(), "chat-old", &labels, &out_dir)
            .expect("export succeeds");
        assert_eq!(
            path.file_name().and_then(|n| n.to_str()),
            Some("Trip-Rome-2026-chat-old.md")
        );
        assert_eq!(
            std::fs::read_to_string(&path).expect("exported file"),
            "# Trip: Rome / 2026?\n\n## System prompt\n\nBe brief.\n\n## You\n\nHi\n\n## Assistant\n\nHello!\n"
        );

        assert!(export_chat_markdown(dir.path(), "chat-missing", &labels, &out_dir).is_err());
        assert!(export_chat_markdown(dir.path(), "../evil", &labels, &out_dir).is_err());
    }
}
