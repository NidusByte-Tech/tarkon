use serde::{Deserialize, Serialize};

pub const MANIFEST_SCHEMA_VERSION: u32 = 1;
pub const GGUF_MAGIC_BYTES: [u8; 4] = *b"GGUF";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadState {
    Queued,
    Resolving,
    Downloading,
    Verifying,
    Installing,
    Completed,
    Paused,
    Failed,
    Cancelled,
    WaitingForSpace,
    WaitingForAuth,
}

impl DownloadState {
    pub fn is_terminal(self) -> bool {
        matches!(self, DownloadState::Completed | DownloadState::Cancelled)
    }

    pub fn is_active(self) -> bool {
        matches!(
            self,
            DownloadState::Queued
                | DownloadState::Resolving
                | DownloadState::Downloading
                | DownloadState::Verifying
                | DownloadState::Installing
        )
    }

    /// Validates allowed state transitions per PROJECT_SPEC.md §8.
    pub fn can_transition_to(self, next: DownloadState) -> bool {
        use DownloadState::*;
        match (self, next) {
            (
                Queued,
                Resolving | Paused | Cancelled | Failed | WaitingForSpace | WaitingForAuth,
            ) => true,
            (
                Resolving,
                Downloading | Paused | Cancelled | Failed | WaitingForSpace | WaitingForAuth,
            ) => true,
            (Downloading, Verifying | Paused | Cancelled | Failed | WaitingForSpace) => true,
            (Verifying, Installing | Failed | Cancelled) => true,
            (Installing, Completed | Failed) => true,
            (Paused | Failed | WaitingForSpace | WaitingForAuth, Queued | Cancelled) => true,
            (a, b) if a == b => true,
            _ => false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadJob {
    pub id: String,
    pub repo_id: String,
    pub commit_sha: String,
    pub group_id: String,
    pub file_paths: Vec<String>,
    pub state: DownloadState,
    pub bytes_done: u64,
    pub bytes_total: Option<u64>,
    pub speed_bytes_per_sec: Option<u64>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ModelProvenance {
    Huggingface,
    Local,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFileRecord {
    pub relative_path: String,
    pub local_path: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub source_hash_verified: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModelManifest {
    pub schema_version: u32,
    pub id: String,
    pub repo_id: String,
    pub commit_sha: String,
    pub group_id: String,
    pub quantization: Option<String>,
    pub provenance: ModelProvenance,
    pub install_dir: String,
    pub files: Vec<InstalledFileRecord>,
    pub total_size_bytes: u64,
    pub installed_at: String,
    pub status: String,
}

/// Validates GGUF magic header (`GGUF`).
pub fn has_valid_gguf_magic(header: &[u8]) -> bool {
    header.len() >= 4 && header[..4] == GGUF_MAGIC_BYTES
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_download_state_transitions() {
        assert!(DownloadState::Queued.can_transition_to(DownloadState::Resolving));
        assert!(DownloadState::Resolving.can_transition_to(DownloadState::Downloading));
        assert!(DownloadState::Downloading.can_transition_to(DownloadState::Verifying));
        assert!(DownloadState::Verifying.can_transition_to(DownloadState::Installing));
        assert!(DownloadState::Installing.can_transition_to(DownloadState::Completed));
        assert!(DownloadState::Paused.can_transition_to(DownloadState::Queued));
        assert!(!DownloadState::Completed.can_transition_to(DownloadState::Downloading));
        assert!(!DownloadState::Queued.can_transition_to(DownloadState::Completed));
    }

    #[test]
    fn checks_gguf_magic_header() {
        assert!(has_valid_gguf_magic(b"GGUF\x03\x00\x00\x00"));
        assert!(!has_valid_gguf_magic(b"PK\x03\x04"));
        assert!(!has_valid_gguf_magic(b"GGU"));
    }
}
