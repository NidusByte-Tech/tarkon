//! NidusByte License Manager — Local License Acceptance Registry & Compliance Classification.
//! Stores user license acceptances strictly on-device (`license_acceptances.json`, zero cloud).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ErrorCode};

pub const ACCEPTANCE_TEXT_VERSION: &str = "1.0";
const REGISTRY_FILE: &str = "license_acceptances.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseAcceptanceRecord {
    pub model_id: String,
    pub provider: String,
    pub publisher: Option<String>,
    pub model_revision: String,
    pub license_type: String,
    pub license_url: String,
    pub license_hash: String,
    pub accepted_at: String,
    pub accepted: bool,
    pub acceptance_text_version: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordLicenseAcceptanceInput {
    pub model_id: String,
    pub publisher: Option<String>,
    pub model_revision: String,
    pub license_type: String,
    pub license_url: String,
}

fn registry_path(root: &Path) -> PathBuf {
    root.join(REGISTRY_FILE)
}

pub fn compute_license_hash(license_type: &str, license_url: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(license_type.trim().to_ascii_lowercase().as_bytes());
    hasher.update(b"|");
    hasher.update(license_url.trim().as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn list_license_acceptances(root: &Path) -> Vec<LicenseAcceptanceRecord> {
    let path = registry_path(root);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<LicenseAcceptanceRecord>>(&raw).unwrap_or_default()
}

/// Persists a user's explicit model license acceptance atomically to `license_acceptances.json`.
pub fn record_license_acceptance(
    root: &Path,
    input: RecordLicenseAcceptanceInput,
) -> Result<LicenseAcceptanceRecord, AppError> {
    let model_id = input.model_id.trim().to_string();
    let license_type = input.license_type.trim().to_string();
    if model_id.is_empty() {
        return Err(AppError::invalid_input("Model ID cannot be empty."));
    }
    if license_type.is_empty() || license_type.eq_ignore_ascii_case("unknown") {
        return Err(AppError::invalid_input(
            "Cannot accept or download a model with an unspecified license.",
        ));
    }

    let license_url = input.license_url.trim().to_string();
    let license_hash = compute_license_hash(&license_type, &license_url);
    let record = LicenseAcceptanceRecord {
        model_id,
        provider: "huggingface".to_string(),
        publisher: input
            .publisher
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty()),
        model_revision: if input.model_revision.trim().is_empty() {
            "main".to_string()
        } else {
            input.model_revision.trim().to_string()
        },
        license_type,
        license_url,
        license_hash,
        accepted_at: utc_now_iso8601(),
        accepted: true,
        acceptance_text_version: ACCEPTANCE_TEXT_VERSION.to_string(),
    };

    let mut records = list_license_acceptances(root);
    records.retain(|r| !(r.model_id == record.model_id && r.license_hash == record.license_hash));
    records.insert(0, record.clone());

    std::fs::create_dir_all(root).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to create app data directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let path = registry_path(root);
    let tmp = root.join("license_acceptances.json.tmp");
    let json = serde_json::to_string_pretty(&records).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize license acceptance registry.".to_string(),
        retryable: false,
        details: None,
    })?;
    std::fs::write(&tmp, json).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write license registry: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp, &path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to commit license registry atomically: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(record)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_and_lists_local_license_acceptances_and_blocks_unknown() {
        let root = std::env::temp_dir().join("nidusbyte-test-license-registry");
        let _ = std::fs::remove_dir_all(&root);

        let err = record_license_acceptance(
            &root,
            RecordLicenseAcceptanceInput {
                model_id: "org/mystery".to_string(),
                publisher: Some("org".to_string()),
                model_revision: "abc123".to_string(),
                license_type: "unknown".to_string(),
                license_url: "https://huggingface.co/org/mystery".to_string(),
            },
        )
        .expect_err("unknown license must be blocked");
        assert!(err.message.contains("unspecified license"));

        let saved = record_license_acceptance(
            &root,
            RecordLicenseAcceptanceInput {
                model_id: "Qwen/Qwen2.5-7B-Instruct".to_string(),
                publisher: Some("Qwen".to_string()),
                model_revision: "deadbeef".to_string(),
                license_type: "apache-2.0".to_string(),
                license_url: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct".to_string(),
            },
        )
        .expect("record acceptance");
        assert!(saved.accepted);
        assert_eq!(saved.provider, "huggingface");
        assert_eq!(saved.acceptance_text_version, ACCEPTANCE_TEXT_VERSION);
        assert_eq!(saved.license_hash.len(), 64);

        let list = list_license_acceptances(&root);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].model_id, "Qwen/Qwen2.5-7B-Instruct");

        let _ = std::fs::remove_dir_all(&root);
    }
}
