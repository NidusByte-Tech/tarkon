//! Tarkon's Rust core. The `desktop` feature (on by default) adds the Tauri application;
//! without it the core and `tarkon-cli` build with no window, tray or TLS library.

pub mod adapters;
pub mod domain;
pub mod security;
pub mod services;
pub mod storage;

#[cfg(feature = "desktop")]
pub mod commands;
#[cfg(feature = "desktop")]
mod desktop;
#[cfg(feature = "desktop")]
pub use desktop::*;
