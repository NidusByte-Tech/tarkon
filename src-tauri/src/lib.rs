pub mod adapters;
pub mod commands;
pub mod domain;
pub mod security;
pub mod services;
pub mod storage;

use std::sync::atomic::AtomicU64;
use std::sync::Mutex;

use domain::{HardwareSnapshot, Settings};

/// Shared application state managed by Tauri.
pub struct AppState {
    pub settings: Mutex<Settings>,
    pub last_hardware_snapshot: Mutex<Option<HardwareSnapshot>>,
    pub hardware_event_seq: AtomicU64,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            settings: Mutex::new(Settings::default()),
            last_hardware_snapshot: Mutex::new(None),
            hardware_event_seq: AtomicU64::new(0),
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
