//! Typed Tauri IPC commands, grouped by feature area. Every command is re-exported here so
//! `lib.rs` registers them as `commands::<name>`; the shared imports below are visible to the
//! submodules through `use super::*`.

mod app;
mod catalog;
mod chats;
mod downloads;
mod hardware;
mod knowledge;
mod models;
mod runtime;
mod servers;
mod settings;
mod tools;
mod widget;

pub use app::*;
pub use catalog::*;
pub use chats::*;
pub use downloads::*;
pub use hardware::*;
pub use knowledge::*;
pub use models::*;
pub use runtime::*;
pub use servers::*;
pub use settings::*;
pub use tools::*;
pub use widget::*;

use std::sync::atomic::Ordering;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::adapters::credentials;
use crate::domain::runtime::build_auto_config;
use crate::domain::{
    AccelerationBackend, AppError, AppInfo, BenchmarkResult, CatalogArtifactFile,
    CatalogModelDetails, CatalogSearchRequest, CatalogSearchResponse, ChatMessage,
    CompatibilityReport, DownloadJob, ErrorCode, HardwareSnapshot, HfTokenStatus,
    InferenceDeltaEvent, InferenceDoneEvent, InferenceOptions, InferenceStartResult,
    InstallationPlan, InstalledModelManifest, ModelProvenance, RuntimeProfile,
    RuntimeStatusSnapshot, Settings, SettingsPatch,
};
use crate::services::api_server::{ApiServerStartConfig, ApiServerStatus};
use crate::services::benchmark::{
    load_benchmarks, run_local_benchmark, save_benchmark_atomic, BenchmarkRunParams,
};
use crate::services::chats::{
    append_training_example, delete_chat_session, export_chat_markdown, list_chat_sessions,
    load_all_model_prefs, save_chat_session, save_model_prefs,
    training_dataset_status as read_training_dataset_status, ChatExportLabels, ChatSession,
    ExportedChat, ModelPreferences, TrainingDatasetStatus,
};
use crate::services::compatibility::{create_installation_plan, evaluate_repo_compatibility};
use crate::services::downloads::StartDownloadParams;
use crate::services::hardware::perform_hardware_scan;
use crate::services::models::{delete_installed_model, import_local_gguf, list_installed_models};
use crate::services::offline::{export_offline_bundle, import_offline_bundle, OfflineExportResult};
use crate::services::runtime::installer::{install_llama_cpp_release, LLAMA_CPP_RELEASES_API};
use crate::services::system::set_os_autostart;
use crate::services::updater::{
    check_github_release, download_and_open_update, AppUpdateInfo, DownloadedUpdateInfo,
    DEFAULT_GITHUB_API_BASE,
};
use crate::AppState;

use crate::adapters::platform::is_snapshot_stale;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_returns_package_version_and_stage_9() {
        let info = app_info().expect("app_info should succeed");
        assert_eq!(info.name, "Tarkon");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
        assert_eq!(info.stage, "stage-9-release-ready");
    }

    #[test]
    fn hardware_service_produces_real_snapshot() {
        let snapshot = perform_hardware_scan(None);
        assert!(!snapshot.id.is_empty());
        assert!(snapshot.memory.total_bytes.is_some());
    }
}
