//! `tarkon-cli serve` from the outside, with a stand-in for `llama-server`
//! (`tests/support/fake_llama_server.rs`). Real models are outside its scope.
//! `cargo test --test serve` alone does not rebuild the stand-in; run `cargo build --examples` first.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use reqwest::{Client, RequestBuilder, StatusCode};
use serde_json::Value;
use tarkon_lib::services::engine_server::{serve, ServeOptions};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

const KEY: &str = "0123456789abcdef0123456789abcdef";

fn fake_runtime() -> PathBuf {
    let path = Path::new(env!("CARGO_BIN_EXE_tarkon-cli"))
        .parent()
        .unwrap()
        .join("examples")
        .join(format!("fake-llama-server{}", std::env::consts::EXE_SUFFIX));
    assert!(
        path.is_file(),
        "run `cargo test`, or first `cargo build --examples`"
    );
    path
}

fn options(dir: &Path) -> ServeOptions {
    std::fs::write(dir.join("key"), format!("{KEY}\n")).unwrap();
    std::fs::write(dir.join("tiny.gguf"), b"GGUF....").unwrap();
    ServeOptions::new(
        0,
        dir.join("tiny.gguf"),
        fake_runtime(),
        dir.join("key"),
        dir.join("state"),
    )
}

struct Running {
    dir: tempfile::TempDir,
    http: Client,
    base: String,
    stop: Option<oneshot::Sender<()>>,
    task: JoinHandle<Result<(), String>>,
}

