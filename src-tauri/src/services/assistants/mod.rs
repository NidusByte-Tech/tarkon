//! Local Custom Assistant Profiles (base model + optional LoRA adapter + system prompt + parameters).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ErrorCode, RuntimeProfile};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomAssistantProfile {
    pub id: String,
    pub name: String,
    pub description: String,
    pub base_model_id: String,
    #[serde(default)]
    pub lora_path: Option<String>,
    pub system_prompt: String,
    pub profile: RuntimeProfile,
    pub temperature: f32,
    pub max_tokens: u32,
    #[serde(default)]
    pub enable_thinking: bool,
    pub created_at: String,
    pub updated_at: String,
}

fn assistants_dir(root: &Path) -> PathBuf {
    root.join("assistants")
}

fn validate_id(id: &str) -> Result<&str, AppError> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.len() > 80
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::invalid_input(
            "Assistant profile ID must contain only letters, digits, hyphens, or underscores.",
        ));
    }
    Ok(trimmed)
}

pub fn list_assistants(root: &Path) -> Vec<CustomAssistantProfile> {
    let dir = assistants_dir(root);
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(profile) = serde_json::from_str::<CustomAssistantProfile>(&raw) {
                items.push(profile);
            }
        }
    }
    items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    items
}

pub fn save_assistant(
    root: &Path,
    mut profile: CustomAssistantProfile,
) -> Result<CustomAssistantProfile, AppError> {
    let id = validate_id(&profile.id)?.to_string();
    if profile.name.trim().is_empty() {
        return Err(AppError::invalid_input("Assistant name cannot be empty."));
    }
    if profile.base_model_id.trim().is_empty() {
        return Err(AppError::invalid_input("Base model must be selected."));
    }

    let now = utc_now_iso8601();
    if profile.created_at.trim().is_empty() {
        profile.created_at = now.clone();
    }
    profile.updated_at = now;
    profile.lora_path = profile
        .lora_path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let dir = assistants_dir(root);
    std::fs::create_dir_all(&dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to create assistants directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let tmp_path = dir.join(format!("{id}.json.tmp"));
    let final_path = dir.join(format!("{id}.json"));
    let json = serde_json::to_string_pretty(&profile).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize custom assistant profile.".to_string(),
        retryable: false,
        details: None,
    })?;

    std::fs::write(&tmp_path, json).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write assistant profile: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp_path, &final_path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to commit assistant profile atomically: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(profile)
}

pub fn delete_assistant(root: &Path, id: &str) -> Result<bool, AppError> {
    let valid_id = validate_id(id)?;
    let path = assistants_dir(root).join(format!("{valid_id}.json"));
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to delete assistant profile: {e}"),
            retryable: false,
            details: None,
        })?;
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_lists_and_deletes_custom_assistant_profiles() {
        let root = std::env::temp_dir().join("nidusbyte-test-assistants");
        let _ = std::fs::remove_dir_all(&root);

        let profile = CustomAssistantProfile {
            id: "rust-coach".to_string(),
            name: "Rust Systems Coach".to_string(),
            description: "Strict Rust reviewer with LoRA adapter".to_string(),
            base_model_id: "local-abc123".to_string(),
            lora_path: Some("C:\\LoRA\\rust-coach.gguf".to_string()),
            system_prompt: "You are a senior Rust engineer.".to_string(),
            profile: RuntimeProfile::Balanced,
            temperature: 0.3,
            max_tokens: 1024,
            enable_thinking: false,
            created_at: String::new(),
            updated_at: String::new(),
        };

        let saved = save_assistant(&root, profile).expect("save");
        assert!(!saved.created_at.is_empty());

        let all = list_assistants(&root);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, "rust-coach");
        assert_eq!(
            all[0].lora_path.as_deref(),
            Some("C:\\LoRA\\rust-coach.gguf")
        );

        assert!(delete_assistant(&root, "rust-coach").expect("delete"));
        assert!(list_assistants(&root).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }
}
