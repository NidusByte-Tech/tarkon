//! Automated `llama.cpp` (`llama-server`) release installer from official `ggml-org/llama.cpp` GitHub Releases.
//! - Respects Offline Mode (returns `OFFLINE_BLOCKED` when offline).
//! - Streams release archive to a staging file, extracts with discrete OS args (no shell interpolation),
//!   verifies the `llama-server` binary exists, and moves it into `app-data/runtimes/llama_cpp`.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use url::Url;

use crate::adapters::llama_cpp::locate_llama_server_binary;
use crate::domain::{AppError, ErrorCode};

pub const LLAMA_CPP_RELEASES_API: &str =
    "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInstallResult {
    pub version: String,
    pub asset_name: String,
    pub binary_path: String,
    pub release_url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GithubRelease {
    pub tag_name: String,
    pub html_url: String,
    #[serde(default)]
    pub assets: Vec<GithubAsset>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GithubAsset {
    pub name: String,
    pub browser_download_url: String,
    #[serde(default)]
    pub digest: Option<String>,
}

/// Validates that a runtime download URL uses HTTPS on an official GitHub release host.
pub fn validate_trusted_release_url(raw_url: &str) -> Result<Url, AppError> {
    let parsed = Url::parse(raw_url.trim())
        .map_err(|_| AppError::invalid_input("Invalid runtime release download URL."))?;
    if parsed.scheme() != "https" {
        return Err(AppError::invalid_input("Runtime downloads must use HTTPS."));
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let trusted = host == "github.com"
        || host == "api.github.com"
        || host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com"
        || host == "github-releases.githubusercontent.com"
        || host.ends_with(".githubusercontent.com");
    if !trusted {
        return Err(AppError::invalid_input(format!(
            "Untrusted runtime download host rejected: '{host}'."
        )));
    }
    Ok(parsed)
}

/// Extracts an expected 64-char hex SHA-256 digest from GitHub's `asset.digest` field
/// (e.g. `"sha256:abcdef..."`) or from a `SHA256SUMS` / `.sha256` text file.
pub fn parse_expected_sha256(
    asset_name: &str,
    asset_digest: Option<&str>,
    checksum_file_body: Option<&str>,
) -> Option<String> {
    if let Some(d) = asset_digest {
        let trimmed = d.trim();
        let hex = trimmed
            .strip_prefix("sha256:")
            .or_else(|| trimmed.strip_prefix("SHA256:"))
            .unwrap_or(trimmed)
            .trim();
        if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hex.to_ascii_lowercase());
        }
    }

    if let Some(body) = checksum_file_body {
        for line in body.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let mut parts = trimmed.split_whitespace();
            let Some(hash) = parts.next() else {
                continue;
            };
            if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
                continue;
            }
            match parts.next() {
                None => return Some(hash.to_ascii_lowercase()),
                Some(file_token) => {
                    let clean_name = file_token.trim_start_matches('*');
                    if clean_name == asset_name || clean_name.ends_with(&format!("/{asset_name}")) {
                        return Some(hash.to_ascii_lowercase());
                    }
                }
            }
        }
    }

    None
}

/// Rejects archive member paths that attempt zip-slip / tar-slip traversal or absolute writes.
pub fn validate_archive_member_list(listing: &str) -> Result<(), AppError> {
    for raw_line in listing.lines() {
        let entry = raw_line.trim();
        if entry.is_empty() {
            continue;
        }
        if entry.starts_with('/')
            || entry.starts_with('\\')
            || entry.contains("..")
            || (entry.len() >= 2 && entry.as_bytes()[1] == b':')
        {
            return Err(AppError::invalid_input(format!(
                "Unsafe archive entry path rejected during runtime extraction: '{entry}'."
            )));
        }
    }
    Ok(())
}

