//! Opt-in Loopback-only Local API Gateway (`127.0.0.1`).
//! - Disabled by default (`running = false`).
//! - Never binds to `0.0.0.0` (LAN exposure is prohibited in MVP/v1).
//! - Requires `Authorization: Bearer <api_key>`, enforces request size and per-minute rate limits,
//!   and only emits CORS headers for explicitly allowed origins (never `*`).
//! - The `model` field of a request chooses between the running models (`routing`).

mod routing;

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::watch;

use crate::adapters::backends::RuntimeEngineId;
use crate::adapters::llama_cpp::LOOPBACK_HOST;
use crate::domain::{AppError, ErrorCode, InstalledModelManifest, RuntimeState};
use crate::security::{constant_time_eq, csprng_hex_token};
use crate::services::runtime::RuntimeSupervisor;

use routing::Task;

pub const DEFAULT_API_PORT: u16 = 11435;
const MAX_REQUEST_BYTES: usize = 1024 * 1024; // 1 MiB

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiServerStatus {
    pub running: bool,
    pub host: String,
    pub port: u16,
    pub api_key: String,
    pub allowed_origins: Vec<String>,
    pub rate_limit_per_min: u32,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiServerStartConfig {
    pub port: Option<u16>,
    pub allowed_origins: Option<Vec<String>>,
    pub rate_limit_per_min: Option<u32>,
}

/// Lists the installed models at the time of a request.
pub type InstalledModels = dyn Fn() -> Vec<InstalledModelManifest> + Send + Sync;

struct GatewayState {
    running: bool,
    port: u16,
    api_key: String,
    allowed_origins: Vec<String>,
    rate_limit_per_min: u32,
    shutdown_tx: Option<watch::Sender<bool>>,
}

pub fn generate_local_api_key() -> String {
    csprng_hex_token("nb-", 24)
}

pub struct LocalApiGateway {
    state: Arc<Mutex<GatewayState>>,
    http: Client,
}

impl Default for LocalApiGateway {
    fn default() -> Self {
        Self::new()
    }
}

impl LocalApiGateway {
    pub fn new() -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(120))
            .build()
            .expect("local api proxy client");
        Self {
            state: Arc::new(Mutex::new(GatewayState {
                running: false,
                port: DEFAULT_API_PORT,
                api_key: generate_local_api_key(),
                allowed_origins: Vec::new(),
                rate_limit_per_min: 60,
                shutdown_tx: None,
            })),
            http,
        }
    }

    pub fn status(&self) -> ApiServerStatus {
        let guard = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        ApiServerStatus {
            running: guard.running,
            host: LOOPBACK_HOST.to_string(),
            port: guard.port,
            api_key: guard.api_key.clone(),
            allowed_origins: guard.allowed_origins.clone(),
            rate_limit_per_min: guard.rate_limit_per_min,
        }
    }

    pub fn rotate_key(&self) -> Result<ApiServerStatus, AppError> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        guard.api_key = generate_local_api_key();
        Ok(ApiServerStatus {
            running: guard.running,
            host: LOOPBACK_HOST.to_string(),
            port: guard.port,
            api_key: guard.api_key.clone(),
            allowed_origins: guard.allowed_origins.clone(),
            rate_limit_per_min: guard.rate_limit_per_min,
        })
    }

    pub async fn start(
        &self,
        config: ApiServerStartConfig,
        runtime: Arc<RuntimeSupervisor>,
        installed: Arc<InstalledModels>,
    ) -> Result<ApiServerStatus, AppError> {
        self.stop()?;

        let requested_port = config.port.unwrap_or(DEFAULT_API_PORT);
        let rate_limit = config.rate_limit_per_min.unwrap_or(60).clamp(5, 600);
        let allowed_origins: Vec<String> = config
            .allowed_origins
            .unwrap_or_default()
            .into_iter()
            .map(|o| o.trim().to_string())
            .filter(|o| !o.is_empty() && o != "*")
            .collect();

        // Strictly bind to loopback 127.0.0.1 only.
        let listener = TcpListener::bind((LOOPBACK_HOST, requested_port))
            .await
            .map_err(|e| AppError {
                code: ErrorCode::NetworkError,
                message: format!("Unable to bind Local API on 127.0.0.1:{requested_port}: {e}"),
                retryable: true,
                details: None,
            })?;
        let actual_port = listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(requested_port);

        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);

        {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::state_lock_failed())?;
            guard.running = true;
            guard.port = actual_port;
            guard.allowed_origins = allowed_origins;
            guard.rate_limit_per_min = rate_limit;
            guard.shutdown_tx = Some(shutdown_tx);
        }

        let state_arc = Arc::clone(&self.state);
        let http = self.http.clone();
        let rate_window = Arc::new(Mutex::new(VecDeque::<Instant>::new()));

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        if *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        let Ok((socket, _)) = accept_res else {
                            break;
                        };
                        let st = Arc::clone(&state_arc);
                        let rt = Arc::clone(&runtime);
                        let models = Arc::clone(&installed);
                        let client = http.clone();
                        let rw = Arc::clone(&rate_window);
                        tokio::spawn(async move {
                            handle_connection(socket, st, rt, models, client, rw).await;
                        });
                    }
                }
            }
        });

        Ok(self.status())
    }

    pub fn stop(&self) -> Result<ApiServerStatus, AppError> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(tx) = guard.shutdown_tx.take() {
            let _ = tx.send(true);
        }
        guard.running = false;
        Ok(ApiServerStatus {
            running: false,
            host: LOOPBACK_HOST.to_string(),
            port: guard.port,
            api_key: guard.api_key.clone(),
            allowed_origins: guard.allowed_origins.clone(),
            rate_limit_per_min: guard.rate_limit_per_min,
        })
    }
}

