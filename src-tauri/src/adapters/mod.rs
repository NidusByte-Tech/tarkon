//! External and platform adapter boundaries.
//!
//! Implemented:
//! - `platform` (Stage 1: OS hardware & disk probes)
//! - `huggingface` (Stage 2: official Hugging Face Hub API client)
//! - `credentials` (Stage 2: OS keychain / credential store)
//! - `llama_cpp` (Stage 5: verified loopback `llama-server` adapter)

pub mod backends;
#[cfg(windows)]
pub mod child_lifetime;
pub mod credentials;
pub mod huggingface;
pub mod llama_cpp;
pub mod platform;
#[cfg(feature = "desktop")]
pub mod window_chrome;
