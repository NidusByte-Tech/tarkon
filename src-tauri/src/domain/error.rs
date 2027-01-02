use serde::{Deserialize, Serialize};

/// Stable error codes returned across typed IPC boundaries.
/// Error details MUST NEVER include secrets, tokens, or prompt content.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    NotImplemented,
    InvalidInput,
    StateLockFailed,
    OfflineBlocked,
    AuthRequired,
    GatedAccessRequired,
    RateLimited,
    NetworkError,
    NotFound,
    KeychainError,
    /// `details` holds an `InsufficientMemoryDetails` as JSON.
    InsufficientMemory,
    InternalError,
}

/// Structured IPC error contract defined by PROJECT_SPEC.md §12.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    pub retryable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

impl AppError {
    pub fn not_implemented(feature: &str) -> Self {
        Self {
            code: ErrorCode::NotImplemented,
            message: format!("{feature} is scheduled for an upcoming development stage."),
            retryable: false,
            details: None,
        }
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::InvalidInput,
            message: message.into(),
            retryable: false,
            details: None,
        }
    }

    pub fn state_lock_failed() -> Self {
        Self {
            code: ErrorCode::StateLockFailed,
            message: "Unable to acquire application state lock.".to_string(),
            retryable: true,
            details: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_error_serializes_with_expected_camel_case_shape() {
        let err = AppError::not_implemented("hardware_scan");
        let value = serde_json::to_value(&err).expect("serialize AppError");
        assert_eq!(value["code"], "NOT_IMPLEMENTED");
        assert_eq!(value["retryable"], false);
        assert!(value.get("details").is_none());
    }
}
