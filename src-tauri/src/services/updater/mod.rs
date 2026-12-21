//! GitHub Releases update checker (user-triggered, respects Offline Mode). Installers are only
//! opened after their SHA-256 matches the checksum manifest published with the release.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

use crate::domain::{AppError, ErrorCode};

pub const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";
const REPO_SLUG: &str = "NidusByte-Tech/tarkon";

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

/// Lower-cased URL prefix every update installer must be served from.
const OFFICIAL_DOWNLOAD_PREFIX: &str =
    "https://github.com/nidusbyte-tech/tarkon/releases/download/";
/// Upper bound for a release checksum manifest (they are a few hundred bytes in practice).
const MAX_CHECKSUM_MANIFEST_BYTES: usize = 1024 * 1024;

/// Name of the per-platform checksum manifest published by `.github/workflows/release.yml`.
fn checksum_manifest_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "SHA256SUMS-Windows.txt"
    } else if cfg!(target_os = "macos") {
        "SHA256SUMS-macOS.txt"
    } else {
        "SHA256SUMS-Linux.txt"
    }
}

/// GitHub replaces characters outside `[A-Za-z0-9._-]` in uploaded asset names with `.`.
fn normalize_asset_name(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c.to_ascii_lowercase()
            } else {
                '.'
            }
        })
        .collect()
}

/// Finds the SHA-256 recorded for `file_name` in a `sha256sum`-style manifest.
fn parse_expected_sha256(manifest: &str, file_name: &str) -> Option<String> {
    let wanted = normalize_asset_name(file_name);
    manifest.lines().find_map(|line| {
        let line = line.trim();
        let (hash, rest) = line.split_once(char::is_whitespace)?;
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        let listed = rest.trim().trim_start_matches('*');
        (normalize_asset_name(listed) == wanted).then(|| hash.to_ascii_lowercase())
    })
}

fn update_error(code: ErrorCode, message: impl Into<String>, retryable: bool) -> AppError {
    AppError {
        code,
        message: message.into(),
        retryable,
        details: None,
    }
}

/// Splits a release asset URL into its release base (`.../download/<tag>/`) and file name,
/// rejecting anything that is not exactly `<prefix><tag>/<file>`.
fn split_release_asset_url<'a>(
    url: &'a str,
    allowed_prefix: &str,
) -> Result<(&'a str, &'a str), AppError> {
    let invalid = || {
        AppError::invalid_input(
            "Update download URL must point to an official Tarkon GitHub Release asset.",
        )
    };
    if !url
        .to_ascii_lowercase()
        .starts_with(&allowed_prefix.to_ascii_lowercase())
    {
        return Err(invalid());
    }
    let tail = &url[allowed_prefix.len()..];
    let mut segments = tail.split('/');
    let (Some(tag), Some(file_name), None) = (segments.next(), segments.next(), segments.next())
    else {
        return Err(invalid());
    };
    let safe = |s: &str| {
        !s.is_empty()
            && s != "."
            && s != ".."
            && !s.contains(['\\', '?', '#', '%', ':'])
            && !s.chars().any(char::is_control)
    };
    if !safe(tag) || !safe(file_name) {
        return Err(invalid());
    }
    let base_len = url.len() - file_name.len();
    Ok((&url[..base_len], file_name))
}

/// Downloads the official GitHub Release installer into the user's Downloads folder, verifies
/// it against the release's published SHA-256 manifest, and only then opens it.
pub async fn download_and_open_update(
    download_url: &str,
    offline_mode: bool,
) -> Result<DownloadedUpdateInfo, AppError> {
    if offline_mode {
        return Err(update_error(
            ErrorCode::OfflineBlocked,
            "Offline Mode is enabled. Disable Offline Mode to download updates.",
            false,
        ));
    }

    let downloads_dir: PathBuf = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    let mut info =
        download_verified_update(download_url, OFFICIAL_DOWNLOAD_PREFIX, &downloads_dir).await?;
    info.launched = open_downloaded_installer(Path::new(&info.file_path));
    Ok(info)
}

