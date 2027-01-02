//! The desktop application: shared state, tray menu, window handling and command registration.
//! Compiled only with the `desktop` feature.

use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WindowEvent};

use crate::domain::{HardwareSnapshot, Settings};
use crate::services::api_server::LocalApiGateway;
use crate::services::catalog::CatalogService;
use crate::services::downloads::DownloadManager;
use crate::services::lan_web::LanWebGateway;
use crate::services::runtime::RuntimeSupervisor;
use crate::services::system::extract_gguf_arg;
use crate::storage::AppStoragePaths;
use crate::{adapters, commands, domain, services};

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
        downloads.set_limits(
            usize::from(initial_settings.max_concurrent_downloads),
            u64::from(initial_settings.download_speed_limit_kbps) * 1024,
        );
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

/// Handles to the tray menu entries, kept so their texts can follow the UI language.
pub struct TrayMenuItems {
    pub show: MenuItem<tauri::Wry>,
    pub hide: MenuItem<tauri::Wry>,
    pub quit: MenuItem<tauri::Wry>,
}

/// Re-labels the tray icon and its menu after the UI language changed.
pub fn apply_tray_language(app: &tauri::AppHandle, language: domain::Language) {
    let labels = services::tray::tray_labels(language);
    if let Some(items) = app.try_state::<TrayMenuItems>() {
        let _ = items.show.set_text(&labels.show);
        let _ = items.hide.set_text(&labels.hide);
        let _ = items.quit.set_text(&labels.quit);
    }
    if let Some(tray) = app.tray_by_id("tarkon-tray") {
        let _ = tray.set_tooltip(Some(&labels.tooltip));
    }
}

/// Registers the widget's system-wide shortcut, or clears it when the widget is disabled or
/// no shortcut is chosen. Fails when another application already owns the shortcut.
pub fn apply_widget_shortcut(
    app: &tauri::AppHandle,
    settings: &domain::Settings,
) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    if settings.chat_widget_enabled && !settings.widget_shortcut.is_empty() {
        shortcuts
            .register(settings.widget_shortcut.as_str())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Tells every window what the commands cannot: that a model has begun to load, or that a running
/// one has ended by itself.
fn report_slot_changes(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut reported = app.state::<AppState>().runtime.slot_states();
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            let runtime = Arc::clone(&app.state::<AppState>().runtime);
            let now = runtime.slot_states();
            if now != reported {
                reported = now;
                let _ = app.emit("runtime:state", runtime.status());
            }
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        commands::toggle_widget(app.clone());
                    }
                })
                .build(),
        )
        .manage(AppState::default())
        .setup(|app| {
            let startup_settings = app
                .state::<AppState>()
                .settings
                .lock()
                .map(|settings| settings.clone())
                .unwrap_or_default();
            let language = startup_settings.language;
            // A shortcut another application already owns is skipped; Settings reports it
            // when the user picks it again.
            let _ = apply_widget_shortcut(app.handle(), &startup_settings);
            let labels = services::tray::tray_labels(language);
            let show_i = MenuItem::with_id(app, "show", &labels.show, true, None::<&str>)?;
            let hide_i = MenuItem::with_id(app, "hide", &labels.hide, true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", &labels.quit, true, None::<&str>)?;
            app.manage(TrayMenuItems {
                show: show_i.clone(),
                hide: hide_i.clone(),
                quit: quit_i.clone(),
            });
            let menu = Menu::with_items(app, &[&show_i, &hide_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::with_id("tarkon-tray")
                .menu(&menu)
                .tooltip(&labels.tooltip)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => commands::show_main_window(app),
                    "hide" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                    "quit" => commands::request_quit(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        commands::show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _ = tray_builder.build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                adapters::window_chrome::apply_frameless_chrome(&window);
            }
            report_slot_changes(app.handle().clone());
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
                // The app only exits through `request_quit`, which warns about running work;
                // letting the window be destroyed would leave a hidden widget window (and the
                // process) alive with no main window to restore.
                api.prevent_close();
                if minimize_to_tray {
                    let _ = window.hide();
                } else {
                    commands::request_quit(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::app_quit,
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
            commands::download_prioritize,
            commands::hf_token_status,
            commands::hf_token_set,
            commands::hf_token_remove,
            commands::models_list,
            commands::models_embedding_ids,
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
            commands::runtime_memory,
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
            commands::chat_session_export_markdown,
            commands::knowledge_sources_list,
            commands::knowledge_source_add,
            commands::knowledge_source_remove,
            commands::knowledge_search,
            commands::tools_list,
            commands::tool_execute,
            commands::model_prefs_get_all,
            commands::model_prefs_save,
            commands::training_dataset_status,
            commands::training_example_save,
            commands::system_take_pending_gguf,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tarkon application");
}