/// Selects the best self-contained prebuilt `llama.cpp` archive for the given OS/arch/GPU preference.
pub fn pick_llama_cpp_asset<'a>(
    assets: &'a [GithubAsset],
    os: &str,
    arch: &str,
    prefer_gpu: bool,
) -> Option<&'a GithubAsset> {
    let is_archive = |name: &str| {
        (name.ends_with(".zip") || name.ends_with(".tar.gz") || name.ends_with(".tgz"))
            && !name.contains("cudart")
            && !name.contains("xcframework")
            && !name.contains(".sha256")
    };

    let candidates: Vec<&GithubAsset> = assets
        .iter()
        .filter(|a| is_archive(&a.name.to_ascii_lowercase()))
        .collect();

    let patterns: &[&str] = match (os, arch) {
        ("windows", "x86_64") => {
            if prefer_gpu {
                &["win-vulkan-x64", "win-cpu-x64"]
            } else {
                &["win-cpu-x64", "win-vulkan-x64"]
            }
        }
        ("macos", "aarch64") => &["macos-arm64"],
        ("macos", "x86_64") => &["macos-x64"],
        ("linux", "x86_64") => {
            if prefer_gpu {
                &["ubuntu-vulkan-x64", "ubuntu-x64"]
            } else {
                &["ubuntu-x64", "ubuntu-vulkan-x64"]
            }
        }
        _ => return None,
    };

    for pat in patterns {
        if let Some(found) = candidates
            .iter()
            .find(|a| a.name.to_ascii_lowercase().contains(pat))
        {
            return Some(*found);
        }
    }

    None
}

