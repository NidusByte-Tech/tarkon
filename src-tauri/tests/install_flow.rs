//! Cross-service integration test for the core user journey from `docs/PROJECT_SPEC.md` §15.1:
//! discover -> inspect -> download -> verify -> install -> go offline -> manage -> delete.
//!
//! It drives the public service API of the Rust core against a loopback mock of the Hugging
//! Face Hub. It does not launch the Tauri window or a real `llama-server`, so UI wiring and
//! actual inference are outside its scope (see `docs/testing.md`).

use std::sync::{Arc, Mutex};

use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use tarkon_lib::domain::{
    ArtifactFormat, CatalogSearchRequest, DownloadState, ErrorCode, ModelProvenance,
};
use tarkon_lib::services::catalog::CatalogService;
use tarkon_lib::services::downloads::{DownloadManager, StartDownloadParams};
use tarkon_lib::services::models::{delete_installed_model, list_installed_models};
use tarkon_lib::storage::AppStoragePaths;

const REPO: &str = "org/tiny-GGUF";
const COMMIT: &str = "0123456789abcdef0123456789abcdef01234567";
const GOOD_FILE: &str = "tiny.Q4_K_M.gguf";
const TAMPERED_FILE: &str = "tiny.Q8_0.gguf";

fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn http(status: &str, body: &[u8]) -> Vec<u8> {
    let mut out = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    )
    .into_bytes();
    out.extend_from_slice(body);
    out
}

/// Loopback stand-in for the Hub API and file CDN. Returns its base URL and a log of the
/// request paths it served.
async fn spawn_mock_hub(good: Vec<u8>, tampered: Vec<u8>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let paths = Arc::new(Mutex::new(Vec::new()));
    let paths_in_server = Arc::clone(&paths);

    // The Hub advertises the genuine hash for both files; the second file's bytes do not match.
    let advertised_tampered_sha = sha256_hex(b"what the publisher actually uploaded");
    let search = format!(
        r#"[{{"id":"{REPO}","tags":["gguf","license:apache-2.0"],"pipeline_tag":"text-generation","downloads":42}}]"#
    );
    let info = format!(
        r#"{{"id":"{REPO}","sha":"{COMMIT}","tags":["gguf","license:apache-2.0"],"siblings":[]}}"#
    );
    let tree = format!(
        r#"[
            {{"type":"file","path":"README.md","size":20}},
            {{"type":"file","path":"{GOOD_FILE}","size":135,"lfs":{{"oid":"{}","size":{}}}}},
            {{"type":"file","path":"{TAMPERED_FILE}","size":135,"lfs":{{"oid":"{advertised_tampered_sha}","size":{}}}}}
        ]"#,
        sha256_hex(&good),
        good.len(),
        tampered.len()
    );

    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let mut buf = vec![0u8; 8192];
            let n = socket.read(&mut buf).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buf[..n]).to_string();
            let path = request.split_whitespace().nth(1).unwrap_or("").to_string();

            let response = if path.starts_with("/api/models?") {
                http("200 OK", search.as_bytes())
            } else if path == format!("/api/models/{REPO}") {
                http("200 OK", info.as_bytes())
            } else if path == format!("/api/models/{REPO}/tree/{COMMIT}") {
                http("200 OK", tree.as_bytes())
            } else if path == format!("/{REPO}/raw/{COMMIT}/README.md") {
                http("200 OK", b"# Tiny\nA tiny test model.")
            } else if path == format!("/{REPO}/resolve/{COMMIT}/{GOOD_FILE}") {
                http("200 OK", &good)
            } else if path == format!("/{REPO}/resolve/{COMMIT}/{TAMPERED_FILE}") {
                http("200 OK", &tampered)
            } else {
                http("404 Not Found", b"{}")
            };
            paths_in_server.lock().unwrap().push(path);
            let _ = socket.write_all(&response).await;
            let _ = socket.shutdown().await;
        }
    });

    (format!("http://127.0.0.1:{port}"), paths)
}

