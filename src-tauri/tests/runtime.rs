//! The desktop application's model processes and its Local API, with a stand-in for `llama-server`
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
    SlotStatus,
};
use tarkon_lib::services::api_server::{ApiServerStartConfig, LocalApiGateway};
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

fn chat(runtime: &RuntimeSupervisor) -> SlotStatus {
    runtime.slot_status(ModelSlot::Chat)
}

/// The header of a model file. Only embedding models name a pooling type.
fn model_file(pooling_type: Option<u32>) -> Vec<u8> {
    let mut bytes = b"GGUF".to_vec();
    bytes.extend(3u32.to_le_bytes());
    bytes.extend(0u64.to_le_bytes());
    bytes.extend(u64::from(pooling_type.is_some()).to_le_bytes());
    if let Some(pooling_type) = pooling_type {
        let key = "bert.pooling_type";
        bytes.extend((key.len() as u64).to_le_bytes());
        bytes.extend(key.as_bytes());
        bytes.extend(4u32.to_le_bytes());
        bytes.extend(pooling_type.to_le_bytes());
    }
    bytes
}

/// Starts the main model on the processor.
async fn start(
    runtime: &RuntimeSupervisor,
    dir: &Path,
    file: &str,
) -> Result<SlotStatus, AppError> {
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
) -> Result<SlotStatus, AppError> {
    let path = dir.join(file);
    let pooling_type = match file {
        "vectors.gguf" => Some(1),
        "ranking.gguf" => Some(4),
        _ => None,
    };
    std::fs::write(&path, model_file(pooling_type)).unwrap();
    let manifest = manifest(dir, file, size);
    let on_processor = backend == AccelerationBackend::Cpu;
    let mut config = build_auto_config(None, RuntimeProfile::Eco, on_processor);
    config.gpu_layers = if on_processor { 0 } else { 99 };
    runtime
        .start_model(slot, &manifest, config, backend, &[])
        .await
}

