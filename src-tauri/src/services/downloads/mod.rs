//! Resumable, integrity-verified, atomic GGUF Download Manager.

pub mod queue;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header::{AUTHORIZATION, CONTENT_RANGE, LOCATION, RANGE, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Serialize;
use tokio::fs::OpenOptions;
use tokio::io::AsyncWriteExt;
use url::Url;

use crate::adapters::huggingface::DEFAULT_HF_BASE_URL;
use crate::adapters::platform::utc_now_iso8601;
use crate::domain::catalog::{parse_gguf_quantization, validate_repo_id};
use crate::domain::downloads::MANIFEST_SCHEMA_VERSION;
use crate::domain::{
    AppError, ArtifactFormat, CatalogArtifactFile, DownloadJob, DownloadState, ErrorCode,
    InstalledFileRecord, InstalledModelManifest, ModelProvenance,
};
use crate::security::safe_join;
use crate::services::models::{compute_file_sha256_and_validate_format, write_manifest_atomic};
use crate::storage::AppStoragePaths;

const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadEventPayload {
    pub seq: u64,
    pub job: DownloadJob,
}

#[derive(Debug, Clone)]
pub struct StartDownloadParams {
    pub repo_id: String,
    pub commit_sha: String,
    pub group_id: String,
    pub files: Vec<CatalogArtifactFile>,
}

struct ManagedJob {
    job: DownloadJob,
    params: StartDownloadParams,
    pause_flag: Arc<AtomicBool>,
    cancel_flag: Arc<AtomicBool>,
}

/// Simultaneous downloads when the user has not chosen a limit.
pub const DEFAULT_MAX_CONCURRENT_DOWNLOADS: usize = 2;

pub struct DownloadManager {
    base_url: Url,
    storage: AppStoragePaths,
    http: Client,
    jobs: Arc<Mutex<HashMap<String, ManagedJob>>>,
    event_seq: Arc<AtomicU64>,
    queue: queue::DownloadQueue,
}

impl DownloadManager {
    pub fn new(base_url: &str, storage: AppStoragePaths) -> Result<Self, AppError> {
        let parsed = Url::parse(base_url)
            .map_err(|_| AppError::invalid_input("Invalid download base URL."))?;
        let http = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| AppError {
                code: ErrorCode::InternalError,
                message: "Failed to initialize download HTTP client.".to_string(),
                retryable: false,
                details: None,
            })?;

        let mut initial_jobs = HashMap::new();
        let history_path = storage.root.join("downloads_history.json");
        if let Ok(raw) = std::fs::read_to_string(&history_path) {
            if let Ok(saved) = serde_json::from_str::<Vec<DownloadJob>>(&raw) {
                let mut had_incomplete = false;
                for mut job in saved {
                    if !job.state.is_terminal() && job.state != DownloadState::Failed {
                        job.state = DownloadState::Cancelled;
                        job.bytes_done = 0;
                        job.speed_bytes_per_sec = None;
                        job.error_code = None;
                        job.error_message = None;
                        job.updated_at = utc_now_iso8601();
                        had_incomplete = true;
                        let prefix = format!("{}__", job.id);
                        if let Ok(entries) = std::fs::read_dir(&storage.downloads_dir) {
                            for entry in entries.flatten() {
                                if entry.file_name().to_string_lossy().starts_with(&prefix) {
                                    let _ = std::fs::remove_file(entry.path());
                                }
                            }
                        }
                    }
                    let job_id = job.id.clone();
                    let params = StartDownloadParams {
                        repo_id: job.repo_id.clone(),
                        commit_sha: job.commit_sha.clone(),
                        group_id: job.group_id.clone(),
                        files: Vec::new(),
                    };
                    initial_jobs.insert(
                        job_id,
                        ManagedJob {
                            job,
                            params,
                            pause_flag: Arc::new(AtomicBool::new(false)),
                            cancel_flag: Arc::new(AtomicBool::new(false)),
                        },
                    );
                }
                if had_incomplete {
                    Self::persist_history_locked(&history_path, &initial_jobs);
                }
            }
        }

        Ok(Self {
            base_url: parsed,
            storage,
            http,
            jobs: Arc::new(Mutex::new(initial_jobs)),
            event_seq: Arc::new(AtomicU64::new(0)),
            queue: queue::DownloadQueue::new(DEFAULT_MAX_CONCURRENT_DOWNLOADS, 0),
        })
    }

    pub fn default_hub(storage: AppStoragePaths) -> Self {
        Self::new(DEFAULT_HF_BASE_URL, storage).expect("default Hugging Face URL must be valid")
    }

    /// Applies the user's queue limits: simultaneous downloads and total speed (0 = unlimited).
    pub fn set_limits(&self, max_concurrent: usize, speed_limit_bps: u64) {
        self.queue.set_limits(max_concurrent, speed_limit_bps);
    }

    /// Moves a job that is waiting for a free slot to the front of the queue.
    pub fn prioritize_job(&self, job_id: &str) -> bool {
        self.queue.prioritize(job_id)
    }

    pub fn storage(&self) -> &AppStoragePaths {
        &self.storage
    }

    pub fn list_jobs(&self) -> Vec<DownloadJob> {
        let Ok(guard) = self.jobs.lock() else {
            return Vec::new();
        };
        let mut items: Vec<DownloadJob> = guard.values().map(|m| m.job.clone()).collect();
        items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        items
    }