impl Running {
    async fn start(change: impl FnOnce(&mut ServeOptions)) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let mut options = options(dir.path());
        change(&mut options);
        let (stop, stopped) = oneshot::channel::<()>();
        let (port_tx, port_rx) = oneshot::channel();
        let task = tokio::spawn(async move {
            let stop = async {
                let _ = stopped.await;
            };
            serve(options, stop, |port| port_tx.send(port).unwrap()).await
        });
        let port = port_rx.await.expect("the service listens");
        Self {
            dir,
            http: Client::new(),
            base: format!("http://127.0.0.1:{port}"),
            stop: Some(stop),
            task,
        }
    }

    async fn ready(change: impl FnOnce(&mut ServeOptions)) -> Self {
        let running = Self::start(change).await;
        let limit = Instant::now() + Duration::from_secs(20);
        while running.health().await.0 != StatusCode::OK {
            assert!(Instant::now() < limit, "never ready");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        running
    }

    async fn health(&self) -> (StatusCode, Value) {
        let url = format!("{}/health", self.base);
        let response = self.http.get(url).send().await.unwrap();
        (response.status(), response.json().await.unwrap())
    }

    fn chat(&self, prompt: &str) -> RequestBuilder {
        self.http
            .post(format!("{}/v1/chat/completions", self.base))
            .bearer_auth(KEY)
            .body(format!("{{\"prompt\":\"{prompt}\"}}"))
    }

    fn state(&self, name: &str) -> PathBuf {
        self.dir.path().join("state").join(name)
    }

    fn begin_stop(&mut self) {
        let _ = self.stop.take().unwrap().send(());
    }

    async fn result(self) -> Result<(), String> {
        tokio::time::timeout(Duration::from_secs(20), self.task)
            .await
            .expect("the service ends")
            .unwrap()
    }

    async fn assert_cancelled(&self) {
        let limit = Instant::now() + Duration::from_secs(5);
        while !self.state("cancelled.txt").is_file() {
            assert!(Instant::now() < limit, "the model kept answering");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

#[tokio::test]
async fn starts_answers_and_stops_cleanly() {
    let mut running = Running::start(|o| {
        o.context = 4096;
        o.parallel = 2;
    })
    .await;

    // Reachable at once, but honest about the model.
    let (status, body) = running.health().await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        body,
        serde_json::json!({ "status": "starting", "version": env!("CARGO_PKG_VERSION") })
    );
    let early = running.chat("hi").send().await.unwrap();
    assert_eq!(early.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(early.headers().contains_key("retry-after"));

    while running.health().await.0 != StatusCode::OK {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(running.health().await.1["status"], "ready");

    let answer = running.chat("hi").send().await.unwrap();
    assert_eq!(answer.status(), StatusCode::OK);
    assert_eq!(answer.text().await.unwrap(), r#"{"answer":"done"}"#);
    let events = running.chat("stream").send().await.unwrap();
    assert_eq!(events.headers()["content-type"], "text/event-stream");
    assert!(events.text().await.unwrap().ends_with("data: 19\n\n"));

    let models = running
        .http
        .get(format!("{}/v1/models", running.base))
        .bearer_auth(KEY)
        .send()
        .await
        .unwrap();
    let models: Value = models.json().await.unwrap();
    assert_eq!(models["data"][0]["id"], "tiny");

    let args = std::fs::read_to_string(running.state("args.txt")).unwrap();
    for expected in [
        "--host\n127.0.0.1",
        "-c\n8192",
        "-np\n2",
        "--cache-ram\n1024",
        "--offline",
        "--no-slots",
    ] {
        assert!(args.contains(expected), "{expected} in {args}");
    }
    assert!(!args.contains(KEY));
    let inner_key = running.state("llama-server.key");
    assert_ne!(std::fs::read_to_string(&inner_key).unwrap(), KEY);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&inner_key).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    let port = args.lines().skip_while(|l| *l != "--port").nth(1).unwrap();
    let runtime = format!("127.0.0.1:{port}");
    assert!(std::net::TcpStream::connect(&runtime).is_ok());
    running.begin_stop();
    let dir = tempfile::tempdir().unwrap();
    let kept = std::mem::replace(&mut running.dir, dir);
    running.result().await.unwrap();
    assert!(!kept.path().join("state/llama-server.key").exists());
    assert!(std::net::TcpStream::connect(&runtime).is_err());
}

#[tokio::test]
async fn refuses_what_it_should() {
    let running = Running::ready(|o| {
        o.max_body_bytes = 1000;
        o.max_open_requests = 1;
    })
    .await;
    let url = |path: &str| format!("{}{path}", running.base);
    let http = &running.http;

    for request in [
        http.post(url("/v1/chat/completions")),
        http.post(url("/v1/chat/completions"))
            .bearer_auth("0123456789abcdef0123456789abcdeX"),
        http.post(url("/v1/chat/completions"))
            .header("Authorization", KEY),
        // Without a key, an unknown path looks like any other.
        http.get(url("/slots")),
    ] {
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            response.json::<Value>().await.unwrap()["error"]["code"],
            "invalid_api_key"
        );
    }
    let status = |request: RequestBuilder| async { request.send().await.unwrap().status() };
    assert_eq!(
        status(http.get(url("/slots")).bearer_auth(KEY)).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        status(http.get(url("/v1/chat/completions")).bearer_auth(KEY)).await,
        StatusCode::METHOD_NOT_ALLOWED
    );
    assert_eq!(
        status(http.post(url("/health"))).await,
        StatusCode::METHOD_NOT_ALLOWED
    );
    assert_eq!(
        status(running.chat(&"x".repeat(1000))).await,
        StatusCode::PAYLOAD_TOO_LARGE
    );
    // The same without an announced length.
    let pieces =
        futures_util::stream::iter((0..20).map(|_| Ok::<_, std::io::Error>("x".repeat(100))));
    assert_eq!(
        status(running.chat("").body(reqwest::Body::wrap_stream(pieces))).await,
        StatusCode::PAYLOAD_TOO_LARGE
    );

    // The second of two requests at once, then the slot is free again.
    let (first, second) = tokio::join!(running.chat("slow").send(), async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        running.chat("hi").send().await
    });
    assert_eq!(first.unwrap().status(), StatusCode::OK);
    assert_eq!(second.unwrap().status(), StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(status(running.chat("hi")).await, StatusCode::OK);
}

#[tokio::test]
async fn limits_requests_per_minute() {
    let running = Running::ready(|o| o.requests_per_minute = 2).await;
    let mut seen = Vec::new();
    for _ in 0..3 {
        seen.push(running.chat("hi").send().await.unwrap().status().as_u16());
    }
    assert_eq!(seen, [200, 200, 429]);
    assert_eq!(running.health().await.0, StatusCode::OK);
}

#[tokio::test]
async fn stops_the_model_when_the_client_leaves() {
    for prompt in ["slow", "stream"] {
        let running = Running::ready(|_| {}).await;
        let request = running.chat(prompt).send();
        if prompt == "stream" {
            let mut response = request.await.unwrap();
            response.chunk().await.unwrap();
        } else {
            let left = tokio::time::timeout(Duration::from_millis(300), request).await;
            assert!(left.is_err());
        }
        running.assert_cancelled().await;
    }
}

#[tokio::test]
async fn drops_a_client_that_stops_reading() {
    let running = Running::ready(|o| {
        o.max_open_requests = 1;
        o.answer_timeout = Duration::from_millis(500);
        o.client_timeout = Duration::from_millis(300);
    })
    .await;
    let unread = running.chat("flood").send().await.unwrap();
    assert_eq!(unread.status(), StatusCode::OK);
    running.assert_cancelled().await;
    let next = running.chat("hi").send().await.unwrap();
    assert_eq!(next.status(), StatusCode::OK);
    drop(unread);
}

#[tokio::test]
async fn ends_answers_that_take_too_long() {
    let running = Running::ready(|o| o.answer_timeout = Duration::from_millis(500)).await;
    let slow = running.chat("slow").send().await.unwrap();
    assert_eq!(slow.status(), StatusCode::GATEWAY_TIMEOUT);
    // Cut off, so the client can tell it from a whole answer.
    let events = running.chat("stream").send().await.unwrap();
    assert!(events.text().await.is_err());
}

#[tokio::test]
async fn finishes_running_answers_before_it_stops() {
    let mut running = Running::ready(|_| {}).await;
    let mut events = running.chat("stream").send().await.unwrap();
    events.chunk().await.unwrap();
    running.begin_stop();
    tokio::time::sleep(Duration::from_millis(200)).await;
    let late = running.http.get(format!("{}/health", running.base));
    assert!(late.send().await.is_err(), "no new connections");
    let text = events.text().await.unwrap();
    assert!(text.ends_with("data: 19\n\n"), "{text}");
    running.result().await.unwrap();
}

#[tokio::test]
async fn cancels_answers_that_outlast_the_stop_time() {
    let mut running = Running::ready(|o| o.drain_timeout = Duration::from_millis(200)).await;
    let mut events = running.chat("stream").send().await.unwrap();
    events.chunk().await.unwrap();
    let asked = Instant::now();
    running.begin_stop();
    running.result().await.unwrap();
    assert!(asked.elapsed() < Duration::from_millis(1500));
    assert!(events.text().await.is_err());
}

#[tokio::test]
async fn ends_with_an_error_when_the_runtime_ends() {
    let running = Running::start(|o| o.model_name = "broken".to_string()).await;
    let error = running.result().await.unwrap_err();
    assert!(error.contains("fake: out of memory"), "{error}");

    let running = Running::ready(|_| {}).await;
    let _ = running.chat("crash").send().await;
    let error = running.result().await.unwrap_err();
    assert!(error.contains("llama-server ended"), "{error}");
    assert!(!error.contains("private prompt"), "{error}");
}

#[tokio::test]
async fn refuses_to_start_with_bad_files() {
    let dir = tempfile::tempdir().unwrap();
    let good = options(dir.path());
    let taken = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    std::fs::write(dir.path().join("short"), "abc").unwrap();
    std::fs::write(dir.path().join("two"), format!("{KEY}\n{KEY}")).unwrap();
    let with = |change: &dyn Fn(&mut ServeOptions)| {
        let mut options = good.clone();
        change(&mut options);
        options
    };
    for (options, expected) in [
        (
            with(&|o| o.api_key_file = dir.path().join("none")),
            "--api-key-file cannot be read",
        ),
        (
            with(&|o| o.api_key_file = dir.path().join("short")),
            "at least 16",
        ),
        (
            with(&|o| o.api_key_file = dir.path().join("two")),
            "one key",
        ),
        (
            with(&|o| o.model = dir.path().join("key")),
            "not a GGUF model",
        ),
        (
            with(&|o| o.runtime = dir.path().join("none")),
            "--runtime file does not exist",
        ),
        (
            with(&|o| o.port = taken.local_addr().unwrap().port()),
            "cannot be used",
        ),
    ] {
        let error = serve(options, std::future::pending(), |_| {})
            .await
            .unwrap_err();
        assert!(error.contains(expected), "{expected}: {error}");
        assert!(!error.contains(KEY));
    }
}

/// Starts the real program and returns it with the port of its runtime.
async fn start_program(dir: &Path) -> (std::process::Child, String) {
    let options = options(dir);
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = probe.local_addr().unwrap().port().to_string();
    drop(probe);
    let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_tarkon-cli"));
    #[cfg(unix)]
    command.env_clear();
    let mut program = command
        .args(["serve", "--port", &port, "--api-key-file"])
        .arg(&options.api_key_file)
        .arg("--model")
        .arg(&options.model)
        .arg("--runtime")
        .arg(&options.runtime)
        .arg("--state")
        .arg(&options.state_dir)
        .spawn()
        .unwrap();
    let args = options.state_dir.join("args.txt");
    while !args.is_file() {
        assert!(program.try_wait().unwrap().is_none(), "ended early");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    let args = std::fs::read_to_string(args).unwrap();
    let runtime = args.lines().skip_while(|l| *l != "--port").nth(1).unwrap();
    (program, format!("127.0.0.1:{runtime}"))
}

/// The real program and a real signal: exit code 0, and no process left behind.
#[cfg(unix)]
#[tokio::test]
async fn a_signal_ends_the_program_and_the_runtime() {
    for signal in ["TERM", "INT"] {
        let dir = tempfile::tempdir().unwrap();
        let (mut program, runtime) = start_program(dir.path()).await;
        std::process::Command::new("kill")
            .args(["-s", signal, &program.id().to_string()])
            .status()
            .unwrap();
        assert_eq!(program.wait().unwrap().code(), Some(0), "{signal}");
        assert!(std::net::TcpStream::connect(runtime).is_err());
    }
}

/// Killed without any chance to clean up, as Task Manager does.
#[cfg(windows)]
#[tokio::test]
async fn the_runtime_does_not_outlive_a_killed_program() {
    let dir = tempfile::tempdir().unwrap();
    let (mut program, runtime) = start_program(dir.path()).await;
    let connected = std::net::TcpStream::connect(&runtime).is_ok();
    program.kill().unwrap();
    program.wait().unwrap();
    assert!(connected, "the runtime was running");
    let limit = Instant::now() + Duration::from_secs(10);
    while std::net::TcpStream::connect(&runtime).is_ok() {
        assert!(Instant::now() < limit, "the runtime was left behind");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

#[test]
fn version_is_alone_on_the_first_line() {
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_tarkon-cli"))
        .arg("--version")
        .output()
        .unwrap();
    assert_eq!(
        String::from_utf8(output.stdout).unwrap().lines().next(),
        Some(env!("CARGO_PKG_VERSION"))
    );
}
