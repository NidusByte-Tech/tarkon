pub mod adapters;
pub mod commands;
pub mod domain;
pub mod security;
pub mod services;
pub mod storage;

use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};

use domain::{HardwareSnapshot, Settings};
use services::api_server::LocalApiGateway;
use services::catalog::CatalogService;
use services::downloads::DownloadManager;
use services::lan_web::LanWebGateway;
use services::runtime::RuntimeSupervisor;
use services::system::extract_gguf_arg;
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
    pub lan_web: LanWebGateway,
    pub pending_gguf_open: Mutex<Option<PathBuf>>,
    pub pending_screenshot: Mutex<Option<String>>,
}

impl Default for AppState {
    fn default() -> Self {
        let storage = AppStoragePaths::platform_default();
        let initial_settings = storage.load_settings();
        let downloads = Arc::new(DownloadManager::default_hub(storage.clone()));
        let runtime = Arc::new(RuntimeSupervisor::new(storage.root.join("runtimes")));
        let pending_gguf = extract_gguf_arg(std::env::args());
        Self {
            settings: Mutex::new(initial_settings),
            last_hardware_snapshot: Mutex::new(None),
            hardware_event_seq: AtomicU64::new(0),
            catalog: CatalogService::default_hub(),
            storage,
            downloads,
            runtime,
            api_gateway: LocalApiGateway::new(),
            lan_web: LanWebGateway::new(),
            pending_gguf_open: Mutex::new(pending_gguf),
            pending_screenshot: Mutex::new(None),
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "Show Tarkon", true, None::<&str>)?;
            let hide_i = MenuItem::with_id(app, "hide", "Hide to Tray", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Tarkon", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &hide_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::with_id("tarkon-tray")
                .menu(&menu)
                .tooltip("Tarkon — Local AI by NidusByte")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(widget) = app.get_webview_window("widget") {
                            let _ = widget.hide();
                        }
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                    "quit" => {
                        if let Some(state) = app.try_state::<AppState>() {
                            state.downloads.cancel_paused_on_exit();
                            let _ = state.runtime.stop_model();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(widget) = app.get_webview_window("widget") {
                            let _ = widget.hide();
                        }
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _ = tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let minimize_to_tray = window
                    .try_state::<AppState>()
                    .and_then(|s| s.settings.lock().ok().map(|g| g.minimize_to_tray))
                    .unwrap_or(false);
                if minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else if let Some(state) = window.try_state::<AppState>() {
                    state.downloads.cancel_paused_on_exit();
                    let _ = state.runtime.stop_model();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::app_check_update,
            commands::app_download_update,
            commands::settings_get,
            commands::settings_update,
            commands::hardware_scan,
            commands::hardware_intelligence,
            commands::catalog_search,
            commands::catalog_details,
            commands::catalog_clear_cache,
            commands::compatibility_evaluate,
            commands::compatibility_inspect_installed,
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
            commands::models_inspect_gguf,
            commands::models_delete,
            commands::models_check_update,
            commands::assistants_list,
            commands::assistant_save,
            commands::assistant_delete,
            commands::offline_export,
            commands::offline_import,
            commands::runtime_status,
            commands::runtime_backends,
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
            commands::lan_web_status,
            commands::lan_web_start,
            commands::lan_web_stop,
            commands::lan_web_rotate_pin,
            commands::workspace_backup_export,
            commands::workspace_backup_import,
            commands::window_set_icon_rgba,
            commands::widget_open,
            commands::widget_close,
            commands::widget_set_height,
            commands::widget_screenshot_start,
            commands::widget_screenshot_get_pending,
            commands::widget_screenshot_complete,
            commands::widget_screenshot_cancel,
            commands::license_acceptances_list,
            commands::license_accept,
            commands::system_open_url,
            commands::chat_sessions_list,
            commands::chat_session_save,
            commands::chat_session_delete,
            commands::model_prefs_get_all,
            commands::model_prefs_save,
            commands::training_dataset_status,
            commands::training_example_save,
            commands::system_take_pending_gguf,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tarkon application");
}