/// An installed model with one file.
fn manifest(dir: &Path, file: &str, size: u64) -> InstalledModelManifest {
    serde_json::from_value(serde_json::json!({
        "schemaVersion": 1,
        "id": file,
        "repoId": format!("test/{file}"),
        "commitSha": "0",
        "groupId": "test",
        "quantization": null,
        "provenance": "local",
        "installDir": dir,
        "files": [{
            "relativePath": file,
            "localPath": dir.join(file),
            "sizeBytes": size,
            "sha256": "",
            "sourceHashVerified": false
        }],
        "totalSizeBytes": size,
        "installedAt": "2027-01-02T00:00:00Z",
        "status": "installed"
    }))
    .unwrap()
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
    let state = || runtime.slot_states()[ModelSlot::Chat as usize].clone();
    let model = Some("crashing.gguf".to_string());
    assert_eq!(state(), (RuntimeState::Running, model));
    let _ = ask(&runtime, status.port.unwrap()).await;

    until("the end", || state() == (RuntimeState::Error, None)).await;
    let status = runtime.status();
    assert_eq!(status.state, RuntimeState::Error);
    assert_eq!((status.active_model_id, status.port), (None, None));
    assert!(status.last_error.unwrap().contains("ended while the model"));

    let status = start(&runtime, dir.path(), "model.gguf").await.unwrap();
    assert_eq!(
        (status.state, status.last_error),
        (RuntimeState::Running, None)
    );
    let stopped = runtime.stop_model(ModelSlot::Chat);
    assert_eq!(state(), (RuntimeState::Stopped, None));
    assert_eq!(stopped.last_error, None, "a stopped model is no crash");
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
    for status in [started.unwrap(), stopped, chat(&runtime)] {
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
    for status in [second.unwrap(), chat(&runtime)] {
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
    let embedding = embedding.unwrap();
    assert_eq!(embedding.state, RuntimeState::Running);

    // The interface sees all of them, and the main model in the fields it has always used.
    let status = runtime.status();
    assert_eq!(status.active_model_id, chat.active_model_id);
    assert_eq!(status.slots, [chat.clone(), second.clone(), embedding]);
    for (slot, port) in [
        (ModelSlot::Chat, chat.port),
        (ModelSlot::Second, second.port),
    ] {
        assert_eq!(runtime.chat_model(slot).unwrap().port, port);
    }
    let vectors = runtime.chat_model(ModelSlot::Embedding).unwrap_err();
    assert!(vectors.message.contains("vectors"), "{}", vectors.message);

    // One of them ends by itself. The others do not notice.
    let _ = ask(&runtime, second.port.unwrap()).await;
    let state = |slot| runtime.slot_states()[slot as usize].0;
    until("the end", || {
        state(ModelSlot::Second) == RuntimeState::Error
    })
    .await;
    assert_eq!(runtime.slot_status(ModelSlot::Chat), chat);
    assert!(runtime.chat_model(ModelSlot::Second).is_err());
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

    // The caller explains the refusal. The slot itself has no fault.
    let second = runtime.slot_status(ModelSlot::Second);
    assert_eq!(
        (second.state, second.last_error),
        (RuntimeState::Stopped, None)
    );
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
    assert_eq!(chat(&runtime), before);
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
async fn only_embedding_models_start_in_the_embedding_slot() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = supervisor(dir.path());
    for file in ["model.gguf", "ranking.gguf"] {
        let refused = start_in(&runtime, dir.path(), ModelSlot::Embedding, file, 4, CPU).await;
        let error = refused.unwrap_err();
        assert!(error.message.contains("cannot turn"), "{}", error.message);
    }
    let slot = runtime.slot_status(ModelSlot::Embedding);
    assert_eq!(slot.state, RuntimeState::Error);
    assert_eq!(runtime.status().state, RuntimeState::Ready);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_memory_shown_is_the_memory_a_start_is_checked_against() {
    let dir = tempfile::tempdir().unwrap();
    let free = Arc::new(AtomicU64::new(5 * GIB));
    let runtime = supervisor_with_gpu(dir.path(), &free);
    let usable = |place| {
        let pools = runtime.memory(&[]);
        pools
            .iter()
            .find(|p| p.place == place)
            .unwrap()
            .usable_bytes
    };
    let before = usable(MemoryPlace::Gpu);
    let loading = start_in(
        &runtime,
        dir.path(),
        ModelSlot::Chat,
        "endless.gguf",
        GIB,
        GPU,
    );
    let looking = async {
        until("loading", || chat(&runtime).port.is_some()).await;
        let need = chat(&runtime).need.unwrap();
        assert_eq!(usable(MemoryPlace::Gpu), before - need.gpu_bytes);

        let refused = start_in(
            &runtime,
            dir.path(),
            ModelSlot::Second,
            "model.gguf",
            5 * GIB,
            GPU,
        )
        .await
        .unwrap_err();
        let details: InsufficientMemoryDetails =
            serde_json::from_str(&refused.details.unwrap()).unwrap();
        assert_eq!(
            details.shortage.usable_bytes,
            Some(usable(MemoryPlace::Gpu))
        );
        runtime.stop_model(ModelSlot::Chat);
    };
    let (started, ()) = tokio::join!(loading, looking);
    assert_eq!(started.unwrap().need, None);
    assert_eq!(usable(MemoryPlace::Gpu), before);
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
    for status in [started.unwrap(), stopped, chat(&runtime)] {
        assert_eq!((status.state, status.port), (RuntimeState::Stopped, None));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_local_api_asks_the_model_that_a_request_names() {
    let dir = tempfile::tempdir().unwrap();
    let runtime = Arc::new(supervisor(dir.path()));
    for (slot, file) in [
        (ModelSlot::Chat, "model.gguf"),
        (ModelSlot::Second, "other.gguf"),
        (ModelSlot::Embedding, "vectors.gguf"),
    ] {
        start_in(&runtime, dir.path(), slot, file, 4, CPU)
            .await
            .unwrap();
    }
    let folder = dir.path().to_path_buf();
    let installed = move || {
        ["model.gguf", "other.gguf", "vectors.gguf", "idle.gguf"]
            .map(|file| manifest(&folder, file, 4))
            .to_vec()
    };
    let config = ApiServerStartConfig {
        port: Some(0),
        ..ApiServerStartConfig::default()
    };
    let gateway = LocalApiGateway::new();
    let api = gateway
        .start(config, Arc::clone(&runtime), Arc::new(installed))
        .await
        .unwrap();

    let http = reqwest::Client::new();
    let base = format!("http://127.0.0.1:{}/v1", api.port);
    let post = |endpoint: &str, body: serde_json::Value| {
        let request = http.post(format!("{base}/{endpoint}"));
        let request = request.bearer_auth(&api.api_key).json(&body);
        async {
            let answer = request.send().await.unwrap();
            (answer.status().as_u16(), answer.text().await.unwrap())
        }
    };
    let chat = |model: &str| {
        post(
            "chat/completions",
            serde_json::json!({ "model": model, "stream": true }),
        )
    };
    let listed = || async {
        let request = http.get(format!("{base}/models")).bearer_auth(&api.api_key);
        let list: serde_json::Value = request.send().await.unwrap().json().await.unwrap();
        let models = list["data"].as_array().unwrap().iter();
        models
            .map(|model| model["id"].as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };

    assert_eq!(listed().await, ["model.gguf", "other.gguf", "vectors.gguf"]);
    for (name, expected) in [
        ("model.gguf", "model.gguf"),
        ("other.gguf", "other.gguf"),
        ("test/other.gguf", "other.gguf"),
        ("local-model", "model.gguf"),
    ] {
        let (status, text) = chat(name).await;
        assert_eq!(status, 200, "{text}");
        assert!(
            text.contains(&format!("\"model\":\"{expected}\"")),
            "{text}"
        );
        assert!(text.ends_with("data: [DONE]\n\n"), "{text}");
    }
    let (status, text) = post("completions", serde_json::json!({ "prompt": "hi" })).await;
    assert!(status == 200 && text.contains("model.gguf"), "{text}");
    let question = serde_json::json!({ "model": "text-embedding-3-small", "input": "hi" });
    let (status, text) = post("embeddings", question.clone()).await;
    assert!(status == 200 && text.contains("vectors.gguf"), "{text}");

    let (status, text) = chat("idle.gguf").await;
    assert!(
        status == 404 && text.contains("model_not_running"),
        "{text}"
    );
    assert!(text.contains("model.gguf, other.gguf"), "{text}");
    assert_eq!(chat("vectors.gguf").await.0, 400);

    runtime.stop_model(ModelSlot::Second);
    runtime.stop_model(ModelSlot::Embedding);
    assert_eq!(chat("other.gguf").await.0, 404);
    assert_eq!(post("embeddings", question).await.0, 503);
    assert_eq!(listed().await, ["model.gguf"]);
    gateway.stop().unwrap();
}
