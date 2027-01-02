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

#[tokio::test(flavor = "multi_thread")]
async fn keeps_answering_while_the_engine_writes_its_log() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    let status = start(&runtime, dir.path(), "model.gguf").await.unwrap();
    assert_eq!(status.state, RuntimeState::Running);

    let question = [ChatMessage {
        role: "user".to_string(),
        content: "hello".to_string(),
        images: Vec::new(),
    }];
    for n in 1..=300 {
        let mut text = String::new();
        let options = InferenceOptions::default();
        let never = AtomicBool::new(false);
        let answer = runtime.run_streaming_inference(
            status.port.unwrap(),
            &question,
            &options,
            &never,
            |d| text.push_str(&d),
        );
        tokio::time::timeout(Duration::from_secs(5), answer)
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
