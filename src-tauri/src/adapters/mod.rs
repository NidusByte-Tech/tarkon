//! External and platform adapter boundaries.
//!
//! Implemented:
//! - `platform` (Stage 1: OS hardware & disk probes)
//!
//! Planned modules:
//! - `huggingface` (Stage 2: official Hugging Face Hub API client)
//! - `credentials` (Stage 2: OS keychain / credential store)
//! - `llama_cpp` (Stage 4–5: verified llama-server adapter)

pub mod platform;
