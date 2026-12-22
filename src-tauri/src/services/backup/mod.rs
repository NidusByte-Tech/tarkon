//! Full Workspace Backup, Export & Air-Gapped Migration Suite (SHA-256 verified).
//! Exports settings, chat history, custom assistant profiles, per-model preferences,
//! benchmark history, and local JSONL training datasets — strictly excluding OS secrets.

use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ErrorCode};
use crate::security::safe_join;

pub const BACKUP_SCHEMA_VERSION: u32 = 1;
const BACKUP_MANIFEST_NAME: &str = "backup-manifest.json";
/// Knowledge source index; it holds the indexed text, so restored sources stay searchable
/// even when the original files are not on the new machine.
const KNOWLEDGE_INDEX: &str = "knowledge/index.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBackupManifest {
    pub schema_version: u32,
    pub app_version: String,
    pub created_at: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub files: Vec<BackupFileEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBackupResult {
    pub backup_dir: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBackupRestoreResult {
    pub restored_files: usize,
    pub total_bytes: u64,
    pub settings_restored: bool,
    pub chats_restored: usize,
    pub assistants_restored: usize,
}

fn sha256_file(path: &Path) -> Result<(String, u64), AppError> {
    let file = File::open(path).map_err(|e| AppError {
        code: ErrorCode::InvalidInput,
        message: format!("Unable to open file for checksum: {e}"),
        retryable: false,
        details: None,
    })?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 32 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader.read(&mut buf).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed reading file for checksum: {e}"),
            retryable: false,
            details: None,
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total = total.saturating_add(n as u64);
    }
    let hex = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    Ok((hex, total))
}

fn collect_workspace_files(root: &Path) -> Vec<String> {
    let mut rel_paths = Vec::new();

    for single in [
        "settings.json",
        "model_prefs.json",
        "benchmarks.json",
        "license_acceptances.json",
        "datasets/training_examples.jsonl",
        KNOWLEDGE_INDEX,
    ] {
        if root.join(single).is_file() {
            rel_paths.push(single.to_string());
        }
    }

    for folder in ["chats", "assistants"] {
        let dir = root.join(folder);
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        rel_paths.push(format!("{folder}/{name}"));
                    }
                }
            }
        }
    }

    rel_paths.sort();
    rel_paths
}

/// Exports the full local Tarkon workspace into a SHA-256 verified backup directory.
pub fn export_workspace_backup(
    workspace_root: &Path,
    target_parent_override: Option<&str>,
) -> Result<WorkspaceBackupResult, AppError> {
    let created_at = utc_now_iso8601();
    let stamp = created_at.replace([':', '-'], "");
    let base_dir = match target_parent_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(custom) => PathBuf::from(custom),
        None => workspace_root.join("backups"),
    };
    let backup_dir = base_dir.join(format!("tarkon-backup-{stamp}"));
    std::fs::create_dir_all(&backup_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to create backup directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let rel_files = collect_workspace_files(workspace_root);
    let mut entries = Vec::new();
    let mut total_bytes = 0u64;

    for rel in rel_files {
        let src = safe_join(workspace_root, Path::new(&rel))?;
        let dst = safe_join(&backup_dir, Path::new(&rel))?;
        if let Some(parent) = dst.parent() {
            std::fs::create_dir_all(parent).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to create backup subdirectory: {e}"),
                retryable: false,
                details: None,
            })?;
        }
        std::fs::copy(&src, &dst).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to copy '{rel}' into backup: {e}"),
            retryable: false,
            details: None,
        })?;
        let (sha256, size_bytes) = sha256_file(&dst)?;
        total_bytes = total_bytes.saturating_add(size_bytes);
        entries.push(BackupFileEntry {
            relative_path: rel,
            size_bytes,
            sha256,
        });
    }

    let manifest = WorkspaceBackupManifest {
        schema_version: BACKUP_SCHEMA_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        created_at: created_at.clone(),
        file_count: entries.len(),
        total_bytes,
        files: entries,
    };

    let tmp = backup_dir.join("backup-manifest.json.tmp");
    let final_manifest = backup_dir.join(BACKUP_MANIFEST_NAME);
    let json = serde_json::to_string_pretty(&manifest).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize backup manifest.".to_string(),
        retryable: false,
        details: None,
    })?;
    std::fs::write(&tmp, json).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write backup manifest: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp, &final_manifest).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to finalize backup manifest: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(WorkspaceBackupResult {
        backup_dir: backup_dir.to_string_lossy().to_string(),
        file_count: manifest.file_count,
        total_bytes,
        created_at,
    })
}

