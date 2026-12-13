pub mod adapters;
pub mod commands;
pub mod domain;
pub mod security;
pub mod services;
pub mod storage;

use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};

use domain::{HardwareSnapshot, Settings};
use services::api_server::LocalApiGateway;
use services::catalog::CatalogService;
use services::downloads::DownloadManager;
use services::runtime::RuntimeSupervisor;
use storage::AppStoragePaths;

/// Shared application state managed by Tauri.
pub struct AppState {
    pub settings: Mutex<Settings>,
    pub last_hardware_snapshot: Mutex<Option<HardwareSnapshot>>,
    pub hardware_event_seq: AtomicU64,
    pub catalog: CatalogService,
    pub storage: AppStoragePaths,
    pub downloads: Arc<DownloadManager>,
    pub runtime: Arc<RuntimeSupervisor>,
    pub api_gateway: LocalApiGateway,
}

impl Default for AppState {
    fn default() -> Self {
        let storage = AppStoragePaths::platform_default();
        let initial_settings = storage.load_settings();
        let downloads = Arc::new(DownloadManager::default_hub(storage.clone()));
        let runtime = Arc::new(RuntimeSupervisor::new(storage.root.join("runtimes")));
        Self {
            settings: Mutex::new(initial_settings),
            last_hardware_snapshot: Mutex::new(None),
            hardware_event_seq: AtomicU64::new(0),
            catalog: CatalogService::default_hub(),
            storage,
            downloads,
            runtime,
            api_gateway: LocalApiGateway::new(),
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::app_check_update,
            commands::settings_get,
            commands::settings_update,
            commands::hardware_scan,
            commands::catalog_search,
            commands::catalog_details,
            commands::catalog_clear_cache,
            commands::compatibility_evaluate,
            commands::installation_plan,
            commands::installation_start,
            commands::downloads_list,
            commands::download_pause,
            commands::download_resume,
            commands::download_cancel,
            commands::hf_token_status,
            commands::hf_token_set,
            commands::hf_token_remove,
            commands::models_list,
            commands::models_import_local,
            commands::models_delete,
            commands::models_check_update,
            commands::offline_export,
            commands::offline_import,
            commands::runtime_status,
            commands::runtime_rescan,
            commands::runtime_install_llama_cpp,
            commands::runtime_start,
            commands::runtime_stop,
            commands::inference_generate,
            commands::inference_cancel,
            commands::benchmark_run,
            commands::benchmark_list,
            commands::api_server_status,
            commands::api_server_start,
            commands::api_server_stop,
            commands::api_server_rotate_key,
            commands::chat_sessions_list,
            commands::chat_session_save,
            commands::chat_session_delete,
            commands::model_prefs_get_all,
            commands::model_prefs_save,
            commands::training_dataset_status,
            commands::training_example_save,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NidusByte application");
}