/// Downloads `download_url` into `target_dir` and verifies its SHA-256 against the checksum
/// manifest published next to it. The file is never moved to its final name (and never
/// launched) unless the digest matches. The manifest is served from the same release, so this
/// detects corrupted or swapped assets; it is not a substitute for OS code signing.
async fn download_verified_update(
    download_url: &str,
    allowed_prefix: &str,
    target_dir: &Path,
) -> Result<DownloadedUpdateInfo, AppError> {
    let trimmed = download_url.trim();
    let (release_base, file_name) = split_release_asset_url(trimmed, allowed_prefix)?;
    let target_path = target_dir.join(file_name);
    let part_path = target_dir.join(format!("{file_name}.part"));

    let http = Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|_| {
            update_error(
                ErrorCode::InternalError,
                "Failed to initialize update download client.",
                false,
            )
        })?;
    let user_agent = format!("Tarkon/{}", env!("CARGO_PKG_VERSION"));

    let manifest_url = format!("{release_base}{}", checksum_manifest_name());
    let manifest_resp = http
        .get(&manifest_url)
        .header(USER_AGENT, &user_agent)
        .send()
        .await
        .map_err(|e| {
            update_error(
                ErrorCode::NetworkError,
                format!("Failed to download the release checksum manifest: {e}"),
                true,
            )
        })?;
    if !manifest_resp.status().is_success() {
        return Err(update_error(
            ErrorCode::NetworkError,
            format!(
                "This release does not provide a checksum manifest (HTTP {}), so the installer cannot be verified. Download it manually from GitHub Releases.",
                manifest_resp.status().as_u16()
            ),
            manifest_resp.status().is_server_error(),
        ));
    }
    let manifest_bytes = manifest_resp.bytes().await.map_err(|e| {
        update_error(
            ErrorCode::NetworkError,
            format!("Interrupted while downloading the release checksum manifest: {e}"),
            true,
        )
    })?;
    if manifest_bytes.len() > MAX_CHECKSUM_MANIFEST_BYTES {
        return Err(update_error(
            ErrorCode::NetworkError,
            "Release checksum manifest is unexpectedly large.",
            false,
        ));
    }
    let expected_sha256 =
        parse_expected_sha256(&String::from_utf8_lossy(&manifest_bytes), file_name).ok_or_else(
            || {
                update_error(
            ErrorCode::NetworkError,
            "The release checksum manifest does not list this installer, so it cannot be verified.",
            false,
        )
            },
        )?;

    let resp = http
        .get(trimmed)
        .header(USER_AGENT, &user_agent)
        .send()
        .await
        .map_err(|e| {
            update_error(
                ErrorCode::NetworkError,
                format!("Failed to download update installer: {e}"),
                true,
            )
        })?;

    if !resp.status().is_success() {
        return Err(update_error(
            ErrorCode::NetworkError,
            format!("Update download returned HTTP {}.", resp.status().as_u16()),
            true,
        ));
    }

    let mut file = tokio::fs::File::create(&part_path).await.map_err(|e| {
        update_error(
            ErrorCode::InternalError,
            format!("Unable to create installer file: {e}"),
            false,
        )
    })?;

    let mut stream = resp.bytes_stream();
    let mut hasher = Sha256::new();
    let mut bytes_downloaded: u64 = 0;
    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(chunk) => chunk,
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(update_error(
                    ErrorCode::NetworkError,
                    format!("Interrupted while downloading update: {e}"),
                    true,
                ));
            }
        };
        if let Err(e) = file.write_all(&chunk).await {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(update_error(
                ErrorCode::InternalError,
                format!("Failed writing update installer to disk: {e}"),
                false,
            ));
        }
        hasher.update(&chunk);
        bytes_downloaded = bytes_downloaded.saturating_add(chunk.len() as u64);
    }
    file.flush().await.ok();
    drop(file);

    if bytes_downloaded == 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(update_error(
            ErrorCode::NetworkError,
            "Downloaded update installer was empty.",
            true,
        ));
    }

    let actual_sha256 = format!("{:x}", hasher.finalize());
    if actual_sha256 != expected_sha256 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(update_error(
            ErrorCode::InternalError,
            "The downloaded installer does not match the SHA-256 published for this release. It was deleted and not opened.",
            true,
        ));
    }

    if target_path.exists() {
        let _ = tokio::fs::remove_file(&target_path).await;
    }
    tokio::fs::rename(&part_path, &target_path)
        .await
        .map_err(|e| {
            update_error(
                ErrorCode::InternalError,
                format!("Failed finalizing update installer: {e}"),
                false,
            )
        })?;

    Ok(DownloadedUpdateInfo {
        file_path: target_path.to_string_lossy().to_string(),
        bytes_downloaded,
        launched: false,
    })
}

