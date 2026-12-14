//! GitHub Releases update checker (user-triggered, respects Offline Mode, never auto-executes unsigned binaries).

use std::path::PathBuf;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;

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
        &["-setup.exe", ".msi", ".exe"]
    } else if cfg!(target_os = "macos") {
        &[".dmg"]
    } else {
        &[".appimage", ".deb"]
    };

    for ext in preferred_exts {
        if let Some(asset) = assets.iter().find(|asset| {
            let lower = asset.name.to_ascii_lowercase();
            !lower.contains("cli") && lower.ends_with(ext)
        }) {
            return Some(asset.browser_download_url.clone());
        }
    }
    None
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedUpdateInfo {
    pub file_path: String,
    pub bytes_downloaded: u64,
    pub launched: bool,
}

/// Downloads the verified GitHub Release installer into the user's Downloads folder and opens it.
pub async fn download_and_open_update(
    download_url: &str,
    offline_mode: bool,
) -> Result<DownloadedUpdateInfo, AppError> {
    if offline_mode {
        return Err(AppError {
            code: ErrorCode::OfflineBlocked,
            message: "Offline Mode is enabled. Disable Offline Mode to download updates."
                .to_string(),
            retryable: false,
            details: None,
        });
    }

    let trimmed = download_url.trim();
    if !trimmed.starts_with("https://github.com/berksemerci/nidusbyte/releases/download/") {
        return Err(AppError::invalid_input(
            "Update download URL must point to an official NidusByte GitHub Release asset.",
        ));
    }

    let file_name = trimmed
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty() && !s.contains("..") && !s.contains('\\'))
        .unwrap_or("NidusByte-update-installer")
        .to_string();

    let downloads_dir: PathBuf = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    let target_path = downloads_dir.join(&file_name);
    let part_path = downloads_dir.join(format!("{file_name}.part"));

    let http = Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to initialize update download client.".to_string(),
            retryable: false,
            details: None,
        })?;

    let resp = http
        .get(trimmed)
        .header(
            USER_AGENT,
            format!("NidusByte/{}", env!("CARGO_PKG_VERSION")),
        )
        .send()
        .await
        .map_err(|e| AppError {
            code: ErrorCode::NetworkError,
            message: format!("Failed to download update installer: {e}"),
            retryable: true,
            details: None,
        })?;

    if !resp.status().is_success() {
        return Err(AppError {
            code: ErrorCode::NetworkError,
            message: format!("Update download returned HTTP {}.", resp.status().as_u16()),
            retryable: true,
            details: None,
        });
    }

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Unable to create installer file: {e}"),
            retryable: false,
            details: None,
        })?;

    let mut stream = resp.bytes_stream();
    let mut bytes_downloaded: u64 = 0;
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| AppError {
            code: ErrorCode::NetworkError,
            message: format!("Interrupted while downloading update: {e}"),
            retryable: true,
            details: None,
        })?;
        file.write_all(&chunk).await.map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed writing update installer to disk: {e}"),
            retryable: false,
            details: None,
        })?;
        bytes_downloaded = bytes_downloaded.saturating_add(chunk.len() as u64);
    }
    file.flush().await.ok();
    drop(file);

    if bytes_downloaded == 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(AppError {
            code: ErrorCode::NetworkError,
            message: "Downloaded update installer was empty.".to_string(),
            retryable: true,
            details: None,
        });
    }

    if target_path.exists() {
        let _ = tokio::fs::remove_file(&target_path).await;
    }
    tokio::fs::rename(&part_path, &target_path)
        .await
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed finalizing update installer: {e}"),
            retryable: false,
            details: None,
        })?;

    let launched = open_downloaded_installer(&target_path);

    Ok(DownloadedUpdateInfo {
        file_path: target_path.to_string_lossy().to_string(),
        bytes_downloaded,
        launched,
    })
}

fn open_downloaded_installer(path: &std::path::Path) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(path).spawn().is_ok()
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(path.parent().unwrap_or(path))
            .spawn()
            .is_ok()
    }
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
    fn pick_platform_asset_ignores_cli_binaries() {
        let assets = vec![
            GithubReleaseAsset {
                name: "nidusbyte-cli-windows-x64.exe".to_string(),
                browser_download_url: "https://example.com/cli.exe".to_string(),
            },
            GithubReleaseAsset {
                name: "NidusByte_1.1.0_x64-setup.exe".to_string(),
                browser_download_url: "https://example.com/setup.exe".to_string(),
            },
            GithubReleaseAsset {
                name: "NidusByte_1.1.0_aarch64.dmg".to_string(),
                browser_download_url: "https://example.com/app.dmg".to_string(),
            },
            GithubReleaseAsset {
                name: "NidusByte_1.1.0_amd64.AppImage".to_string(),
                browser_download_url: "https://example.com/app.AppImage".to_string(),
            },
        ];
        let picked = pick_platform_asset(&assets).expect("installer asset");
        assert!(!picked.contains("cli"));
    }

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
