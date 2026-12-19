//! OS credential store adapter for optional Hugging Face access tokens.
//! Tokens are never written to SQLite, frontend state, logs, or error details.

use keyring::Entry;

use crate::domain::{AppError, ErrorCode};

const SERVICE_NAME: &str = "io.nidusbyte.tarkon";
const LEGACY_SERVICE_NAME: &str = "io.nidusbyte.desktop";
const HF_TOKEN_ACCOUNT: &str = "huggingface_access_token";

fn entry() -> Result<Entry, AppError> {
    Entry::new(SERVICE_NAME, HF_TOKEN_ACCOUNT).map_err(|_| AppError {
        code: ErrorCode::KeychainError,
        message: "Unable to access the OS credential store.".to_string(),
        retryable: false,
        details: None,
    })
}

fn legacy_entry() -> Option<Entry> {
    Entry::new(LEGACY_SERVICE_NAME, HF_TOKEN_ACCOUNT).ok()
}

pub fn set_hf_token(token: &str) -> Result<(), AppError> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input(
            "Hugging Face token cannot be empty.",
        ));
    }
    entry()?.set_password(trimmed).map_err(|_| AppError {
        code: ErrorCode::KeychainError,
        message: "Failed to store Hugging Face token in the OS credential store.".to_string(),
        retryable: false,
        details: None,
    })
}

pub fn get_hf_token() -> Result<Option<String>, AppError> {
    match entry()?.get_password() {
        Ok(secret) if !secret.trim().is_empty() => Ok(Some(secret)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => {
            if let Some(legacy) = legacy_entry() {
                if let Ok(secret) = legacy.get_password() {
                    if !secret.trim().is_empty() {
                        return Ok(Some(secret));
                    }
                }
            }
            Ok(None)
        }
        Err(_) => Err(AppError {
            code: ErrorCode::KeychainError,
            message: "Failed to read Hugging Face token from the OS credential store.".to_string(),
            retryable: false,
            details: None,
        }),
    }
}

pub fn remove_hf_token() -> Result<(), AppError> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(AppError {
            code: ErrorCode::KeychainError,
            message: "Failed to remove Hugging Face token from the OS credential store."
                .to_string(),
            retryable: false,
            details: None,
        }),
    }
}

pub fn has_hf_token() -> Result<bool, AppError> {
    Ok(get_hf_token()?.is_some())
}