fn open_downloaded_installer(path: &Path) -> bool {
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

/// Queries GitHub Releases API for the latest Tarkon release.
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
        .header(USER_AGENT, format!("Tarkon/{current_version}"))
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
                name: "tarkon-cli-windows-x64.exe".to_string(),
                browser_download_url: "https://example.com/cli.exe".to_string(),
            },
            GithubReleaseAsset {
                name: "Tarkon_1.1.0_x64-setup.exe".to_string(),
                browser_download_url: "https://example.com/setup.exe".to_string(),
            },
            GithubReleaseAsset {
                name: "Tarkon_1.1.0_aarch64.dmg".to_string(),
                browser_download_url: "https://example.com/app.dmg".to_string(),
            },
            GithubReleaseAsset {
                name: "Tarkon_1.1.0_amd64.AppImage".to_string(),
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

    /// Serves `routes` (path suffix -> body) over loopback HTTP until the listener is dropped.
    async fn spawn_release_server(routes: Vec<(&'static str, Vec<u8>)>) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    return;
                };
                let mut buf = vec![0u8; 4096];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = request.split_whitespace().nth(1).unwrap_or("").to_string();
                let body = routes
                    .iter()
                    .find(|(suffix, _)| path.ends_with(suffix))
                    .map(|(_, body)| body.clone());
                let head = match &body {
                    Some(body) => format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    ),
                    None => {
                        "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                            .to_string()
                    }
                };
                let _ = socket.write_all(head.as_bytes()).await;
                if let Some(body) = body {
                    let _ = socket.write_all(&body).await;
                }
                let _ = socket.shutdown().await;
            }
        });
        port
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    #[test]
    fn parses_sha256sum_manifests_in_text_and_binary_mode() {
        let a = "a".repeat(64);
        let b = "B".repeat(64);
        let manifest = format!(
            "{a}  Tarkon_1.3.0_x64-setup.exe\n{b} *Tarkon 1.3.0 x64.msi\nnot-a-hash  other.exe\n"
        );
        assert_eq!(
            parse_expected_sha256(&manifest, "Tarkon_1.3.0_x64-setup.exe"),
            Some(a)
        );
        // GitHub publishes "Tarkon 1.3.0 x64.msi" as "Tarkon.1.3.0.x64.msi".
        assert_eq!(
            parse_expected_sha256(&manifest, "Tarkon.1.3.0.x64.msi"),
            Some(b.to_ascii_lowercase())
        );
        assert_eq!(parse_expected_sha256(&manifest, "other.exe"), None);
        assert_eq!(parse_expected_sha256(&manifest, "missing.exe"), None);
    }

    #[test]
    fn rejects_urls_outside_the_official_release_layout() {
        let prefix = OFFICIAL_DOWNLOAD_PREFIX;
        let ok = "https://github.com/NidusByte-Tech/tarkon/releases/download/v1.3.0/Tarkon_1.3.0_x64-setup.exe";
        let (base, name) = split_release_asset_url(ok, prefix).expect("official asset url");
        assert_eq!(
            base,
            "https://github.com/NidusByte-Tech/tarkon/releases/download/v1.3.0/"
        );
        assert_eq!(name, "Tarkon_1.3.0_x64-setup.exe");

        for bad in [
            "https://example.com/NidusByte-Tech/tarkon/releases/download/v1/a.exe",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/v1/../../evil.exe",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/v1/a/b.exe",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/v1/a.exe?x=1",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/v1/..",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/v1/",
            "https://github.com/nidusbyte-tech/tarkon/releases/download/a.exe",
        ] {
            assert!(split_release_asset_url(bad, prefix).is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn download_blocks_when_offline() {
        let err = download_and_open_update(
            "https://github.com/NidusByte-Tech/tarkon/releases/download/v1/a.exe",
            true,
        )
        .await
        .expect_err("offline must block update download");
        assert_eq!(err.code, ErrorCode::OfflineBlocked);
    }

    #[tokio::test]
    async fn keeps_installer_only_when_sha256_matches_manifest() {
        let installer = b"genuine installer bytes".to_vec();
        let manifest = format!("{}  Tarkon-setup.bin\n", sha256_hex(&installer));
        let port = spawn_release_server(vec![
            (checksum_manifest_name(), manifest.into_bytes()),
            ("Tarkon-setup.bin", installer.clone()),
        ])
        .await;
        let prefix = format!("http://127.0.0.1:{port}/download/");
        let dir = tempfile::tempdir().unwrap();

        let info = download_verified_update(
            &format!("{prefix}v9.9.9/Tarkon-setup.bin"),
            &prefix,
            dir.path(),
        )
        .await
        .expect("matching digest must be accepted");
        assert_eq!(info.bytes_downloaded, installer.len() as u64);
        assert!(!info.launched);
        assert_eq!(
            std::fs::read(dir.path().join("Tarkon-setup.bin")).unwrap(),
            installer
        );
        assert!(!dir.path().join("Tarkon-setup.bin.part").exists());
    }

    #[tokio::test]
    async fn deletes_installer_when_sha256_differs_from_manifest() {
        let manifest = format!(
            "{}  Tarkon-setup.bin\n",
            sha256_hex(b"genuine installer bytes")
        );
        let port = spawn_release_server(vec![
            (checksum_manifest_name(), manifest.into_bytes()),
            ("Tarkon-setup.bin", b"tampered installer bytes".to_vec()),
        ])
        .await;
        let prefix = format!("http://127.0.0.1:{port}/download/");
        let dir = tempfile::tempdir().unwrap();

        let err = download_verified_update(
            &format!("{prefix}v9.9.9/Tarkon-setup.bin"),
            &prefix,
            dir.path(),
        )
        .await
        .expect_err("mismatching digest must be rejected");
        assert!(err.message.contains("SHA-256"));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn refuses_installer_without_a_checksum_manifest_entry() {
        // No manifest at all.
        let port = spawn_release_server(vec![("Tarkon-setup.bin", b"installer".to_vec())]).await;
        let prefix = format!("http://127.0.0.1:{port}/download/");
        let dir = tempfile::tempdir().unwrap();
        let url = format!("{prefix}v9.9.9/Tarkon-setup.bin");
        download_verified_update(&url, &prefix, dir.path())
            .await
            .expect_err("missing manifest must be rejected");

        // Manifest present but silent about this file.
        let manifest = format!("{}  something-else.bin\n", sha256_hex(b"installer"));
        let port = spawn_release_server(vec![
            (checksum_manifest_name(), manifest.into_bytes()),
            ("Tarkon-setup.bin", b"installer".to_vec()),
        ])
        .await;
        let prefix = format!("http://127.0.0.1:{port}/download/");
        let url = format!("{prefix}v9.9.9/Tarkon-setup.bin");
        download_verified_update(&url, &prefix, dir.path())
            .await
            .expect_err("unlisted installer must be rejected");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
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
                "name": "Tarkon v0.2.0",
                "body": "Improved UI and performance.",
                "html_url": "https://github.com/NidusByte-Tech/tarkon/releases/tag/v0.2.0",
                "published_at": "2026-12-20T10:00:00Z",
                "assets": [
                    {"name": "Tarkon_0.2.0_x64-setup.exe", "browser_download_url": "https://github.com/NidusByte-Tech/tarkon/releases/download/v0.2.0/Tarkon_0.2.0_x64-setup.exe"}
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