async fn handle_connection(
    mut socket: tokio::net::TcpStream,
    state: Arc<Mutex<GatewayState>>,
    runtime: Arc<RuntimeSupervisor>,
    installed: Arc<InstalledModels>,
    http: Client,
    rate_window: Arc<Mutex<VecDeque<Instant>>>,
) {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 4096];
    let mut header_end = None;

    loop {
        let Ok(n) = socket.read(&mut tmp).await else {
            return;
        };
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > MAX_REQUEST_BYTES {
            let _ = write_json_response(
                &mut socket,
                "413 Payload Too Large",
                None,
                r#"{"error":{"message":"Request exceeds 1 MiB limit."}}"#,
            )
            .await;
            return;
        }
        if header_end.is_none() {
            header_end = find_header_end(&buf);
        }
        if let Some(end) = header_end {
            let content_len = parse_content_length(&buf[..end]).unwrap_or(0);
            if buf.len() >= end + content_len {
                break;
            }
        }
    }

    let Some(end) = header_end else {
        return;
    };
    let head = String::from_utf8_lossy(&buf[..end]).to_string();
    let body = &buf[end..];
    let mut lines = head.lines();
    let Some(request_line) = lines.next() else {
        return;
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");

    let mut auth_header: Option<String> = None;
    let mut origin_header: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("authorization") {
                auth_header = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("origin") {
                origin_header = Some(v.trim().to_string());
            }
        }
    }

    let (expected_key, allowed_origins, rate_limit) = {
        let Ok(guard) = state.lock() else {
            return;
        };
        (
            guard.api_key.clone(),
            guard.allowed_origins.clone(),
            guard.rate_limit_per_min,
        )
    };

    let cors_origin = origin_header
        .as_deref()
        .filter(|o| allowed_origins.iter().any(|allowed| allowed == o));

    if method == "OPTIONS" {
        let _ = write_json_response(&mut socket, "204 No Content", cors_origin, "").await;
        return;
    }

    // Rate limit check (sliding 60s window; guard dropped before any `.await`).
    let rate_exceeded = {
        if let Ok(mut window) = rate_window.lock() {
            let now = Instant::now();
            while let Some(&front) = window.front() {
                if now.duration_since(front) > Duration::from_secs(60) {
                    window.pop_front();
                } else {
                    break;
                }
            }
            if window.len() >= rate_limit as usize {
                true
            } else {
                window.push_back(now);
                false
            }
        } else {
            false
        }
    };

    if rate_exceeded {
        let _ = write_json_response(
            &mut socket,
            "429 Too Many Requests",
            cors_origin,
            r#"{"error":{"message":"Rate limit exceeded."}}"#,
        )
        .await;
        return;
    }

    // Bearer API key authentication (constant-time check).
    let expected_bearer = format!("Bearer {expected_key}");
    let auth_ok = auth_header
        .as_deref()
        .map(|h| constant_time_eq(h.as_bytes(), expected_bearer.as_bytes()))
        .unwrap_or(false);
    if !auth_ok {
        let _ = write_json_response(
            &mut socket,
            "401 Unauthorized",
            cors_origin,
            r#"{"error":{"message":"Missing or invalid Bearer API key."}}"#,
        )
        .await;
        return;
    }

    match (method, path) {
        ("GET", "/v1/models") => {
            let data: Vec<_> = runtime
                .status()
                .slots
                .into_iter()
                .filter(|slot| slot.state == RuntimeState::Running)
                .map(|slot| {
                    serde_json::json!({
                        "id": slot.active_model_id,
                        "object": "model",
                        "owned_by": "local"
                    })
                })
                .collect();
            let payload = serde_json::json!({
                "object": "list",
                "data": data
            })
            .to_string();
            let _ = write_json_response(&mut socket, "200 OK", cors_origin, &payload).await;
        }
        ("POST", "/v1/chat/completions") => {
            proxy_openai_endpoint(
                &mut socket,
                &http,
                &runtime,
                &installed,
                ("/v1/chat/completions", Task::Answer),
                body,
                cors_origin,
            )
            .await;
        }
        ("POST", "/v1/completions") => {
            proxy_openai_endpoint(
                &mut socket,
                &http,
                &runtime,
                &installed,
                ("/v1/completions", Task::Answer),
                body,
                cors_origin,
            )
            .await;
        }
        ("POST", "/v1/embeddings") => {
            proxy_openai_endpoint(
                &mut socket,
                &http,
                &runtime,
                &installed,
                ("/v1/embeddings", Task::Embed),
                body,
                cors_origin,
            )
            .await;
        }
        _ => {
            let _ = write_json_response(
                &mut socket,
                "404 Not Found",
                cors_origin,
                r#"{"error":{"message":"Endpoint not supported by Tarkon Local API."}}"#,
            )
            .await;
        }
    }
}

