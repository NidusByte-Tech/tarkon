//! Security helpers for path containment, OS CSPRNG token/PIN generation,
//! constant-time secret comparison, and secret redaction.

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

/// Fills `buf` with cryptographically secure random bytes from the OS CSPRNG (`getrandom`).
pub fn fill_csprng_bytes(buf: &mut [u8]) {
    getrandom::fill(buf).expect("OS CSPRNG (getrandom) must be available");
}

/// Generates a cryptographically secure hex token with `prefix` and `byte_len` random bytes.
pub fn csprng_hex_token(prefix: &str, byte_len: usize) -> String {
    let mut bytes = vec![0u8; byte_len];
    fill_csprng_bytes(&mut bytes);
    let mut out = String::with_capacity(prefix.len() + byte_len * 2);
    out.push_str(prefix);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Generates a uniformly distributed 6-digit numeric PIN (`000000`–`999999`) using rejection
/// sampling over OS CSPRNG bytes to eliminate modulo bias.
pub fn csprng_6digit_pin() -> String {
    const RANGE: u32 = 1_000_000;
    const LIMIT: u32 = (u32::MAX / RANGE) * RANGE;
    let mut buf = [0u8; 4];
    loop {
        fill_csprng_bytes(&mut buf);
        let candidate = u32::from_le_bytes(buf);
        if candidate < LIMIT {
            return format!("{:06}", candidate % RANGE);
        }
    }
}

/// Compares two secret byte slices in constant time (with respect to content) to mitigate
/// timing side-channels when verifying PINs, Bearer tokens, and API keys.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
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

    #[test]
    fn csprng_generates_unique_tokens_and_valid_pins() {
        let t1 = csprng_hex_token("nb-", 24);
        let t2 = csprng_hex_token("nb-", 24);
        assert_ne!(t1, t2);
        assert!(t1.starts_with("nb-"));
        assert_eq!(t1.len(), 3 + 48);

        let pin = csprng_6digit_pin();
        assert_eq!(pin.len(), 6);
        assert!(pin.chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn constant_time_eq_checks_exact_match() {
        assert!(constant_time_eq(b"nb-secret-123", b"nb-secret-123"));
        assert!(!constant_time_eq(b"nb-secret-123", b"nb-secret-124"));
        assert!(!constant_time_eq(b"nb-secret-123", b"nb-secret"));
    }
}