/// Downloads and installs the latest official `llama.cpp` release into `<runtimes_dir>/llama_cpp`.
pub async fn install_llama_cpp_release(
    api_url: &str,
    runtimes_dir: &Path,
    prefer_gpu: bool,
    offline_mode: bool,
) -> Result<RuntimeInstallResult, AppError> {
    if offline_mode {
        return Err(AppError {
            code: ErrorCode::OfflineBlocked,
            message:
                "Offline Mode is enabled. Disable Offline Mode in Settings to download llama.cpp."
                    .to_string(),
            retryable: false,
            details: None,
        });
    }

    let client = Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to initialize HTTP client for runtime installer.".to_string(),
            retryable: true,
            details: None,
        })?;

    let ua = format!("NidusByte/{}", env!("CARGO_PKG_VERSION"));
    let resp = client
        .get(api_url)
        .header(USER_AGENT, &ua)
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| AppError {
            code: ErrorCode::NetworkError,
            message: format!("Unable to reach GitHub Releases for llama.cpp: {e}"),
            retryable: true,
            details: None,
        })?;

    if resp.status() == StatusCode::FORBIDDEN || resp.status() == StatusCode::TOO_MANY_REQUESTS {
        return Err(AppError {
            code: ErrorCode::RateLimited,
            message: "GitHub API rate limit exceeded while fetching llama.cpp release.".to_string(),
            retryable: true,
            details: None,
        });
    }

    if !resp.status().is_success() {
        return Err(AppError {
            code: ErrorCode::NetworkError,
            message: format!(
                "GitHub Releases returned HTTP {} for llama.cpp.",
                resp.status().as_u16()
            ),
            retryable: true,
            details: None,
        });
    }

    let release: GithubRelease = resp.json().await.map_err(|_| AppError {
        code: ErrorCode::NetworkError,
        message: "Failed to parse llama.cpp release metadata from GitHub.".to_string(),
        retryable: true,
        details: None,
    })?;

    let asset = pick_llama_cpp_asset(
        &release.assets,
        std::env::consts::OS,
        std::env::consts::ARCH,
        prefer_gpu,
    )
    .ok_or_else(|| AppError {
        code: ErrorCode::NotFound,
        message: format!(
            "No compatible prebuilt llama.cpp archive was found for {}/{} in release {}.",
            std::env::consts::OS,
            std::env::consts::ARCH,
            release.tag_name
        ),
        retryable: false,
        details: None,
    })?;

    let staging_root = runtimes_dir.join(".staging_llama_cpp");
    if staging_root.exists() {
        let _ = std::fs::remove_dir_all(&staging_root);
    }
    let extract_dir = staging_root.join("extracted");
    std::fs::create_dir_all(&extract_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to prepare runtime staging directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let archive_ext = if asset.name.to_ascii_lowercase().ends_with(".tar.gz") {
        "tar.gz"
    } else if asset.name.to_ascii_lowercase().ends_with(".tgz") {
        "tgz"
    } else {
        "zip"
    };
    let archive_path = staging_root.join(format!("llama_cpp.{archive_ext}"));

    // Validate download URL is HTTPS on a trusted GitHub host before fetching.
    validate_trusted_release_url(&asset.browser_download_url)?;

    // Fetch optional companion checksum asset (`<asset>.sha256` or `SHA256SUMS*`) if published.
    let checksum_asset = release.assets.iter().find(|a| {
        let lower = a.name.to_ascii_lowercase();
        lower == format!("{}.sha256", asset.name.to_ascii_lowercase())
            || lower == "sha256sums"
            || lower == "sha256sums.txt"
    });
    let mut checksum_body: Option<String> = None;
    if let Some(cs_asset) = checksum_asset {
        if validate_trusted_release_url(&cs_asset.browser_download_url).is_ok() {
            if let Ok(cs_resp) = client
                .get(&cs_asset.browser_download_url)
                .header(USER_AGENT, &ua)
                .send()
                .await
            {
                if cs_resp.status().is_success() {
                    checksum_body = cs_resp.text().await.ok();
                }
            }
        }
    }
    let expected_sha256 = parse_expected_sha256(
        &asset.name,
        asset.digest.as_deref(),
        checksum_body.as_deref(),
    );

    // Download the archive stream to disk while computing streaming SHA-256.
    let download_resp = client
        .get(&asset.browser_download_url)
        .header(USER_AGENT, &ua)
        .send()
        .await
        .map_err(|e| AppError {
            code: ErrorCode::NetworkError,
            message: format!("Failed to download llama.cpp archive: {e}"),
            retryable: true,
            details: None,
        })?;

    if !download_resp.status().is_success() {
        return Err(AppError {
            code: ErrorCode::NetworkError,
            message: format!(
                "llama.cpp archive download failed with HTTP {}.",
                download_resp.status().as_u16()
            ),
            retryable: true,
            details: None,
        });
    }

    let mut file = tokio::fs::File::create(&archive_path)
        .await
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Unable to create temporary runtime archive: {e}"),
            retryable: false,
            details: None,
        })?;

    let mut hasher = Sha256::new();
    let mut stream = download_resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| AppError {
            code: ErrorCode::NetworkError,
            message: format!("Download interrupted while fetching llama.cpp: {e}"),
            retryable: true,
            details: None,
        })?;
        hasher.update(&bytes);
        file.write_all(&bytes).await.map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Disk write error while saving llama.cpp archive: {e}"),
            retryable: false,
            details: None,
        })?;
    }
    file.flush().await.map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to flush llama.cpp archive: {e}"),
        retryable: false,
        details: None,
    })?;
    drop(file);

    let actual_sha256: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if let Some(expected) = expected_sha256 {
        if !actual_sha256.eq_ignore_ascii_case(&expected) {
            let _ = std::fs::remove_dir_all(&staging_root);
            return Err(AppError::invalid_input(format!(
                "Runtime archive '{}' failed SHA-256 integrity verification (expected {}, got {}).",
                asset.name, expected, actual_sha256
            )));
        }
    }

    // Inspect archive entries before extraction to block zip-slip / path traversal attacks.
    let mut list_cmd = Command::new("tar");
    list_cmd.arg("-tf").arg(&archive_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        list_cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Ok(list_out) = list_cmd.output() {
        if list_out.status.success() {
            let listing = String::from_utf8_lossy(&list_out.stdout);
            if let Err(err) = validate_archive_member_list(&listing) {
                let _ = std::fs::remove_dir_all(&staging_root);
                return Err(err);
            }
        }
    }

    // Extract archive using OS `tar` with discrete arguments (no shell string interpolation).
    let mut tar_cmd = Command::new("tar");
    tar_cmd
        .arg("-xf")
        .arg(&archive_path)
        .arg("-C")
        .arg(&extract_dir);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        tar_cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let tar_output = tar_cmd.output().map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to invoke archive extractor (tar): {e}"),
        retryable: false,
        details: None,
    })?;

    if !tar_output.status.success() {
        let stderr = String::from_utf8_lossy(&tar_output.stderr);
        let _ = std::fs::remove_dir_all(&staging_root);
        return Err(AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to extract llama.cpp archive: {}", stderr.trim()),
            retryable: false,
            details: None,
        });
    }

    // Move extracted tree into `<runtimes_dir>/llama_cpp`.
    let target_dir = runtimes_dir.join("llama_cpp");
    if target_dir.exists() {
        std::fs::remove_dir_all(&target_dir).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to replace previous llama_cpp directory: {e}"),
            retryable: false,
            details: None,
        })?;
    }

    if std::fs::rename(&extract_dir, &target_dir).is_err() {
        copy_dir_recursive(&extract_dir, &target_dir).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to move extracted llama.cpp runtime: {e}"),
            retryable: false,
            details: None,
        })?;
    }
    let _ = std::fs::remove_dir_all(&staging_root);

    let binary = locate_llama_server_binary(runtimes_dir).ok_or_else(|| AppError {
        code: ErrorCode::NotFound,
        message: "Archive extracted, but llama-server executable was not found inside it."
            .to_string(),
        retryable: false,
        details: None,
    })?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(&binary) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(&binary, perms);
        }
    }

    Ok(RuntimeInstallResult {
        version: release.tag_name,
        asset_name: asset.name.clone(),
        binary_path: binary.to_string_lossy().to_string(),
        release_url: release.html_url,
    })
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dest_path: PathBuf = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path)?;
        } else {
            std::fs::copy(entry.path(), dest_path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_assets() -> Vec<GithubAsset> {
        vec![
            GithubAsset {
                name: "llama-b5000-bin-win-cpu-x64.zip".to_string(),
                browser_download_url:
                    "https://github.com/ggml-org/llama.cpp/releases/download/b5000/win-cpu.zip"
                        .to_string(),
                digest: None,
            },
            GithubAsset {
                name: "llama-b5000-bin-win-vulkan-x64.zip".to_string(),
                browser_download_url:
                    "https://github.com/ggml-org/llama.cpp/releases/download/b5000/win-vulkan.zip"
                        .to_string(),
                digest: None,
            },
            GithubAsset {
                name: "cudart-llama-bin-win-cuda-12.4-x64.zip".to_string(),
                browser_download_url:
                    "https://github.com/ggml-org/llama.cpp/releases/download/b5000/cudart.zip"
                        .to_string(),
                digest: None,
            },
            GithubAsset {
                name: "llama-b5000-bin-macos-arm64.zip".to_string(),
                browser_download_url:
                    "https://github.com/ggml-org/llama.cpp/releases/download/b5000/macos-arm64.zip"
                        .to_string(),
                digest: None,
            },
            GithubAsset {
                name: "llama-b5000-bin-ubuntu-vulkan-x64.zip".to_string(),
                browser_download_url:
                    "https://github.com/ggml-org/llama.cpp/releases/download/b5000/linux-vulkan.zip"
                        .to_string(),
                digest: None,
            },
        ]
    }

    #[test]
    fn validates_trusted_urls_checksums_and_archive_entries() {
        assert!(validate_trusted_release_url(
            "https://github.com/ggml-org/llama.cpp/releases/download/b5000/llama.zip"
        )
        .is_ok());
        assert!(validate_trusted_release_url("http://github.com/evil.zip").is_err());
        assert!(validate_trusted_release_url("https://evil.example.com/llama.zip").is_err());

        let digest = "a".repeat(64);
        assert_eq!(
            parse_expected_sha256("llama.zip", Some(&format!("sha256:{digest}")), None).as_deref(),
            Some(digest.as_str())
        );
        let sums = format!("{digest}  llama.zip\n");
        assert_eq!(
            parse_expected_sha256("llama.zip", None, Some(&sums)).as_deref(),
            Some(digest.as_str())
        );

        assert!(validate_archive_member_list("llama-server.exe\nlib/ggml.dll\n").is_ok());
        assert!(validate_archive_member_list("../escape.exe\n").is_err());
        assert!(validate_archive_member_list("/etc/passwd\n").is_err());
        assert!(validate_archive_member_list("C:\\Windows\\evil.dll\n").is_err());
    }

    #[test]
    fn picks_best_asset_per_platform_and_gpu_preference() {
        let assets = sample_assets();
        assert_eq!(
            pick_llama_cpp_asset(&assets, "windows", "x86_64", true).map(|a| a.name.as_str()),
            Some("llama-b5000-bin-win-vulkan-x64.zip")
        );
        assert_eq!(
            pick_llama_cpp_asset(&assets, "windows", "x86_64", false).map(|a| a.name.as_str()),
            Some("llama-b5000-bin-win-cpu-x64.zip")
        );
        assert_eq!(
            pick_llama_cpp_asset(&assets, "macos", "aarch64", true).map(|a| a.name.as_str()),
            Some("llama-b5000-bin-macos-arm64.zip")
        );
        assert_eq!(
            pick_llama_cpp_asset(&assets, "linux", "x86_64", true).map(|a| a.name.as_str()),
            Some("llama-b5000-bin-ubuntu-vulkan-x64.zip")
        );
    }

    #[tokio::test]
    async fn blocks_runtime_install_when_offline() {
        let dir = tempfile::tempdir().expect("tempdir");
        let err = install_llama_cpp_release(LLAMA_CPP_RELEASES_API, dir.path(), true, true)
            .await
            .expect_err("offline install must be blocked");
        assert_eq!(err.code, ErrorCode::OfflineBlocked);
    }
}