/// `mlx_lm.server` loads the model that a request names by itself, from the internet if need be.
/// Without a name it uses the one it was started with. Other engines get the request unchanged.
fn body_for_engine(
    engine_id: Option<&str>,
    body: &[u8],
    mut request: serde_json::Value,
) -> Vec<u8> {
    match request.as_object_mut() {
        Some(fields) if engine_id == Some(RuntimeEngineId::MlxLm.as_str()) => {
            fields.remove("model");
            request.to_string().into_bytes()
        }
        _ => body.to_vec(),
    }
}

async fn proxy_openai_endpoint(
    socket: &mut tokio::net::TcpStream,
    http: &Client,
    runtime: &RuntimeSupervisor,
    installed: &Arc<InstalledModels>,
    (endpoint, task): (&str, Task),
    body: &[u8],
    cors_origin: Option<&str>,
) {
    // The engine reports a body that is no valid JSON.
    let request: serde_json::Value = serde_json::from_slice(body).unwrap_or_default();
    let stream_requested = task == Task::Answer && request["stream"] == true;
    let installed = Arc::clone(installed);
    let installed = tokio::task::spawn_blocking(move || installed())
        .await
        .unwrap_or_default();

    let slots = runtime.status().slots;
    let slot = match routing::choose(task, request["model"].as_str(), &slots, &installed) {
        Ok(slot) => slot,
        Err(refusal) => {
            let payload = serde_json::json!({
                "error": { "message": refusal.message, "code": refusal.code }
            })
            .to_string();
            let _ = write_json_response(socket, refusal.status, cors_origin, &payload).await;
            return;
        }
    };
    let port = slot.port.unwrap_or_default();
    let upstream_url = format!("http://{LOOPBACK_HOST}:{port}{endpoint}");
    let body = body_for_engine(slot.active_engine_id.as_deref(), body, request);

    match http
        .post(upstream_url)
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
    {
        Ok(resp) => {
            let code = resp.status();
            if stream_requested && code.is_success() {
                let cors_headers = format_cors_headers(cors_origin);
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nTransfer-Encoding: chunked\r\n{cors_headers}Connection: close\r\n\r\n"
                );
                if socket.write_all(head.as_bytes()).await.is_err() {
                    return;
                }
                let mut stream = resp.bytes_stream();
                while let Some(chunk_res) = stream.next().await {
                    let Ok(chunk) = chunk_res else {
                        break;
                    };
                    if chunk.is_empty() {
                        continue;
                    }
                    let size_line = format!("{:x}\r\n", chunk.len());
                    if socket.write_all(size_line.as_bytes()).await.is_err()
                        || socket.write_all(&chunk).await.is_err()
                        || socket.write_all(b"\r\n").await.is_err()
                    {
                        return;
                    }
                    let _ = socket.flush().await;
                }
                let _ = socket.write_all(b"0\r\n\r\n").await;
                let _ = socket.shutdown().await;
            } else {
                let text = resp.text().await.unwrap_or_default();
                let status_line = format!(
                    "{} {}",
                    code.as_u16(),
                    code.canonical_reason().unwrap_or("OK")
                );
                let _ = write_json_response(socket, &status_line, cors_origin, &text).await;
            }
        }
        Err(_) => {
            let _ = write_json_response(
                socket,
                "502 Bad Gateway",
                cors_origin,
                r#"{"error":{"message":"Failed to reach local llama-server runtime."}}"#,
            )
            .await;
        }
    }
}

fn format_cors_headers(cors_origin: Option<&str>) -> String {
    match cors_origin {
        Some(origin) => format!(
            "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
        ),
        None => String::new(),
    }
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|pos| pos + 4)
}

fn parse_content_length(header_bytes: &[u8]) -> Option<usize> {
    let text = String::from_utf8_lossy(header_bytes);
    for line in text.lines() {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                return v.trim().parse::<usize>().ok();
            }
        }
    }
    None
}

