//! The desktop application's model process, with a stand-in for `llama-server`
//! (`tests/support/chatty_llama_server.rs`). Real models are outside its scope.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tarkon_lib::domain::compatibility::{GpuMemory, MemoryPlace, MemoryReading};
use tarkon_lib::domain::runtime::build_auto_config;
use tarkon_lib::domain::{
    AccelerationBackend, AppError, ChatMessage, ErrorCode, InferenceOptions,
    InstalledModelManifest, InsufficientMemoryDetails, ModelSlot, RuntimeProfile, RuntimeState,
    RuntimeStatusSnapshot,
};
use tarkon_lib::services::runtime::RuntimeSupervisor;

const GIB: u64 = 1024 * 1024 * 1024;

fn supervisor(dir: &Path) -> RuntimeSupervisor {
    RuntimeSupervisor::new(runtimes_dir(dir))
}

/// A supervisor on a computer with an 8 GiB graphics card, of which this much is free.
fn supervisor_with_gpu(dir: &Path, free: &Arc<AtomicU64>) -> RuntimeSupervisor {
    let free = Arc::clone(free);
    RuntimeSupervisor::with_memory_reader(runtimes_dir(dir), move |_| MemoryReading {
        ram_total_bytes: Some(32 * GIB),
        ram_free_bytes: Some(20 * GIB),
        gpus: vec![GpuMemory {
            total_bytes: Some(8 * GIB),
            free_bytes: Some(free.load(Ordering::SeqCst)),
        }],
        ..MemoryReading::default()
    })
}

/// A managed runtime folder with the stand-in, so no installed engine is used.
fn runtimes_dir(dir: &Path) -> PathBuf {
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
    dir.join("runtimes")
}

/// Starts the main model on the processor.
async fn start(
    runtime: &RuntimeSupervisor,
    dir: &Path,
    file: &str,
) -> Result<RuntimeStatusSnapshot, AppError> {
    let (slot, backend) = (ModelSlot::Chat, AccelerationBackend::Cpu);
    start_in(runtime, dir, slot, file, 4, backend).await
}

async fn start_in(
    runtime: &RuntimeSupervisor,
    dir: &Path,
    slot: ModelSlot,
    file: &str,
    size: u64,
    backend: AccelerationBackend,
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
            "sizeBytes": size,
            "sha256": "",
            "sourceHashVerified": false
        }],
        "totalSizeBytes": size,
        "installedAt": "2027-01-02T00:00:00Z",
        "status": "installed"
    }))
    .unwrap();
    let on_processor = backend == AccelerationBackend::Cpu;
    let mut config = build_auto_config(None, RuntimeProfile::Eco, on_processor);
    config.gpu_layers = if on_processor { 0 } else { 99 };
    runtime
        .start_model(slot, &manifest, config, backend, &[])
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
    runtime.stop_model(ModelSlot::Chat);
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
        runtime.stop_model(ModelSlot::Chat)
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

const GPU: AccelerationBackend = AccelerationBackend::Cuda;
const CPU: AccelerationBackend = AccelerationBackend::Cpu;

#[tokio::test(flavor = "multi_thread")]
async fn three_models_run_side_by_side() {
    let dir = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(7 * GIB));
    let runtime = supervisor_with_gpu(dir.path(), &free);
    let start = |slot, file| start_in(&runtime, dir.path(), slot, file, GIB, GPU);
    let (chat, second, embedding) = tokio::join!(
        start(ModelSlot::Chat, "model.gguf"),
        start(ModelSlot::Second, "crashing.gguf"),
        start(ModelSlot::Embedding, "vectors.gguf"),
    );
    let (chat, second) = (chat.unwrap(), second.unwrap());
    assert_eq!(embedding.unwrap().state, RuntimeState::Running);

    // One of them ends by itself. The others do not notice.
    let _ = ask(&runtime, second.port.unwrap()).await;
    until("the report", || runtime.take_exit_report()).await;
    let state = |slot| runtime.slot_status(slot).state;
    assert_eq!(state(ModelSlot::Second), RuntimeState::Error);
    assert_eq!(runtime.status(), chat);
    assert_eq!(ask(&runtime, chat.port.unwrap()).await.unwrap(), "done");

    runtime.stop_model(ModelSlot::Chat);
    assert_eq!(state(ModelSlot::Chat), RuntimeState::Stopped);
    assert_eq!(state(ModelSlot::Embedding), RuntimeState::Running);
}

