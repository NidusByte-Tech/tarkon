//! Application service boundaries for staged implementation (Stages 1–8).
//!
//! Implemented:
//! - `hardware` (Stage 1)
//! - `catalog` (Stage 2)
//! - `compatibility` (Stage 3)
//!
//! Planned modules:
//! - `downloads` & `models` (Stage 4)
//! - `runtime` (Stage 5)
//! - `benchmark` (Stage 7)
//! - `offline` (Stage 8)

pub mod catalog;
pub mod compatibility;
pub mod hardware;