async fn write_json_response(
    socket: &mut tokio::net::TcpStream,
    status: &str,
    cors_origin: Option<&str>,
    body: &str,
) -> std::io::Result<()> {
    let cors_headers = format_cors_headers(cors_origin);
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{cors_headers}Connection: close\r\n\r\n{body}",
        body.len()
    );
    socket.write_all(resp.as_bytes()).await?;
    socket.shutdown().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn gateway_is_disabled_by_default_and_enforces_auth_cors_and_rate_limit() {
        let tmp = tempfile::tempdir().unwrap();
        let runtime = Arc::new(RuntimeSupervisor::new(tmp.path().to_path_buf()));
        let gateway = LocalApiGateway::new();

        // Disabled by default
        assert!(!gateway.status().running);
        assert_eq!(gateway.status().host, "127.0.0.1");

        let started = gateway
            .start(
                ApiServerStartConfig {
                    port: Some(0), // OS ephemeral loopback port
                    allowed_origins: Some(vec!["http://localhost:3000".to_string()]),
                    rate_limit_per_min: Some(5),
                },
                runtime,
                Arc::new(Vec::new),
            )
            .await
            .expect("gateway start");
        assert!(started.running);
        assert_eq!(started.host, "127.0.0.1");

        let client = Client::new();
        let url = format!("http://127.0.0.1:{}/v1/models", started.port);

        // 1. Missing Authorization -> 401
        let unauth = client.get(&url).send().await.unwrap();
        assert_eq!(unauth.status(), reqwest::StatusCode::UNAUTHORIZED);

        // 2. Valid Authorization + allowed CORS origin -> 200 + exact CORS header
        let ok = client
            .get(&url)
            .header("Authorization", format!("Bearer {}", started.api_key))
            .header("Origin", "http://localhost:3000")
            .send()
            .await
            .unwrap();
        assert_eq!(ok.status(), reqwest::StatusCode::OK);
        assert_eq!(
            ok.headers()
                .get("access-control-allow-origin")
                .and_then(|v| v.to_str().ok()),
            Some("http://localhost:3000")
        );

        // 3. Disallowed origin gets no CORS header
        let no_cors = client
            .get(&url)
            .header("Authorization", format!("Bearer {}", started.api_key))
            .header("Origin", "https://evil.example")
            .send()
            .await
            .unwrap();
        assert!(no_cors
            .headers()
            .get("access-control-allow-origin")
            .is_none());

        // 4. Exceeding rate limit (5/min) -> 429
        for _ in 0..2 {
            let _ = client
                .get(&url)
                .header("Authorization", format!("Bearer {}", started.api_key))
                .send()
                .await
                .unwrap();
        }
        let limited = client
            .get(&url)
            .header("Authorization", format!("Bearer {}", started.api_key))
            .send()
            .await
            .unwrap();
        assert_eq!(limited.status(), reqwest::StatusCode::TOO_MANY_REQUESTS);

        // 5. Stop cleanly
        let stopped = gateway.stop().unwrap();
        assert!(!stopped.running);
    }

    #[test]
    fn the_mlx_server_never_learns_a_model_name_that_it_could_download() {
        let body = br#"{"prompt": "hi", "model": "org/other"}"#;
        let sent = |engine| {
            let request = serde_json::from_slice(body).unwrap();
            String::from_utf8(body_for_engine(Some(engine), body, request)).unwrap()
        };
        assert_eq!(sent("mlx_lm"), r#"{"prompt":"hi"}"#);
        assert_eq!(sent("llama_cpp").as_bytes(), body);
    }

    #[tokio::test]
    async fn every_endpoint_says_that_no_model_is_running() {
        let tmp = tempfile::tempdir().unwrap();
        let runtime = Arc::new(RuntimeSupervisor::new(tmp.path().to_path_buf()));
        let gateway = LocalApiGateway::new();
        let started = gateway
            .start(
                ApiServerStartConfig {
                    port: Some(0),
                    allowed_origins: None,
                    rate_limit_per_min: Some(20),
                },
                runtime,
                Arc::new(Vec::new),
            )
            .await
            .expect("gateway start");

        let client = Client::new();
        for endpoint in ["/v1/chat/completions", "/v1/completions", "/v1/embeddings"] {
            let resp = client
                .post(format!("http://127.0.0.1:{}{endpoint}", started.port))
                .header("Authorization", format!("Bearer {}", started.api_key))
                .json(&serde_json::json!({ "model": "local", "stream": true }))
                .send()
                .await
                .unwrap();
            // Route is recognized and authenticated -> 503 because no model is running (not 404).
            assert_eq!(resp.status(), reqwest::StatusCode::SERVICE_UNAVAILABLE);
        }

        let _ = gateway.stop();
    }
}