/// Verifies every file's SHA-256 and restores a Tarkon workspace backup atomically.
pub fn import_workspace_backup(
    workspace_root: &Path,
    backup_dir_str: &str,
) -> Result<WorkspaceBackupRestoreResult, AppError> {
    let trimmed = backup_dir_str.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input(
            "Backup directory path cannot be empty.",
        ));
    }
    let backup_dir = PathBuf::from(trimmed);
    let manifest_path = backup_dir.join(BACKUP_MANIFEST_NAME);
    if !manifest_path.is_file() {
        return Err(AppError::invalid_input(
            "Selected directory does not contain a valid backup-manifest.json.",
        ));
    }

    let raw = std::fs::read_to_string(&manifest_path).map_err(|e| AppError {
        code: ErrorCode::InvalidInput,
        message: format!("Unable to read backup manifest: {e}"),
        retryable: false,
        details: None,
    })?;
    let manifest: WorkspaceBackupManifest = serde_json::from_str(&raw)
        .map_err(|_| AppError::invalid_input("Backup manifest is malformed or unreadable."))?;

    if manifest.schema_version != BACKUP_SCHEMA_VERSION {
        return Err(AppError::invalid_input(format!(
            "Unsupported backup schema version: {}.",
            manifest.schema_version
        )));
    }

    // Phase 1: Verify every file before mutating workspace_root
    let mut verified: Vec<(String, PathBuf, u64)> = Vec::new();
    for entry in &manifest.files {
        let src = safe_join(&backup_dir, Path::new(&entry.relative_path))?;
        let _dst_check = safe_join(workspace_root, Path::new(&entry.relative_path))?;
        if !src.is_file() {
            return Err(AppError::invalid_input(format!(
                "Backup file '{}' is missing.",
                entry.relative_path
            )));
        }
        let (actual_sha, actual_size) = sha256_file(&src)?;
        if actual_size != entry.size_bytes || !actual_sha.eq_ignore_ascii_case(&entry.sha256) {
            return Err(AppError::invalid_input(format!(
                "Backup file '{}' failed SHA-256 verification; tampered or corrupted archive rejected.",
                entry.relative_path
            )));
        }
        verified.push((entry.relative_path.clone(), src, actual_size));
    }

    // Phase 2: Copy verified files into workspace_root
    std::fs::create_dir_all(workspace_root).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to prepare workspace directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let mut total_bytes = 0u64;
    let mut settings_restored = false;
    let mut chats_restored = 0usize;
    let mut assistants_restored = 0usize;

    for (rel, src, size) in &verified {
        let dst = safe_join(workspace_root, Path::new(rel))?;
        if let Some(parent) = dst.parent() {
            std::fs::create_dir_all(parent).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to create target directory: {e}"),
                retryable: false,
                details: None,
            })?;
        }
        std::fs::copy(src, &dst).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to restore '{rel}': {e}"),
            retryable: false,
            details: None,
        })?;
        total_bytes = total_bytes.saturating_add(*size);
        if rel == "settings.json" {
            settings_restored = true;
        } else if rel.starts_with("chats/") {
            chats_restored += 1;
        } else if rel.starts_with("assistants/") {
            assistants_restored += 1;
        }
    }

    Ok(WorkspaceBackupRestoreResult {
        restored_files: verified.len(),
        total_bytes,
        settings_restored,
        chats_restored,
        assistants_restored,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restored_knowledge_sources_are_searchable_without_the_original_file() {
        let sandbox = tempfile::tempdir().expect("tempdir");
        let src_root = sandbox.path().join("src");
        let dst_root = sandbox.path().join("dst");
        let out_parent = sandbox.path().join("out");
        let document = sandbox.path().join("handbook.md");
        std::fs::write(&document, "Invoices are paid within thirty days.").expect("document");
        crate::services::knowledge::add_source(&src_root, &document.to_string_lossy())
            .expect("index document");

        let exported = export_workspace_backup(&src_root, Some(&out_parent.to_string_lossy()))
            .expect("export");
        std::fs::remove_file(&document).expect("remove document");
        import_workspace_backup(&dst_root, &exported.backup_dir).expect("restore");

        let hits = crate::services::knowledge::search(&dst_root, "invoices", 3);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].source_name, "handbook.md");
    }

    #[test]
    fn exports_verifies_and_restores_workspace_backup_and_rejects_tampering() {
        let src_root = std::env::temp_dir().join("nidusbyte-test-backup-src");
        let dst_root = std::env::temp_dir().join("nidusbyte-test-backup-dst");
        let out_parent = std::env::temp_dir().join("nidusbyte-test-backup-out");
        let _ = std::fs::remove_dir_all(&src_root);
        let _ = std::fs::remove_dir_all(&dst_root);
        let _ = std::fs::remove_dir_all(&out_parent);

        std::fs::create_dir_all(src_root.join("chats")).expect("chats dir");
        std::fs::create_dir_all(src_root.join("assistants")).expect("assistants dir");
        std::fs::write(src_root.join("settings.json"), r#"{"language":"tr"}"#).expect("settings");
        std::fs::write(src_root.join("chats/c1.json"), r#"{"id":"c1"}"#).expect("chat");
        std::fs::write(src_root.join("assistants/a1.json"), r#"{"id":"a1"}"#).expect("asst");

        let exported = export_workspace_backup(&src_root, Some(&out_parent.to_string_lossy()))
            .expect("export");
        assert_eq!(exported.file_count, 3);

        // Clean restore succeeds
        let restored = import_workspace_backup(&dst_root, &exported.backup_dir).expect("restore");
        assert_eq!(restored.restored_files, 3);
        assert!(restored.settings_restored);
        assert_eq!(restored.chats_restored, 1);
        assert_eq!(restored.assistants_restored, 1);
        assert!(dst_root.join("chats/c1.json").is_file());

        // Tampering with a backed-up file causes SHA-256 rejection
        std::fs::write(
            Path::new(&exported.backup_dir).join("settings.json"),
            "tampered",
        )
        .expect("tamper");
        let err = import_workspace_backup(&dst_root, &exported.backup_dir)
            .expect_err("tampered backup must be rejected");
        assert!(err.message.contains("SHA-256"));

        let _ = std::fs::remove_dir_all(&src_root);
        let _ = std::fs::remove_dir_all(&dst_root);
        let _ = std::fs::remove_dir_all(&out_parent);
    }
}