#[tokio::test(flavor = "multi_thread")]
async fn two_starts_at_once_do_not_count_on_the_same_memory() {
    let dir = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(7 * GIB));
    let runtime = supervisor_with_gpu(dir.path(), &free);
    let first = start_in(
        &runtime,
        dir.path(),
        ModelSlot::Chat,
        "endless.gguf",
        4 * GIB,
        GPU,
    );
    let second = async {
        let refused = start_in(
            &runtime,
            dir.path(),
            ModelSlot::Second,
            "model.gguf",
            4 * GIB,
            GPU,
        )
        .await
        .unwrap_err();
        assert_eq!(runtime.status().state, RuntimeState::Loading);
        runtime.stop_model(ModelSlot::Chat);
        refused
    };
    let (first, refused) = tokio::join!(first, second);
    assert_eq!(first.unwrap().state, RuntimeState::Stopped);

    assert_eq!(refused.code, ErrorCode::InsufficientMemory);
    assert!(refused.message.contains("processor"), "{}", refused.message);
    let details: InsufficientMemoryDetails =
        serde_json::from_str(&refused.details.unwrap()).unwrap();
    assert_eq!(details.shortage.place, MemoryPlace::Gpu);
    assert!(details.shortage.fits_on_processor);
    assert_eq!(details.loaded_models.len(), 1);
    assert_eq!(details.loaded_models[0].slot, ModelSlot::Chat);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_start_leaves_the_running_model_alone() {
    let dir = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(7 * GIB));
    let runtime = supervisor_with_gpu(dir.path(), &free);
    let start =
        |slot, file, size, backend| start_in(&runtime, dir.path(), slot, file, size, backend);
    start(ModelSlot::Embedding, "vectors.gguf", GIB, GPU)
        .await
        .unwrap();
    let before = start(ModelSlot::Chat, "model.gguf", 3 * GIB, GPU)
        .await
        .unwrap();
    free.store(GIB, Ordering::SeqCst);

    let refused = start(ModelSlot::Chat, "large.gguf", 7 * GIB, GPU).await;
    assert_eq!(refused.unwrap_err().code, ErrorCode::InsufficientMemory);
    let twice = start(ModelSlot::Second, "model.gguf", 3 * GIB, CPU).await;
    assert!(twice.unwrap_err().message.contains("another slot"));
    assert_eq!(runtime.status(), before);
    assert_eq!(ask(&runtime, before.port.unwrap()).await.unwrap(), "done");

    // The same size fits, because the running model makes room for it.
    let replaced = start(ModelSlot::Chat, "other.gguf", 3 * GIB, GPU)
        .await
        .unwrap();
    assert_eq!(replaced.active_model_id.as_deref(), Some("other.gguf"));
    // The large one runs on the processor when that is asked for.
    let large = start(ModelSlot::Chat, "large.gguf", 7 * GIB, CPU)
        .await
        .unwrap();
    assert_eq!((large.state, large.backend), (RuntimeState::Running, CPU));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stop_during_the_memory_check_prevents_the_start() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = RuntimeSupervisor::with_memory_reader(runtimes_dir(dir.path()), |_| {
        std::thread::sleep(Duration::from_millis(500));
        MemoryReading::default()
    });
    let starting = start(&runtime, dir.path(), "model.gguf");
    let stopping = async {
        until("the start", || {
            runtime.status().state == RuntimeState::Starting
        })
        .await;
        runtime.stop_model(ModelSlot::Chat)
    };
    let (started, stopped) = tokio::join!(starting, stopping);
    for status in [started.unwrap(), stopped, runtime.status()] {
        assert_eq!((status.state, status.port), (RuntimeState::Stopped, None));
    }
}