    pub fn pause_job(&self, job_id: &str) -> Result<DownloadJob, AppError> {
        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        let managed = guard.get_mut(job_id).ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Download job not found.".to_string(),
            retryable: false,
            details: None,
        })?;
        managed.pause_flag.store(true, Ordering::SeqCst);
        if managed.job.state.can_transition_to(DownloadState::Paused) {
            managed.job.state = DownloadState::Paused;
            managed.job.speed_bytes_per_sec = None;
            managed.job.updated_at = utc_now_iso8601();
        }
        let snapshot = managed.job.clone();
        Self::persist_history_locked(&self.history_file_path(), &guard);
        Ok(snapshot)
    }

    pub fn cancel_job(&self, job_id: &str) -> Result<DownloadJob, AppError> {
        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        let managed = guard.get_mut(job_id).ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Download job not found.".to_string(),
            retryable: false,
            details: None,
        })?;
        managed.cancel_flag.store(true, Ordering::SeqCst);
        if managed
            .job
            .state
            .can_transition_to(DownloadState::Cancelled)
        {
            managed.job.state = DownloadState::Cancelled;
            managed.job.bytes_done = 0;
            managed.job.speed_bytes_per_sec = None;
            managed.job.error_code = None;
            managed.job.error_message = None;
            managed.job.updated_at = utc_now_iso8601();
        }

        // Clean up any .part / cached files for the cancelled job immediately (and again after stream closes).
        self.cleanup_job_files(job_id, &managed.params.files);
        let snapshot = managed.job.clone();
        Self::persist_history_locked(&self.history_file_path(), &guard);

        Ok(snapshot)
    }

    /// Cancels all paused and in-flight downloads when the application exits, removing cached .part files
    /// and persisting the Cancelled state so they appear in History on next launch.
    pub fn cancel_paused_on_exit(&self) {
        let Ok(mut guard) = self.jobs.lock() else {
            return;
        };
        let mut changed = false;
        let to_clean: Vec<(String, Vec<CatalogArtifactFile>)> = guard
            .iter_mut()
            .filter_map(|(id, managed)| {
                if !managed.job.state.is_terminal() && managed.job.state != DownloadState::Failed {
                    managed.cancel_flag.store(true, Ordering::SeqCst);
                    managed.job.state = DownloadState::Cancelled;
                    managed.job.bytes_done = 0;
                    managed.job.speed_bytes_per_sec = None;
                    managed.job.error_code = None;
                    managed.job.error_message = None;
                    managed.job.updated_at = utc_now_iso8601();
                    changed = true;
                    Some((id.clone(), managed.params.files.clone()))
                } else {
                    None
                }
            })
            .collect();

        for (id, files) in to_clean {
            self.cleanup_job_files(&id, &files);
        }
        if changed {
            Self::persist_history_locked(&self.history_file_path(), &guard);
        }
    }

    pub fn enqueue_download(
        &self,
        params: StartDownloadParams,
        offline_mode: bool,
    ) -> Result<DownloadJob, AppError> {
        if offline_mode {
            return Err(AppError {
                code: ErrorCode::OfflineBlocked,
                message: "Offline Mode is enabled. Disable Offline Mode in Settings to download models from Hugging Face."
                    .to_string(),
                retryable: false,
                details: None,
            });
        }

        let valid_repo = validate_repo_id(&params.repo_id).map_err(AppError::invalid_input)?;
        if params.files.is_empty() {
            return Err(AppError::invalid_input(
                "At least one artifact file is required to start a download.",
            ));
        }

        let commit_sha = if params.commit_sha.trim().is_empty() {
            "main".to_string()
        } else {
            params.commit_sha.trim().to_string()
        };
        if commit_sha.contains("..") || commit_sha.contains('/') || commit_sha.contains('\\') {
            return Err(AppError::invalid_input("Invalid commit SHA."));
        }

        let total_bytes = if params.files.iter().all(|f| f.size_bytes.is_some()) {
            Some(
                params
                    .files
                    .iter()
                    .filter_map(|f| f.size_bytes)
                    .fold(0u64, u64::saturating_add),
            )
        } else {
            None
        };

        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;

        // Prevent duplicate concurrent downloads of the exact same artifact group.
        if guard.values().any(|m| {
            m.job.repo_id == valid_repo
                && m.job.commit_sha == commit_sha
                && m.job.group_id == params.group_id
                && m.job.state.is_active()
        }) {
            return Err(AppError::invalid_input(
                "This model artifact is already downloading.",
            ));
        }

        let job_id = format!(
            "dl-{}-{}",
            valid_repo.replace('/', "_"),
            self.event_seq.fetch_add(1, Ordering::Relaxed) + 1
        );

        let job = DownloadJob {
            id: job_id.clone(),
            repo_id: valid_repo.clone(),
            commit_sha: commit_sha.clone(),
            group_id: params.group_id.clone(),
            file_paths: params.files.iter().map(|f| f.path.clone()).collect(),
            state: DownloadState::Queued,
            bytes_done: 0,
            bytes_total: total_bytes,
            speed_bytes_per_sec: None,
            error_code: None,
            error_message: None,
            updated_at: utc_now_iso8601(),
        };

        guard.insert(
            job_id,
            ManagedJob {
                job: job.clone(),
                params: StartDownloadParams {
                    repo_id: valid_repo,
                    commit_sha,
                    group_id: params.group_id,
                    files: params.files,
                },
                pause_flag: Arc::new(AtomicBool::new(false)),
                cancel_flag: Arc::new(AtomicBool::new(false)),
            },
        );

        Ok(job)
    }

    pub fn prepare_resume(
        &self,
        job_id: &str,
        offline_mode: bool,
    ) -> Result<DownloadJob, AppError> {
        if offline_mode {
            return Err(AppError {
                code: ErrorCode::OfflineBlocked,
                message: "Offline Mode is enabled. Disable Offline Mode to resume downloads."
                    .to_string(),
                retryable: false,
                details: None,
            });
        }

        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        let managed = guard.get_mut(job_id).ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Download job not found.".to_string(),
            retryable: false,
            details: None,
        })?;

        if !managed.job.state.can_transition_to(DownloadState::Queued) {
            return Err(AppError::invalid_input(
                "Download job cannot be resumed from its current state.",
            ));
        }

        managed.pause_flag.store(false, Ordering::SeqCst);
        managed.cancel_flag.store(false, Ordering::SeqCst);
        managed.job.state = DownloadState::Queued;
        managed.job.error_code = None;
        managed.job.error_message = None;
        managed.job.updated_at = utc_now_iso8601();
        Ok(managed.job.clone())
    }

    /// Executes a queued download job to completion (downloading -> verifying -> installing -> completed).
    pub async fn run_job<F>(
        &self,
        job_id: &str,
        models_root: &Path,
        token: Option<&str>,
        on_event: F,
    ) -> Result<InstalledModelManifest, AppError>
    where
        F: Fn(DownloadEventPayload) + Send + Sync,
    {
        self.storage
            .ensure_dirs(Some(models_root))
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to prepare storage directories: {e}"),
                retryable: false,
                details: None,
            })?;

        let (params, pause_flag, cancel_flag) = {
            let guard = self
                .jobs
                .lock()
                .map_err(|_| AppError::state_lock_failed())?;
            let managed = guard.get(job_id).ok_or_else(|| AppError {
                code: ErrorCode::NotFound,
                message: "Download job not found.".to_string(),
                retryable: false,
                details: None,
            })?;
            (
                managed.params.clone(),
                Arc::clone(&managed.pause_flag),
                Arc::clone(&managed.cancel_flag),
            )
        };

        // Wait for a free slot; the job stays `Queued` and can be paused, cancelled or moved
        // to the front meanwhile.
        let Some(_slot) = self
            .queue
            .wait_for_slot(job_id, || {
                cancel_flag.load(Ordering::SeqCst) || pause_flag.load(Ordering::SeqCst)
            })
            .await
        else {
            if cancel_flag.load(Ordering::SeqCst) {
                self.cleanup_job_files(job_id, &params.files);
                self.transition(job_id, DownloadState::Cancelled, None, &on_event);
                return Err(AppError::invalid_input("Download cancelled."));
            }
            self.transition(job_id, DownloadState::Paused, None, &on_event);
            return Err(AppError::invalid_input("Download paused."));
        };

        self.transition(job_id, DownloadState::Resolving, None, &on_event);
        self.transition(job_id, DownloadState::Downloading, None, &on_event);

        let mut downloaded_parts: Vec<(CatalogArtifactFile, PathBuf)> = Vec::new();
        let mut cumulative_done = 0u64;

        for file in &params.files {
            if cancel_flag.load(Ordering::SeqCst) {
                self.cleanup_job_files(job_id, &params.files);
                self.transition(job_id, DownloadState::Cancelled, None, &on_event);
                return Err(AppError::invalid_input("Download cancelled."));
            }
            if pause_flag.load(Ordering::SeqCst) {
                self.transition(job_id, DownloadState::Paused, None, &on_event);
                return Err(AppError::invalid_input("Download paused."));
            }

            let part_path = self.part_file_path(job_id, &file.path)?;
            if let Some(parent) = part_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }

            let file_url = self
                .base_url
                .join(&format!(
                    "/{}/resolve/{}/{}",
                    params.repo_id, params.commit_sha, file.path
                ))
                .map_err(|_| AppError::invalid_input("Failed to build artifact download URL."))?;

            let bytes_for_file = match self
                .download_single_file(
                    job_id,
                    file_url,
                    &part_path,
                    token,
                    cumulative_done,
                    &pause_flag,
                    &cancel_flag,
                    &on_event,
                )
                .await
            {
                Ok(n) => n,
                Err(err) => {
                    if pause_flag.load(Ordering::SeqCst) {
                        self.transition(job_id, DownloadState::Paused, None, &on_event);
                    } else if cancel_flag.load(Ordering::SeqCst) {
                        self.cleanup_job_files(job_id, &params.files);
                        self.transition(job_id, DownloadState::Cancelled, None, &on_event);
                    } else if matches!(
                        err.code,
                        ErrorCode::AuthRequired | ErrorCode::GatedAccessRequired
                    ) {
                        self.transition(
                            job_id,
                            DownloadState::WaitingForAuth,
                            Some(&err),
                            &on_event,
                        );
                    } else {
                        self.transition(job_id, DownloadState::Failed, Some(&err), &on_event);
                    }
                    return Err(err);
                }
            };

            cumulative_done = cumulative_done.saturating_add(bytes_for_file);
            downloaded_parts.push((file.clone(), part_path));
        }

        // Verification stage: format header + expected size + SHA-256
        if cancel_flag.load(Ordering::SeqCst) {
            self.cleanup_job_files(job_id, &params.files);
            self.transition(job_id, DownloadState::Cancelled, None, &on_event);
            return Err(AppError::invalid_input("Download cancelled."));
        }
        self.transition(job_id, DownloadState::Verifying, None, &on_event);
        let mut verified_files: Vec<(CatalogArtifactFile, PathBuf, String, u64, bool)> = Vec::new();
        let primary_format = downloaded_parts
            .first()
            .map(|(f, _)| f.format)
            .unwrap_or(ArtifactFormat::Gguf);

        for (file, part_path) in downloaded_parts {
            if cancel_flag.load(Ordering::SeqCst) {
                self.cleanup_job_files(job_id, &params.files);
                self.transition(job_id, DownloadState::Cancelled, None, &on_event);
                return Err(AppError::invalid_input("Download cancelled."));
            }
            let (sha256, actual_size, valid_header) =
                compute_file_sha256_and_validate_format(&part_path, file.format)?;
            if !valid_header {
                let _ = std::fs::remove_file(&part_path);
                let err = AppError::invalid_input(format!(
                    "Downloaded file '{}' failed {:?} header verification.",
                    file.path, file.format
                ));
                self.transition(job_id, DownloadState::Failed, Some(&err), &on_event);
                return Err(err);
            }

            if let Some(expected_size) = file.size_bytes {
                if actual_size != expected_size {
                    let _ = std::fs::remove_file(&part_path);
                    let err = AppError::invalid_input(format!(
                        "Size mismatch for '{}': expected {expected_size} bytes, got {actual_size}.",
                        file.path
                    ));
                    self.transition(job_id, DownloadState::Failed, Some(&err), &on_event);
                    return Err(err);
                }
            }

            let source_verified = if let Some(ref expected_sha) = file.sha256 {
                if !expected_sha.eq_ignore_ascii_case(&sha256) {
                    let _ = std::fs::remove_file(&part_path);
                    let err = AppError::invalid_input(format!(
                        "SHA-256 verification failed for '{}'; corrupted file rejected.",
                        file.path
                    ));
                    self.transition(job_id, DownloadState::Failed, Some(&err), &on_event);
                    return Err(err);
                }
                true
            } else {
                false
            };

            verified_files.push((file, part_path, sha256, actual_size, source_verified));
        }

        // Atomic installation stage
        if cancel_flag.load(Ordering::SeqCst) {
            self.cleanup_job_files(job_id, &params.files);
            self.transition(job_id, DownloadState::Cancelled, None, &on_event);
            return Err(AppError::invalid_input("Download cancelled."));
        }
        self.transition(job_id, DownloadState::Installing, None, &on_event);
        let safe_repo_segment = params.repo_id.replace('/', "__");
        let install_dir = safe_join(
            models_root,
            Path::new(&format!("{safe_repo_segment}/{}", params.commit_sha)),
        )?;
        std::fs::create_dir_all(&install_dir).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to create model install directory: {e}"),
            retryable: false,
            details: None,
        })?;

        let mut file_records = Vec::new();
        let mut total_size = 0u64;

        for (file, part_path, sha256, actual_size, source_verified) in verified_files {
            let final_path = safe_join(&install_dir, Path::new(&file.path))?;
            if let Some(parent) = final_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| AppError {
                    code: ErrorCode::InternalError,
                    message: format!("Failed to create artifact subdirectory: {e}"),
                    retryable: false,
                    details: None,
                })?;
            }

            // Atomic rename (with cross-device fallback copy+remove if downloads_dir is on a different volume).
            if std::fs::rename(&part_path, &final_path).is_err() {
                std::fs::copy(&part_path, &final_path).map_err(|e| AppError {
                    code: ErrorCode::InternalError,
                    message: format!("Failed to move verified file into model store: {e}"),
                    retryable: false,
                    details: None,
                })?;
                let _ = std::fs::remove_file(&part_path);
            }

            total_size = total_size.saturating_add(actual_size);
            file_records.push(InstalledFileRecord {
                relative_path: file.path,
                local_path: final_path.to_string_lossy().to_string(),
                size_bytes: actual_size,
                sha256,
                source_hash_verified: source_verified,
            });
        }

        let quantization = file_records
            .first()
            .and_then(|f| parse_gguf_quantization(&f.relative_path));

        let manifest = InstalledModelManifest {
            schema_version: MANIFEST_SCHEMA_VERSION,
            id: format!(
                "hf-{}-{}",
                safe_repo_segment,
                &params.commit_sha[..params.commit_sha.len().min(12)]
            ),
            repo_id: params.repo_id,
            commit_sha: params.commit_sha,
            group_id: params.group_id,
            format: primary_format,
            quantization,
            provenance: ModelProvenance::Huggingface,
            install_dir: install_dir.to_string_lossy().to_string(),
            files: file_records,
            total_size_bytes: total_size,
            installed_at: utc_now_iso8601(),
            status: "installed".to_string(),
        };

        write_manifest_atomic(&install_dir, &manifest)?;
        if cancel_flag.load(Ordering::SeqCst) {
            self.cleanup_job_files(job_id, &params.files);
            let _ = std::fs::remove_dir_all(&install_dir);
            self.transition(job_id, DownloadState::Cancelled, None, &on_event);
            return Err(AppError::invalid_input("Download cancelled."));
        }
        self.transition(job_id, DownloadState::Completed, None, &on_event);
        Ok(manifest)
    }

    #[allow(clippy::too_many_arguments)]
    async fn download_single_file<F>(
        &self,
        job_id: &str,
        initial_url: Url,
        part_path: &Path,
        token: Option<&str>,
        base_bytes_done: u64,
        pause_flag: &AtomicBool,
        cancel_flag: &AtomicBool,
        on_event: &F,
    ) -> Result<u64, AppError>
    where
        F: Fn(DownloadEventPayload) + Send + Sync,
    {
        let existing_len = std::fs::metadata(part_path).map(|m| m.len()).unwrap_or(0);
        let mut current_url = initial_url;
        let mut redirects = 0;

        let response = loop {
            let mut req = self
                .http
                .get(current_url.clone())
                .header(USER_AGENT, format!("Tarkon/{}", env!("CARGO_PKG_VERSION")));
            if existing_len > 0 {
                req = req.header(RANGE, format!("bytes={existing_len}-"));
            }
            if let Some(secret) = token {
                if self.is_trusted_auth_host(&current_url) {
                    req = req.header(AUTHORIZATION, format!("Bearer {secret}"));
                }
            }

            let resp = req.send().await.map_err(|_| AppError {
                code: ErrorCode::NetworkError,
                message: "Network error while downloading model artifact.".to_string(),
                retryable: true,
                details: None,
            })?;

            if resp.status().is_redirection() {
                if redirects >= MAX_REDIRECTS {
                    return Err(AppError {
                        code: ErrorCode::NetworkError,
                        message: "Too many redirects while downloading artifact.".to_string(),
                        retryable: false,
                        details: None,
                    });
                }
                let Some(loc) = resp.headers().get(LOCATION).and_then(|v| v.to_str().ok()) else {
                    break resp;
                };
                current_url = current_url.join(loc).map_err(|_| AppError {
                    code: ErrorCode::NetworkError,
                    message: "Invalid redirect location during download.".to_string(),
                    retryable: false,
                    details: None,
                })?;
                redirects += 1;
                continue;
            }
            break resp;
        };

        let status = response.status();
        let append_mode = match status {
            StatusCode::PARTIAL_CONTENT => {
                // Verify Content-Range starts at existing_len before appending.
                let valid_range = response
                    .headers()
                    .get(CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.starts_with(&format!("bytes {existing_len}-")))
                    .unwrap_or(false);
                if existing_len > 0 && valid_range {
                    true
                } else {
                    return Err(AppError {
                        code: ErrorCode::NetworkError,
                        message:
                            "Server returned 206 Partial Content with mismatched Content-Range."
                                .to_string(),
                        retryable: true,
                        details: None,
                    });
                }
            }
            StatusCode::OK => {
                // Server ignored Range or returned full file; NEVER append a 200 body onto existing .part.
                false
            }
            StatusCode::UNAUTHORIZED => {
                return Err(AppError {
                    code: ErrorCode::AuthRequired,
                    message: "Authentication required to download this model.".to_string(),
                    retryable: false,
                    details: None,
                });
            }
            StatusCode::FORBIDDEN => {
                return Err(AppError {
                    code: ErrorCode::GatedAccessRequired,
                    message: "Access denied. Accept the model's license terms on Hugging Face."
                        .to_string(),
                    retryable: false,
                    details: None,
                });
            }
            other => {
                return Err(AppError {
                    code: ErrorCode::NetworkError,
                    message: format!("Download failed with HTTP {}.", other.as_u16()),
                    retryable: other.is_server_error() || other == StatusCode::TOO_MANY_REQUESTS,
                    details: None,
                });
            }
        };

        let mut file = if append_mode {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(part_path)
                .await
        } else {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(part_path)
                .await
        }
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Unable to open .part file for writing: {e}"),
            retryable: false,
            details: None,
        })?;

        let mut file_bytes_done = if append_mode { existing_len } else { 0 };
        let start_time = Instant::now();
        let mut last_emit = Instant::now();
        let mut session_bytes = 0u64;
        let mut stream = response.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            if cancel_flag.load(Ordering::SeqCst) {
                let _ = file.flush().await;
                return Err(AppError::invalid_input("Download cancelled."));
            }
            if pause_flag.load(Ordering::SeqCst) {
                let _ = file.flush().await;
                return Err(AppError::invalid_input("Download paused."));
            }

            let chunk = chunk_res.map_err(|_| AppError {
                code: ErrorCode::NetworkError,
                message: "Connection interrupted during download.".to_string(),
                retryable: true,
                details: None,
            })?;
            file.write_all(&chunk).await.map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Disk write failed during download: {e}"),
                retryable: false,
                details: None,
            })?;

            file_bytes_done = file_bytes_done.saturating_add(chunk.len() as u64);
            session_bytes = session_bytes.saturating_add(chunk.len() as u64);
            if let Some(delay) = self
                .queue
                .throttle_delay(session_bytes, start_time.elapsed())
            {
                tokio::time::sleep(delay).await;
            }

            if last_emit.elapsed() >= Duration::from_millis(200) {
                let elapsed_secs = start_time.elapsed().as_secs_f64().max(0.05);
                let speed = (session_bytes as f64 / elapsed_secs) as u64;
                self.update_progress(
                    job_id,
                    base_bytes_done.saturating_add(file_bytes_done),
                    Some(speed),
                    on_event,
                );
                last_emit = Instant::now();
            }
        }

        file.flush().await.map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to flush downloaded file: {e}"),
            retryable: false,
            details: None,
        })?;

        self.update_progress(
            job_id,
            base_bytes_done.saturating_add(file_bytes_done),
            None,
            on_event,
        );

        Ok(file_bytes_done)
    }

    fn is_trusted_auth_host(&self, target: &Url) -> bool {
        let same_origin = target.host_str() == self.base_url.host_str()
            && target.port_or_known_default() == self.base_url.port_or_known_default();
        if same_origin {
            return true;
        }
        matches!(target.host_str(), Some("huggingface.co")) && target.scheme() == "https"
    }

    fn history_file_path(&self) -> PathBuf {
        self.storage.root.join("downloads_history.json")
    }

    fn persist_history_locked(path: &Path, guard: &HashMap<String, ManagedJob>) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut items: Vec<DownloadJob> = guard.values().map(|m| m.job.clone()).collect();
        items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        items.truncate(100);
        if let Ok(json) = serde_json::to_string_pretty(&items) {
            let tmp_path = path.with_extension("json.tmp");
            if std::fs::write(&tmp_path, json).is_ok() && std::fs::rename(&tmp_path, path).is_err()
            {
                let _ = std::fs::remove_file(path);
                let _ = std::fs::rename(&tmp_path, path);
            }
        }
    }

    fn part_file_path(&self, job_id: &str, relative_file: &str) -> Result<PathBuf, AppError> {
        let safe_name = relative_file.replace(['/', '\\'], "_");
        safe_join(
            &self.storage.downloads_dir,
            Path::new(&format!("{job_id}__{safe_name}.part")),
        )
    }

    fn cleanup_job_files(&self, job_id: &str, files: &[CatalogArtifactFile]) {
        for file in files {
            if let Ok(part_path) = self.part_file_path(job_id, &file.path) {
                let _ = std::fs::remove_file(part_path);
            }
        }
        let prefix = format!("{job_id}__");
        if let Ok(entries) = std::fs::read_dir(&self.storage.downloads_dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().starts_with(&prefix) {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }

    fn update_progress<F>(&self, job_id: &str, bytes_done: u64, speed: Option<u64>, on_event: &F)
    where
        F: Fn(DownloadEventPayload) + Send + Sync,
    {
        let job_snapshot = {
            let Ok(mut guard) = self.jobs.lock() else {
                return;
            };
            let Some(managed) = guard.get_mut(job_id) else {
                return;
            };
            managed.job.bytes_done = bytes_done;
            managed.job.speed_bytes_per_sec = speed;
            managed.job.updated_at = utc_now_iso8601();
            managed.job.clone()
        };
        let seq = self.event_seq.fetch_add(1, Ordering::Relaxed) + 1;
        on_event(DownloadEventPayload {
            seq,
            job: job_snapshot,
        });
    }

    fn transition<F>(
        &self,
        job_id: &str,
        next: DownloadState,
        error: Option<&AppError>,
        on_event: &F,
    ) where
        F: Fn(DownloadEventPayload) + Send + Sync,
    {
        let job_snapshot = {
            let Ok(mut guard) = self.jobs.lock() else {
                return;
            };
            let Some(managed) = guard.get_mut(job_id) else {
                return;
            };
            managed.job.state = next;
            if let Some(err) = error {
                managed.job.error_code = Some(format!("{:?}", err.code));
                managed.job.error_message = Some(err.message.clone());
            } else if matches!(next, DownloadState::Completed | DownloadState::Downloading) {
                managed.job.error_code = None;
                managed.job.error_message = None;
            }
            if matches!(next, DownloadState::Cancelled) {
                managed.job.bytes_done = 0;
                managed.job.error_code = None;
                managed.job.error_message = None;
            }
            if !matches!(next, DownloadState::Downloading) {
                managed.job.speed_bytes_per_sec = None;
            }
            managed.job.updated_at = utc_now_iso8601();
            let snapshot = managed.job.clone();
            if matches!(
                next,
                DownloadState::Completed
                    | DownloadState::Cancelled
                    | DownloadState::Failed
                    | DownloadState::Paused
            ) {
                Self::persist_history_locked(&self.history_file_path(), &guard);
            }
            snapshot
        };
        let seq = self.event_seq.fetch_add(1, Ordering::Relaxed) + 1;
        on_event(DownloadEventPayload {
            seq,
            job: job_snapshot,
        });
    }
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;
    use crate::domain::ArtifactFormat;
    use crate::services::models::{
        delete_installed_model, import_local_gguf, list_installed_models,
    };

    fn sha256_hex(data: &[u8]) -> String {
        let mut h = Sha256::new();
        h.update(data);
        h.finalize().iter().map(|b| format!("{b:02x}")).collect()
    }

    async fn spawn_binary_server<F>(handler: F) -> String
    where
        F: Fn(String) -> Vec<u8> + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let handler = Arc::new(handler);

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let h = Arc::clone(&handler);
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 4096];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let resp = h(req);
                    let _ = socket.write_all(&resp).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        format!("http://127.0.0.1:{port}")
    }

    #[tokio::test]
    async fn resumes_partial_download_with_206_and_verifies_sha256() {
        let full_payload: Vec<u8> = [b"GGUF".as_slice(), &[1u8; 4092]].concat();
        let expected_sha = sha256_hex(&full_payload);
        let payload_clone = full_payload.clone();

        let base = spawn_binary_server(move |req| {
            if req.to_ascii_lowercase().contains("range: bytes=1024-") {
                let slice = &payload_clone[1024..];
                let mut out = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 1024-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload_clone.len() - 1,
                    payload_clone.len(),
                    slice.len()
                )
                .into_bytes();
                out.extend_from_slice(slice);
                out
            } else {
                let mut out = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload_clone.len()
                )
                .into_bytes();
                out.extend_from_slice(&payload_clone);
                out
            }
        })
        .await;

        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().to_path_buf());
        storage.ensure_dirs(None).unwrap();

        let manager = DownloadManager::new(&base, storage.clone()).unwrap();
        let job = manager
            .enqueue_download(
                StartDownloadParams {
                    repo_id: "org/test-gguf".to_string(),
                    commit_sha: "abc123def456".to_string(),
                    group_id: "test-Q4_K_M.gguf".to_string(),
                    files: vec![CatalogArtifactFile {
                        path: "test-Q4_K_M.gguf".to_string(),
                        size_bytes: Some(full_payload.len() as u64),
                        sha256: Some(expected_sha.clone()),
                        format: ArtifactFormat::Gguf,
                        quantization: Some("Q4_K_M".to_string()),
                        shard_index: None,
                        shard_total: None,
                        installable_in_mvp: true,
                    }],
                },
                false,
            )
            .unwrap();

        // Pre-seed first 1024 bytes as an interrupted .part file.
        let part_path = manager.part_file_path(&job.id, "test-Q4_K_M.gguf").unwrap();
        std::fs::write(&part_path, &full_payload[..1024]).unwrap();

        let manifest = manager
            .run_job(&job.id, &storage.models_dir, None, |_| {})
            .await
            .expect("206 resume should complete and verify");

        assert_eq!(manifest.files.len(), 1);
        assert_eq!(manifest.files[0].sha256, expected_sha);
        assert!(manifest.files[0].source_hash_verified);
        assert_eq!(list_installed_models(&storage.models_dir).unwrap().len(), 1);
    }

    #[tokio::test]
    async fn resets_part_file_when_server_returns_200_instead_of_206() {
        let full_payload: Vec<u8> = [b"GGUF".as_slice(), &[7u8; 2044]].concat();
        let expected_sha = sha256_hex(&full_payload);
        let payload_clone = full_payload.clone();

        let base = spawn_binary_server(move |_req| {
            // Always returns 200 OK even when Range is sent.
            let mut out = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload_clone.len()
            )
            .into_bytes();
            out.extend_from_slice(&payload_clone);
            out
        })
        .await;

        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().to_path_buf());
        storage.ensure_dirs(None).unwrap();

        let manager = DownloadManager::new(&base, storage.clone()).unwrap();
        let job = manager
            .enqueue_download(
                StartDownloadParams {
                    repo_id: "org/reset-test".to_string(),
                    commit_sha: "rev1".to_string(),
                    group_id: "reset-Q4_K_M.gguf".to_string(),
                    files: vec![CatalogArtifactFile {
                        path: "reset-Q4_K_M.gguf".to_string(),
                        size_bytes: Some(full_payload.len() as u64),
                        sha256: Some(expected_sha.clone()),
                        format: ArtifactFormat::Gguf,
                        quantization: Some("Q4_K_M".to_string()),
                        shard_index: None,
                        shard_total: None,
                        installable_in_mvp: true,
                    }],
                },
                false,
            )
            .unwrap();

        // Pre-seed stale garbage bytes that MUST be overwritten on 200 OK.
        let part_path = manager
            .part_file_path(&job.id, "reset-Q4_K_M.gguf")
            .unwrap();
        std::fs::write(&part_path, [9u8; 512]).unwrap();

        let manifest = manager
            .run_job(&job.id, &storage.models_dir, None, |_| {})
            .await
            .expect("200 reset should cleanly overwrite stale .part");
        assert_eq!(manifest.total_size_bytes, full_payload.len() as u64);
        assert_eq!(manifest.files[0].sha256, expected_sha);
    }

    #[tokio::test]
    async fn rejects_corrupted_file_on_sha256_mismatch() {
        let payload: Vec<u8> = [b"GGUF".as_slice(), &[3u8; 508]].concat();
        let payload_clone = payload.clone();
        let base = spawn_binary_server(move |_req| {
            let mut out = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload_clone.len()
            )
            .into_bytes();
            out.extend_from_slice(&payload_clone);
            out
        })
        .await;

        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().to_path_buf());
        storage.ensure_dirs(None).unwrap();

        let manager = DownloadManager::new(&base, storage.clone()).unwrap();
        let job = manager
            .enqueue_download(
                StartDownloadParams {
                    repo_id: "org/corrupt".to_string(),
                    commit_sha: "rev1".to_string(),
                    group_id: "bad.gguf".to_string(),
                    files: vec![CatalogArtifactFile {
                        path: "bad.gguf".to_string(),
                        size_bytes: Some(payload.len() as u64),
                        sha256: Some(
                            "0000000000000000000000000000000000000000000000000000000000000000"
                                .to_string(),
                        ),
                        format: ArtifactFormat::Gguf,
                        quantization: None,
                        shard_index: None,
                        shard_total: None,
                        installable_in_mvp: true,
                    }],
                },
                false,
            )
            .unwrap();

        let err = manager
            .run_job(&job.id, &storage.models_dir, None, |_| {})
            .await
            .expect_err("corrupted sha256 must fail");
        assert_eq!(err.code, ErrorCode::InvalidInput);
        assert!(list_installed_models(&storage.models_dir)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn local_gguf_import_and_delete_preserves_external_file() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().join("appdata"));
        storage.ensure_dirs(None).unwrap();

        let external_gguf = tmp.path().join("my-custom-Q4_K_M.gguf");
        std::fs::write(&external_gguf, [b"GGUF".as_slice(), &[42u8; 252]].concat()).unwrap();

        let manifest =
            import_local_gguf(&storage.models_dir, external_gguf.to_str().unwrap()).unwrap();
        assert_eq!(manifest.provenance, ModelProvenance::Local);
        assert_eq!(manifest.quantization.as_deref(), Some("Q4_K_M"));
        assert_eq!(list_installed_models(&storage.models_dir).unwrap().len(), 1);

        // Deleting local import removes manifest but MUST preserve the user's external file.
        delete_installed_model(&storage.models_dir, &manifest.id, true).unwrap();
        assert!(list_installed_models(&storage.models_dir)
            .unwrap()
            .is_empty());
        assert!(
            external_gguf.exists(),
            "External local GGUF file must never be deleted"
        );
    }

    #[test]
    fn cancel_job_removes_cached_part_files_and_keeps_cancelled_history() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().join("appdata"));
        storage.ensure_dirs(None).unwrap();

        let manager = DownloadManager::new("http://127.0.0.1:9", storage.clone()).unwrap();

        let job = manager
            .enqueue_download(
                StartDownloadParams {
                    repo_id: "org/test-cancel".to_string(),
                    commit_sha: "abc123456789".to_string(),
                    group_id: "model-Q4_K_M.gguf".to_string(),
                    files: vec![CatalogArtifactFile {
                        path: "model-Q4_K_M.gguf".to_string(),
                        size_bytes: Some(1024),
                        sha256: None,
                        format: ArtifactFormat::Gguf,
                        quantization: Some("Q4_K_M".to_string()),
                        shard_index: None,
                        shard_total: None,
                        installable_in_mvp: true,
                    }],
                },
                false,
            )
            .unwrap();

        let part_path = manager
            .part_file_path(&job.id, "model-Q4_K_M.gguf")
            .unwrap();
        std::fs::write(&part_path, vec![1u8; 512]).unwrap();
        assert!(part_path.exists());

        let cancelled = manager.cancel_job(&job.id).unwrap();
        assert_eq!(cancelled.state, DownloadState::Cancelled);
        assert_eq!(cancelled.bytes_done, 0);
        assert!(
            !part_path.exists(),
            "Cancelled job .part cache file must be removed from disk"
        );

        let history = manager.list_jobs();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].state, DownloadState::Cancelled);
    }

    #[test]
    fn paused_download_becomes_cancelled_and_persists_on_exit() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().join("appdata"));
        storage.ensure_dirs(None).unwrap();

        let manager = DownloadManager::new("http://127.0.0.1:9", storage.clone()).unwrap();
        let job = manager
            .enqueue_download(
                StartDownloadParams {
                    repo_id: "org/paused-on-exit".to_string(),
                    commit_sha: "def456789012".to_string(),
                    group_id: "model-Q4_K_M.gguf".to_string(),
                    files: vec![CatalogArtifactFile {
                        path: "model-Q4_K_M.gguf".to_string(),
                        size_bytes: Some(2048),
                        sha256: None,
                        format: ArtifactFormat::Gguf,
                        quantization: Some("Q4_K_M".to_string()),
                        shard_index: None,
                        shard_total: None,
                        installable_in_mvp: true,
                    }],
                },
                false,
            )
            .unwrap();

        let part_path = manager
            .part_file_path(&job.id, "model-Q4_K_M.gguf")
            .unwrap();
        std::fs::write(&part_path, vec![7u8; 1024]).unwrap();

        let paused = manager.pause_job(&job.id).unwrap();
        assert_eq!(paused.state, DownloadState::Paused);
        assert!(part_path.exists());

        // Simulate app exit: paused download must become Cancelled and delete .part file.
        manager.cancel_paused_on_exit();
        assert!(
            !part_path.exists(),
            "Paused download .part file must be deleted on exit"
        );

        // Simulate reopening the app: cancelled entry must still appear in History.
        let reloaded = DownloadManager::new("http://127.0.0.1:9", storage).unwrap();
        let history = reloaded.list_jobs();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].repo_id, "org/paused-on-exit");
        assert_eq!(history[0].state, DownloadState::Cancelled);
        assert_eq!(history[0].bytes_done, 0);
    }

    #[tokio::test]
    async fn queued_downloads_run_one_at_a_time_in_priority_order_within_the_speed_limit() {
        let payload: Vec<u8> = [b"GGUF".as_slice(), &vec![3u8; 199_996]].concat();
        let sha256 = sha256_hex(&payload);
        let size = payload.len() as u64;
        let base = spawn_binary_server(move |_| {
            let mut out = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                payload.len()
            )
            .into_bytes();
            out.extend_from_slice(&payload);
            out
        })
        .await;

        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().to_path_buf());
        storage.ensure_dirs(None).unwrap();
        let manager = Arc::new(DownloadManager::new(&base, storage.clone()).unwrap());
        // One at a time, 400 kB/s: each 200 kB file needs about half a second.
        manager.set_limits(1, 400_000);

        let started_order = Arc::new(Mutex::new(Vec::<String>::new()));
        let started_at = Instant::now();
        let mut tasks = Vec::new();
        let mut ids = Vec::new();
        for name in ["first", "second", "third"] {
            let file = format!("{name}-Q4_K_M.gguf");
            let job = manager
                .enqueue_download(
                    StartDownloadParams {
                        repo_id: format!("org/{name}"),
                        commit_sha: "abc123def456".to_string(),
                        group_id: file.clone(),
                        files: vec![CatalogArtifactFile {
                            path: file,
                            size_bytes: Some(size),
                            sha256: Some(sha256.clone()),
                            format: ArtifactFormat::Gguf,
                            quantization: Some("Q4_K_M".to_string()),
                            shard_index: None,
                            shard_total: None,
                            installable_in_mvp: true,
                        }],
                    },
                    false,
                )
                .unwrap();
            ids.push(job.id.clone());
            let (manager, order) = (Arc::clone(&manager), Arc::clone(&started_order));
            let models_dir = storage.models_dir.clone();
            tasks.push(tokio::spawn(async move {
                manager
                    .run_job(&job.id, &models_dir, None, |event| {
                        if event.job.state == DownloadState::Resolving {
                            order.lock().unwrap().push(event.job.repo_id.clone());
                        }
                    })
                    .await
            }));
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert_eq!(manager.queue.waiting_ids(), ids[1..]);
        assert!(manager.prioritize_job(&ids[2]));

        for task in tasks {
            task.await.unwrap().expect("download completes");
        }
        assert_eq!(
            *started_order.lock().unwrap(),
            ["org/first", "org/third", "org/second"]
        );
        assert!(
            started_at.elapsed() >= Duration::from_millis(1300),
            "three 200 kB files at 400 kB/s finished too fast: {:?}",
            started_at.elapsed()
        );
    }
}
