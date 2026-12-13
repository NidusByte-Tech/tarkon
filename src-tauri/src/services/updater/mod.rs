//! GitHub Releases update checker (user-triggered, respects Offline Mode, never auto-executes unsigned binaries).

use std::time::Duration;

use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};

use crate::domain::{AppError, ErrorCode};

pub const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";
const REPO_SLUG: &str = "berksemerci/nidusbyte";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_name: Option<String>,
    pub release_notes: Option<String>,
    pub release_url: String,
    pub published_at: Option<String>,
    pub asset_download_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseResponse {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GithubReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseAsset {
    name: String,
    browser_download_url: String,
}

/// Compares `current` and `latest` semantic versions (ignoring leading `v`).
pub fn is_newer_semver(current: &str, latest: &str) -> bool {
    let parse = |s: &str| -> Option<(u64, u64, u64)> {
        let cleaned = s.trim().trim_start_matches('v').split('-').next()?;
        let mut parts = cleaned.split('.');
        let major = parts.next()?.parse::<u64>().ok()?;
        let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
        let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
        Some((major, minor, patch))
    };

    match (parse(current), parse(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

fn pick_platform_asset(assets: &[GithubReleaseAsset]) -> Option<String> {
    let preferred_exts: &[&str] = if cfg!(target_os = "windows") {
        &[".exe", ".msi"]
    } else if cfg!(target_os = "macos") {
        &[".dmg"]
    } else {
        &[".appimage", ".deb"]
    };

    assets
        .iter()
        .find(|asset| {
            let lower = asset.name.to_ascii_lowercase();
            preferred_exts.iter().any(|ext| lower.ends_with(ext))
        })
        .map(|a| a.browser_download_url.clone())
}

/// Queries GitHub Releases API for the latest NidusByte release.
pub async fn check_github_release(
    api_base: &str,
    current_version: &str,
    offline_mode: bool,
) -> Result<AppUpdateInfo, AppError> {
    if offline_mode {
        return Err(AppError {
            code: ErrorCode::OfflineBlocked,
            message: "Offline Mode is enabled. Disable Offline Mode to check GitHub Releases for updates."
                .to_string(),
            retryable: false,
            details: None,
        });
    }

    let http = Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to initialize update HTTP client.".to_string(),
            retryable: false,
            details: None,
        })?;

    let url = format!(
        "{}/repos/{REPO_SLUG}/releases/latest",
        api_base.trim_end_matches('/')
    );
    let resp = http
        .get(url)
        .header(USER_AGENT, format!("NidusByte/{current_version}"))
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| AppError {
            code: ErrorCode::NetworkError,
            message: "Unable to reach GitHub Releases API.".to_string(),
            retryable: true,
            details: None,
        })?;

    let fallback_releases_url = format!("https://github.com/{REPO_SLUG}/releases");

    // Repository has no published releases yet -> honest up-to-date response.
    if resp.status() == StatusCode::NOT_FOUND {
        return Ok(AppUpdateInfo {
            current_version: current_version.to_string(),
            latest_version: None,
            update_available: false,
            release_name: None,
            release_notes: None,
            release_url: fallback_releases_url,
            published_at: None,
            asset_download_url: None,
        });
    }

    if !resp.status().is_success() {
        return Err(AppError {
            code: ErrorCode::NetworkError,
            message: format!(
                "GitHub Releases API returned HTTP {}.",
                resp.status().as_u16()
            ),
            retryable: resp.status().is_server_error()
                || resp.status() == StatusCode::TOO_MANY_REQUESTS,
            details: None,
        });
    }

    let release: GithubReleaseResponse = resp.json().await.map_err(|_| AppError {
        code: ErrorCode::NetworkError,
        message: "Unexpected response from GitHub Releases API.".to_string(),
        retryable: true,
        details: None,
    })?;

    let latest_clean = release.tag_name.trim_start_matches('v').to_string();
    let update_available = is_newer_semver(current_version, &latest_clean);
    let notes = release.body.map(|b| {
        let trimmed = b.trim();
        if trimmed.chars().count() > 600 {
            format!("{}...", trimmed.chars().take(600).collect::<String>())
        } else {
            trimmed.to_string()
        }
    });

    Ok(AppUpdateInfo {
        current_version: current_version.to_string(),
        latest_version: Some(latest_clean),
        update_available,
        release_name: release.name,
        release_notes: notes,
        release_url: release.html_url,
        published_at: release.published_at,
        asset_download_url: pick_platform_asset(&release.assets),
    })
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    #[test]
    fn compares_semantic_versions_correctly() {
        assert!(is_newer_semver("0.1.0", "v0.2.0"));
        assert!(is_newer_semver("0.1.0", "1.0.0"));
        assert!(!is_newer_semver("0.2.0", "v0.2.0"));
        assert!(!is_newer_semver("0.2.0", "0.1.9"));
    }

    #[tokio::test]
    async fn checks_github_release_and_blocks_when_offline() {
        let err = check_github_release("http://127.0.0.1:9", "0.1.0", true)
            .await
            .expect_err("offline must block update check");
        assert_eq!(err.code, ErrorCode::OfflineBlocked);

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = socket.read(&mut buf).await;
            let body = r#"{
                "tag_name": "v0.2.0",
                "name": "NidusByte v0.2.0",
                "body": "Improved UI and performance.",
                "html_url": "https://github.com/berksemerci/nidusbyte/releases/tag/v0.2.0",
                "published_at": "2026-12-20T10:00:00Z",
                "assets": [
                    {"name": "NidusByte_0.2.0_x64-setup.exe", "browser_download_url": "https://github.com/berksemerci/nidusbyte/releases/download/v0.2.0/NidusByte_0.2.0_x64-setup.exe"}
                ]
            }"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(resp.as_bytes()).await;
            let _ = socket.shutdown().await;
        });

        let info = check_github_release(&format!("http://127.0.0.1:{port}"), "0.1.0", false)
            .await
            .expect("update check should succeed");
        assert!(info.update_available);
        assert_eq!(info.latest_version.as_deref(), Some("0.2.0"));
    }
}
