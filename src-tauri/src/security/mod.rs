//! Security helpers for path containment and secret redaction.

use std::path::{Component, Path, PathBuf};

use crate::domain::AppError;

/// Joins `relative` onto `root` while rejecting absolute paths and `..` traversal components.
pub fn safe_join(root: &Path, relative: &Path) -> Result<PathBuf, AppError> {
    if relative.is_absolute() {
        return Err(AppError::invalid_input(
            "Absolute paths are not permitted inside managed directories.",
        ));
    }

    let mut clean = PathBuf::new();
    for component in relative.components() {
        match component {
            Component::Normal(segment) => clean.push(segment),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(AppError::invalid_input(
                    "Path traversal components are not permitted.",
                ));
            }
        }
    }

    Ok(root.join(clean))
}

/// Masks sensitive tokens so they are never emitted in logs or error details.
pub fn redact_secret(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    "[REDACTED]".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_join_allows_normal_relative_paths() {
        let root = Path::new("/app-data/models");
        let joined = safe_join(root, Path::new("org/model/file.gguf")).expect("valid join");
        assert_eq!(
            joined,
            PathBuf::from("/app-data/models/org/model/file.gguf")
        );
    }

    #[test]
    fn safe_join_rejects_parent_traversal() {
        let root = Path::new("/app-data/models");
        let err = safe_join(root, Path::new("../secrets.txt")).expect_err("must reject traversal");
        assert_eq!(err.code, crate::domain::ErrorCode::InvalidInput);
    }

    #[test]
    fn redact_secret_hides_non_empty_values() {
        assert_eq!(redact_secret("hf_secret_token_123"), "[REDACTED]");
        assert_eq!(redact_secret(""), "");
    }
}
