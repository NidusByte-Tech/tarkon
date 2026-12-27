//! Application service boundaries for staged implementation (Stages 1–8).
//!
//! Implemented:
//! - `hardware` (Stage 1)
//! - `catalog` (Stage 2)
//! - `compatibility` (Stage 3)
//! - `downloads` & `models` (Stage 4)
//! - `runtime` (Stage 5)
//! - `benchmark` & `api_server` (Stage 7)
//! - `offline` (Stage 8)
//! - `engine_server` (`tarkon-cli serve`)

pub mod api_server;
pub mod assistants;
pub mod backup;
pub mod benchmark;
pub mod catalog;
pub mod chats;
pub mod compatibility;
pub mod downloads;
pub mod engine_server;
pub mod gguf_inspect;
pub mod hardware;
pub mod knowledge;
pub mod lan_web;
pub mod licenses;
pub mod models;
pub mod offline;
pub mod runtime;
pub mod screenshot;
pub mod system;
pub mod tools;
pub mod tray;
pub mod updater;