#[tokio::test]
async fn discover_install_go_offline_and_delete() {
    // A file with a valid GGUF magic header; it is a download fixture, not a runnable model.
    let good: Vec<u8> = [b"GGUF".as_slice(), &[3u8; 8188]].concat();
    let tampered: Vec<u8> = [b"GGUF".as_slice(), &[9u8; 4092]].concat();
    let (hub, served) = spawn_mock_hub(good.clone(), tampered).await;

    let app_data = tempfile::tempdir().unwrap();
    let storage = AppStoragePaths::from_root(app_data.path().to_path_buf());
    storage.ensure_dirs(None).unwrap();
    let catalog = CatalogService::new(&hub).unwrap();
    let downloads = DownloadManager::new(&hub, storage.clone()).unwrap();

    // 1. Discover: nothing is installed yet and the catalog comes from the Hub, not a fixed list.
    assert!(list_installed_models(&storage.models_dir)
        .unwrap()
        .is_empty());
    let query = CatalogSearchRequest {
        query: Some("tiny".to_string()),
        ..Default::default()
    };
    let page = catalog.search(&query, false, None).await.unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].repo_id, REPO);
    assert_eq!(page.items[0].license.as_deref(), Some("apache-2.0"));
    assert!(!page.from_cache);

    // 2. Inspect: details are pinned to a commit and list concrete artifact files.
    let details = catalog
        .details(REPO, None, false, false, None)
        .await
        .unwrap();
    assert_eq!(details.commit_sha.as_deref(), Some(COMMIT));
    let pick = |name: &str| {
        details
            .files
            .iter()
            .find(|f| f.path == name)
            .cloned()
            .unwrap_or_else(|| panic!("{name} missing from details"))
    };
    let good_file = pick(GOOD_FILE);
    assert_eq!(good_file.format, ArtifactFormat::Gguf);
    assert_eq!(good_file.size_bytes, Some(good.len() as u64));
    assert!(good_file.installable_in_mvp);
    assert!(!pick("README.md").installable_in_mvp);

    // 3. Install: only the chosen quantization is downloaded, verified, and registered.
    let job = downloads
        .enqueue_download(
            StartDownloadParams {
                repo_id: REPO.to_string(),
                commit_sha: COMMIT.to_string(),
                group_id: GOOD_FILE.to_string(),
                files: vec![good_file],
            },
            false,
        )
        .unwrap();
    assert_eq!(job.state, DownloadState::Queued);

    let states = Arc::new(Mutex::new(Vec::new()));
    let states_in_cb = Arc::clone(&states);
    let manifest = downloads
        .run_job(&job.id, &storage.models_dir, None, move |event| {
            states_in_cb.lock().unwrap().push(event.job.state);
        })
        .await
        .expect("verified download installs");

    assert_eq!(manifest.repo_id, REPO);
    assert_eq!(manifest.commit_sha, COMMIT);
    assert_eq!(manifest.provenance, ModelProvenance::Huggingface);
    assert_eq!(manifest.total_size_bytes, good.len() as u64);
    assert_eq!(manifest.files.len(), 1);
    assert_eq!(manifest.files[0].sha256, sha256_hex(&good));
    assert!(manifest.files[0].source_hash_verified);
    assert_eq!(std::fs::read(&manifest.files[0].local_path).unwrap(), good);

    let seen_states = states.lock().unwrap().clone();
    assert_eq!(seen_states.last(), Some(&DownloadState::Completed));
    for window in seen_states.windows(2) {
        assert!(
            window[0].can_transition_to(window[1]),
            "illegal transition {:?} -> {:?}",
            window[0],
            window[1]
        );
    }
    let leftover_parts = std::fs::read_dir(&storage.downloads_dir)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".part"))
        .count();
    assert_eq!(leftover_parts, 0);
    assert!(!served
        .lock()
        .unwrap()
        .iter()
        .any(|p| p.ends_with(TAMPERED_FILE)));

    // 4. A file whose bytes do not match the advertised SHA-256 is never installed.
    let tampered_job = downloads
        .enqueue_download(
            StartDownloadParams {
                repo_id: REPO.to_string(),
                commit_sha: COMMIT.to_string(),
                group_id: TAMPERED_FILE.to_string(),
                files: vec![pick(TAMPERED_FILE)],
            },
            false,
        )
        .unwrap();
    downloads
        .run_job(&tampered_job.id, &storage.models_dir, None, |_| {})
        .await
        .expect_err("hash mismatch must fail the install");
    let installed = list_installed_models(&storage.models_dir).unwrap();
    assert_eq!(installed.len(), 1);
    assert_eq!(installed[0].id, manifest.id);

    // 5. Offline Mode: no new network work, cached catalog still readable, model still usable.
    let requests_before_offline = served.lock().unwrap().len();
    let cached = catalog.search(&query, true, None).await.unwrap();
    assert!(cached.from_cache);
    assert_eq!(cached.items[0].repo_id, REPO);
    let uncached = CatalogSearchRequest {
        query: Some("something never searched".to_string()),
        ..Default::default()
    };
    let err = catalog.search(&uncached, true, None).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::OfflineBlocked);
    let err = downloads
        .enqueue_download(
            StartDownloadParams {
                repo_id: REPO.to_string(),
                commit_sha: COMMIT.to_string(),
                group_id: GOOD_FILE.to_string(),
                files: vec![pick(GOOD_FILE)],
            },
            true,
        )
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::OfflineBlocked);
    assert_eq!(
        list_installed_models(&storage.models_dir).unwrap(),
        vec![manifest.clone()]
    );
    assert_eq!(served.lock().unwrap().len(), requests_before_offline);

    // 6. Manage: deletion needs explicit confirmation and removes the managed files.
    delete_installed_model(&storage.models_dir, &manifest.id, false)
        .expect_err("unconfirmed delete must be refused");
    assert!(delete_installed_model(&storage.models_dir, &manifest.id, true).unwrap());
    assert!(list_installed_models(&storage.models_dir)
        .unwrap()
        .is_empty());
    assert!(!std::path::Path::new(&manifest.files[0].local_path).exists());
}
