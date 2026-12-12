pub mod adapters;
pub mod commands;
pub mod domain;
pub mod security;
pub mod services;
pub mod storage;

use std::sync::Mutex;

use domain::Settings;

/// Shared application state managed by Tauri.
pub struct AppState {
    pub settings: Mutex<Settings>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            settings: Mutex::new(Settings::default()),
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::settings_get,
            commands::settings_update,
            commands::hardware_scan,
            commands::models_list,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NidusByte application");
}
