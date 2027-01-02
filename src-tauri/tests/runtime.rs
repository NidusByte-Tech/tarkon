//! The desktop application's model process, with a stand-in for `llama-server`
//! (`tests/support/chatty_llama_server.rs`). Real models are outside its scope.

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use tarkon_lib::domain::runtime::build_auto_config;
use tarkon_lib::domain::{
    AccelerationBackend, AppError, ChatMessage, InferenceOptions, InstalledModelManifest,
    RuntimeProfile, RuntimeState, RuntimeStatusSnapshot,
};
use tarkon_lib::services::runtime::RuntimeSupervisor;

/// A supervisor whose managed runtime folder holds the stand-in, so no installed one is used.
fn supervisor(dir: &Path) -> RuntimeSupervisor {
    let exe = std::env::consts::EXE_SUFFIX;
    let stand_in = Path::new(env!("CARGO_BIN_EXE_tarkon-cli"))
        .parent()
        .unwrap()
        .join("examples")
        .join(format!("chatty-llama-server{exe}"));
    assert!(
        stand_in.is_file(),
        "run `cargo test`, or first `cargo build --examples`"
    );
    let folder = dir.join("runtimes").join("llama_cpp");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::copy(stand_in, folder.join(format!("llama-server{exe}"))).unwrap();
    RuntimeSupervisor::new(dir.join("runtimes"))
}

async fn start(
    runtime: &RuntimeSupervisor,
    dir: &Path,
    file: &str,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let path = dir.join(file);
    std::fs::write(&path, b"GGUF").unwrap();
    let manifest: InstalledModelManifest = serde_json::from_value(serde_json::json!({
        "schemaVersion": 1,
        "id": file,
        "repoId": "test/model",
        "commitSha": "0",
        "groupId": "test",
        "quantization": null,
        "provenance": "local",
        "installDir": dir,
        "files": [{
            "relativePath": file,
            "localPath": path,
            "sizeBytes": 4,
            "sha256": "",
            "sourceHashVerified": false
        }],
        "totalSizeBytes": 4,
        "installedAt": "2027-01-02T00:00:00Z",
        "status": "installed"
    }))
    .unwrap();
    let config = build_auto_config(None, RuntimeProfile::Eco, true);
    runtime
        .start_model(&manifest, config, AccelerationBackend::Cpu)
        .await
}

async fn ask(runtime: &RuntimeSupervisor, port: u16) -> Result<String, AppError> {
    let question = [ChatMessage {
        role: "user".to_string(),
        content: "hello".to_string(),
        images: Vec::new(),
    }];
    let (options, never) = (InferenceOptions::default(), AtomicBool::new(false));
    let mut text = String::new();
    runtime
        .run_streaming_inference(port, &question, &options, &never, |d| text.push_str(&d))
        .await?;
    Ok(text)
}

async fn until(what: &str, mut happened: impl FnMut() -> bool) {
    for _ in 0..200 {
        if happened() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("{what} did not happen within 5 seconds");
}

#[tokio::test(flavor = "multi_thread")]
async fn keeps_answering_while_the_engine_writes_its_log() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let status = start(&runtime, dir.path(), "model.gguf").await.unwrap();
    assert_eq!(status.state, RuntimeState::Running);

    for n in 1..=300 {
        let answer = ask(&runtime, status.port.unwrap());
        let text = tokio::time::timeout(Duration::from_secs(5), answer)
            .await
            .unwrap_or_else(|_| panic!("no answer to request {n}"))
            .unwrap();
        assert_eq!(text, "done");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn explains_a_failed_start_after_a_long_log() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let error = start(&runtime, dir.path(), "broken.gguf")
        .await
        .unwrap_err();
    assert!(
        error.message.contains("failed to allocate the model"),
        "{}",
        error.message
    );
    let status = runtime.status();
    assert_eq!(status.state, RuntimeState::Error);
    assert!(status.oom_detected);
}

#[tokio::test(flavor = "multi_thread")]
async fn notices_that_a_running_model_has_ended() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let status = start(&runtime, dir.path(), "crashing.gguf").await.unwrap();
    assert!(!runtime.take_exit_report());
    let _ = ask(&runtime, status.port.unwrap()).await;

    until("the report", || runtime.take_exit_report()).await;
    assert!(!runtime.take_exit_report(), "it is reported once");
    let status = runtime.status();
    assert_eq!(status.state, RuntimeState::Error);
    assert_eq!((status.active_model_id, status.port), (None, None));
    assert!(status.last_error.unwrap().contains("ended while the model"));

    let status = start(&runtime, dir.path(), "model.gguf").await.unwrap();
    assert_eq!(
        (status.state, status.last_error),
        (RuntimeState::Running, None)
    );
    runtime.stop_model().unwrap();
    assert!(!runtime.take_exit_report(), "a stopped model is no crash");
}

#[tokio::test(flavor = "multi_thread")]
async fn stops_a_model_that_is_still_loading() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let loading = start(&runtime, dir.path(), "endless.gguf");
    let stopping = async {
        until("loading", || runtime.status().port.is_some()).await;
        assert_eq!(runtime.status().state, RuntimeState::Loading);
        runtime.stop_model().unwrap()
    };
    let both = async { tokio::join!(loading, stopping) };
    let (started, stopped) = tokio::time::timeout(Duration::from_secs(10), both)
        .await
        .expect("the start ends when the model is stopped");
    for status in [started.unwrap(), stopped, runtime.status()] {
        assert_eq!(
            (status.state, status.last_error),
            (RuntimeState::Stopped, None)
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_later_start_replaces_one_that_is_still_loading() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let first = start(&runtime, dir.path(), "endless.gguf");
    let second = async {
        until("loading", || runtime.status().port.is_some()).await;
        start(&runtime, dir.path(), "model.gguf").await
    };
    let both = async { tokio::join!(first, second) };
    let (first, second) = tokio::time::timeout(Duration::from_secs(15), both)
        .await
        .expect("both starts end");
    assert!(first.is_ok());
    for status in [second.unwrap(), runtime.status()] {
        assert_eq!(status.state, RuntimeState::Running);
        assert_eq!(status.active_model_id.as_deref(), Some("model.gguf"));
    }
    assert_eq!(
        ask(&runtime, runtime.status().port.unwrap()).await.unwrap(),
        "done"
    );
}
