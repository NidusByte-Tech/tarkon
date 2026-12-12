//! External and platform adapter boundaries.
//!
//! Implemented:
//! - `platform` (Stage 1: OS hardware & disk probes)
//! - `huggingface` (Stage 2: official Hugging Face Hub API client)
//! - `credentials` (Stage 2: OS keychain / credential store)
//!
//! Planned modules:
//! - `llama_cpp` (Stage 4–5: verified llama-server adapter)

pub mod credentials;
pub mod huggingface;
pub mod platform;
