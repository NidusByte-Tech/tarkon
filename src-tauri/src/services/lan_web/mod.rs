//! Opt-in Local Network (LAN) Web UI Gateway.
//! - Disabled by default (`running = false`).
//! - Never binds to `0.0.0.0`: detects and binds strictly to the host's private LAN IPv4
//!   (RFC 1918: 10.x.x.x / 172.16-31.x.x / 192.168.x.x) or `127.0.0.1` fallback.
//! - Enforces 6-digit PIN + Bearer token authentication, per-IP rate limiting, and active client tracking.
//! - Serves a self-contained Paper & Ink responsive Web UI with zero remote fonts or external CDNs.

use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::watch;

use crate::adapters::llama_cpp::LOOPBACK_HOST;
use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ErrorCode};
use crate::services::runtime::RuntimeSupervisor;

pub const DEFAULT_LAN_WEB_PORT: u16 = 11436;
const MAX_REQUEST_BYTES: usize = 512 * 1024; // 512 KiB
const DEFAULT_RATE_LIMIT_PER_MIN: u32 = 30;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanClientSession {
    pub ip: String,
    pub last_seen: String,
    pub request_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanWebStatus {
    pub running: bool,
    pub bind_ip: String,
    pub port: u16,
    pub url: String,
    pub pin: String,
    pub active_clients: Vec<LanClientSession>,
}

struct LanWebState {
    running: bool,
    bind_ip: String,
    port: u16,
    pin: String,
    token: String,
    clients: HashMap<String, LanClientSession>,
    shutdown_tx: Option<watch::Sender<bool>>,
}

static PIN_COUNTER: AtomicU64 = AtomicU64::new(1);

fn generate_pin_and_token() -> (String, String) {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = PIN_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();

    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(seq.to_le_bytes());
    hasher.update(pid.to_le_bytes());
    let digest = hasher.finalize();

    let num = u32::from_le_bytes([digest[0], digest[1], digest[2], digest[3]]) % 1_000_000;
    let pin = format!("{num:06}");
    let hex: String = digest
        .iter()
        .skip(4)
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect();
    (pin, format!("nb-lan-{hex}"))
}

/// Detects the machine's active private RFC-1918 LAN IPv4 address without sending network packets.
pub fn detect_private_lan_ipv4() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))).ok()?;
    socket.connect("192.0.2.1:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if ip.is_private() => Some(ip),
        _ => None,
    }
}

pub struct LanWebGateway {
    state: Arc<Mutex<LanWebState>>,
    http: Client,
}

impl Default for LanWebGateway {
    fn default() -> Self {
        Self::new()
    }
}

impl LanWebGateway {
    pub fn new() -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(120))
            .build()
            .expect("lan web proxy client");
        let (pin, token) = generate_pin_and_token();
        let bind_ip = detect_private_lan_ipv4()
            .map(|ip| ip.to_string())
            .unwrap_or_else(|| LOOPBACK_HOST.to_string());
        Self {
            state: Arc::new(Mutex::new(LanWebState {
                running: false,
                bind_ip,
                port: DEFAULT_LAN_WEB_PORT,
                pin,
                token,
                clients: HashMap::new(),
                shutdown_tx: None,
            })),
            http,
        }
    }

    pub fn status(&self) -> LanWebStatus {
        let guard = self.state.lock().expect("lan web state lock");
        let mut active_clients: Vec<LanClientSession> = guard.clients.values().cloned().collect();
        active_clients.sort_by(|a, b| b.last_seen.cmp(&a.last_seen));
        LanWebStatus {
            running: guard.running,
            bind_ip: guard.bind_ip.clone(),
            port: guard.port,
            url: format!("http://{}:{}", guard.bind_ip, guard.port),
            pin: guard.pin.clone(),
            active_clients,
        }
    }

    pub fn rotate_pin(&self) -> Result<LanWebStatus, AppError> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        let (pin, token) = generate_pin_and_token();
        guard.pin = pin;
        guard.token = token;
        guard.clients.clear();
        drop(guard);
        Ok(self.status())
    }

    pub async fn start(
        &self,
        port_override: Option<u16>,
        force_loopback: bool,
        runtime: Arc<RuntimeSupervisor>,
    ) -> Result<LanWebStatus, AppError> {
        let _ = self.stop();
        let bind_ip = if force_loopback {
            LOOPBACK_HOST.to_string()
        } else {
            detect_private_lan_ipv4()
                .map(|ip| ip.to_string())
                .unwrap_or_else(|| LOOPBACK_HOST.to_string())
        };
        let requested_port = port_override.unwrap_or(DEFAULT_LAN_WEB_PORT);

        let listener = TcpListener::bind(format!("{bind_ip}:{requested_port}"))
            .await
            .map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Unable to bind LAN Web UI on {bind_ip}:{requested_port}: {e}"),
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
            guard.bind_ip = bind_ip;
            guard.port = actual_port;
            guard.clients.clear();
            guard.shutdown_tx = Some(shutdown_tx);
        }

        let state_arc = Arc::clone(&self.state);
        let http = self.http.clone();
        let rate_window: Arc<Mutex<HashMap<String, VecDeque<Instant>>>> =
            Arc::new(Mutex::new(HashMap::new()));

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = shutdown_rx.changed() => {
                        if *shutdown_rx.borrow() {
                            break;
                        }
                    }
                    accepted = listener.accept() => {
                        let Ok((stream, peer_addr)) = accepted else {
                            break;
                        };
                        let state_clone = Arc::clone(&state_arc);
                        let runtime_clone = Arc::clone(&runtime);
                        let http_clone = http.clone();
                        let rate_clone = Arc::clone(&rate_window);
                        tokio::spawn(async move {
                            handle_lan_connection(
                                stream,
                                peer_addr.ip().to_string(),
                                state_clone,
                                runtime_clone,
                                http_clone,
                                rate_clone,
                            ).await;
                        });
                    }
                }
            }
        });

        Ok(self.status())
    }

    pub fn stop(&self) -> Result<LanWebStatus, AppError> {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(tx) = guard.shutdown_tx.take() {
            let _ = tx.send(true);
        }
        guard.running = false;
        guard.clients.clear();
        drop(guard);
        Ok(self.status())
    }
}

async fn handle_lan_connection(
    mut stream: tokio::net::TcpStream,
    peer_ip: String,
    state: Arc<Mutex<LanWebState>>,
    runtime: Arc<RuntimeSupervisor>,
    http: Client,
    rate_window: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
) {
    let mut buf = vec![0u8; 64 * 1024];
    let mut raw = Vec::new();
    let header_end = loop {
        let Ok(n) = stream.read(&mut buf).await else {
            return;
        };
        if n == 0 {
            return;
        }
        raw.extend_from_slice(&buf[..n]);
        if raw.len() > MAX_REQUEST_BYTES {
            let _ = write_response(
                &mut stream,
                "413 Payload Too Large",
                "application/json",
                r#"{"error":"Payload too large"}"#,
            )
            .await;
            return;
        }
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
    };

    let header_str = String::from_utf8_lossy(&raw[..header_end]).to_string();
    let mut lines = header_str.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let full_path = parts.next().unwrap_or("/");
    let path = full_path.split('?').next().unwrap_or("/");

    let mut content_length = 0usize;
    let mut auth_header = String::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "content-length" {
                content_length = val.parse::<usize>().unwrap_or(0);
            } else if key == "authorization" {
                auth_header = val.to_string();
            }
        }
    }

    if content_length > MAX_REQUEST_BYTES {
        let _ = write_response(
            &mut stream,
            "413 Payload Too Large",
            "application/json",
            r#"{"error":"Payload too large"}"#,
        )
        .await;
        return;
    }

    while raw.len() < header_end + content_length {
        let Ok(n) = stream.read(&mut buf).await else {
            return;
        };
        if n == 0 {
            break;
        }
        raw.extend_from_slice(&buf[..n]);
    }
    let body_bytes = &raw[header_end..raw.len().min(header_end + content_length)];

    // Per-IP sliding window rate limit
    let rate_exceeded = {
        if let Ok(mut map) = rate_window.lock() {
            let now = Instant::now();
            let queue = map.entry(peer_ip.clone()).or_default();
            while let Some(&front) = queue.front() {
                if now.duration_since(front) > Duration::from_secs(60) {
                    queue.pop_front();
                } else {
                    break;
                }
            }
            if queue.len() >= DEFAULT_RATE_LIMIT_PER_MIN as usize {
                true
            } else {
                queue.push_back(now);
                false
            }
        } else {
            false
        }
    };
    if rate_exceeded {
        let _ = write_response(
            &mut stream,
            "429 Too Many Requests",
            "application/json",
            r#"{"error":"Rate limit exceeded"}"#,
        )
        .await;
        return;
    }

    if method == "GET" && (path == "/" || path == "/index.html") {
        let _ = write_response(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            EMBEDDED_WEB_UI,
        )
        .await;
        return;
    }

    let (expected_pin, expected_token) = {
        let Ok(guard) = state.lock() else {
            return;
        };
        (guard.pin.clone(), guard.token.clone())
    };

    if method == "POST" && path == "/api/auth" {
        let parsed: serde_json::Value = serde_json::from_slice(body_bytes).unwrap_or_default();
        let provided_pin = parsed.get("pin").and_then(|v| v.as_str()).unwrap_or("");
        if provided_pin == expected_pin {
            record_client(&state, &peer_ip);
            let resp = serde_json::json!({ "ok": true, "token": expected_token }).to_string();
            let _ = write_response(&mut stream, "200 OK", "application/json", &resp).await;
        } else {
            let _ = write_response(
                &mut stream,
                "401 Unauthorized",
                "application/json",
                r#"{"error":"Invalid PIN"}"#,
            )
            .await;
        }
        return;
    }

    // All other /api/* routes require valid Bearer token
    let valid_token = auth_header == format!("Bearer {expected_token}");
    if !valid_token {
        let _ = write_response(
            &mut stream,
            "401 Unauthorized",
            "application/json",
            r#"{"error":"Unauthorized"}"#,
        )
        .await;
        return;
    }
    record_client(&state, &peer_ip);

    if method == "GET" && path == "/api/status" {
        let rt = runtime.status();
        let resp = serde_json::json!({
            "state": rt.state,
            "activeModelId": rt.active_model_id,
            "backend": rt.backend,
        })
        .to_string();
        let _ = write_response(&mut stream, "200 OK", "application/json", &resp).await;
        return;
    }

    if method == "POST" && path == "/api/chat" {
        let rt = runtime.status();
        let Some(port) = rt.port else {
            let _ = write_response(
                &mut stream,
                "503 Service Unavailable",
                "application/json",
                r#"{"error":"No local model is currently running in NidusByte."}"#,
            )
            .await;
            return;
        };
        let mut payload: serde_json::Value = match serde_json::from_slice(body_bytes) {
            Ok(v) => v,
            Err(_) => {
                let _ = write_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    r#"{"error":"Invalid JSON body"}"#,
                )
                .await;
                return;
            }
        };
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("stream".to_string(), serde_json::Value::Bool(false));
            obj.entry("chat_template_kwargs".to_string())
                .or_insert_with(|| serde_json::json!({ "enable_thinking": false }));
        }

        let target = format!("http://{LOOPBACK_HOST}:{port}/v1/chat/completions");
        match http.post(target).json(&payload).send().await {
            Ok(upstream) => {
                let status_str = if upstream.status().is_success() {
                    "200 OK"
                } else {
                    "502 Bad Gateway"
                };
                let text = upstream.text().await.unwrap_or_else(|_| "{}".to_string());
                let _ = write_response(&mut stream, status_str, "application/json", &text).await;
            }
            Err(_) => {
                let _ = write_response(
                    &mut stream,
                    "502 Bad Gateway",
                    "application/json",
                    r#"{"error":"Local runtime is unreachable."}"#,
                )
                .await;
            }
        }
        return;
    }

    let _ = write_response(
        &mut stream,
        "404 Not Found",
        "application/json",
        r#"{"error":"Not found"}"#,
    )
    .await;
}

fn record_client(state: &Arc<Mutex<LanWebState>>, ip: &str) {
    if let Ok(mut guard) = state.lock() {
        let entry = guard
            .clients
            .entry(ip.to_string())
            .or_insert_with(|| LanClientSession {
                ip: ip.to_string(),
                last_seen: utc_now_iso8601(),
                request_count: 0,
            });
        entry.last_seen = utc_now_iso8601();
        entry.request_count = entry.request_count.saturating_add(1);
    }
}

async fn write_response(
    stream: &mut tokio::net::TcpStream,
    status: &str,
    content_type: &str,
    body: &str,
) -> std::io::Result<()> {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes()).await?;
    stream.write_all(body.as_bytes()).await?;
    stream.flush().await
}

const EMBEDDED_WEB_UI: &str = r#"<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>NidusByte LAN — Local AI Studio</title>
<style>
  :root[data-theme="dark"] {
    color-scheme: dark;
    --bg: #1F2426;
    --surface: #252B2D;
    --surface-2: #2C3336;
    --border: rgba(230, 228, 222, 0.11);
    --border-strong: rgba(230, 228, 222, 0.24);
    --fg: #E6E4DE;
    --fg-2: #B9BDB8;
    --muted: #8A9092;
    --accent: #30D5C8;
    --accent-hover: #49E1D5;
    --accent-fg: #1A1F21;
    --accent-soft: rgba(48, 213, 200, 0.13);
    --code-bg: #181C1E;
    --shadow: 0 12px 36px rgba(0, 0, 0, 0.35);
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --bg: #DCD9D2;
    --surface: #E5E2DB;
    --surface-2: #D8D5CE;
    --border: rgba(29, 31, 32, 0.13);
    --border-strong: rgba(29, 31, 32, 0.25);
    --fg: #1D1F20;
    --fg-2: #434644;
    --muted: #656660;
    --accent: #59643C;
    --accent-hover: #495230;
    --accent-fg: #F3F5EF;
    --accent-soft: rgba(89, 100, 60, 0.13);
    --code-bg: #D2CFC7;
    --shadow: 0 12px 32px rgba(29, 31, 32, 0.12);
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--fg);
    display: flex;
    flex-direction: column;
    height: 100dvh;
    overflow: hidden;
  }
  header {
    padding: 12px 20px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
  }
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .brand-badge {
    width: 32px; height: 32px; border-radius: 9px;
    background: var(--accent-soft); border: 1px solid var(--accent);
    color: var(--accent); display: grid; place-items: center;
    font-weight: 800; font-size: 13px; flex-shrink: 0;
  }
  .brand h1 { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
  .brand h1 span { color: var(--accent); }
  .brand .sub { font-size: 11px; color: var(--muted); }
  .header-right { display: flex; align-items: center; gap: 8px; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 5px 10px; border-radius: 999px;
    border: 1px solid var(--border); background: var(--bg);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px; color: var(--fg-2); max-width: 240px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); flex-shrink: 0; }
  .dot.live { background: var(--accent); box-shadow: 0 0 8px var(--accent); }
  .icon-btn {
    width: 34px; height: 34px; border-radius: 9px;
    border: 1px solid var(--border); background: var(--bg); color: var(--fg-2);
    display: inline-flex; align-items: center; justify-content: center;
    cursor: pointer; transition: border-color .15s, color .15s, background .15s;
  }
  .icon-btn:hover { border-color: var(--border-strong); color: var(--fg); }
  #loginWrap {
    flex: 1; display: grid; place-items: center; padding: 20px;
  }
  #login {
    width: 100%; max-width: 380px; padding: 28px;
    border-radius: 16px; border: 1px solid var(--border);
    background: var(--surface); box-shadow: var(--shadow); text-align: center;
  }
  #login h2 { margin: 12px 0 6px; font-size: 18px; }
  #login p { margin: 0; font-size: 12.5px; color: var(--muted); line-height: 1.5; }
  #pinInput {
    width: 100%; margin: 18px 0 8px; padding: 12px 14px;
    border-radius: 10px; border: 1px solid var(--border-strong);
    background: var(--bg); color: var(--fg);
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-size: 22px; font-weight: 700; letter-spacing: 0.35em; text-align: center;
    outline: none;
  }
  #pinInput:focus { border-color: var(--accent); }
  #err { color: #f87171; font-size: 12px; min-height: 18px; margin-bottom: 10px; }
  .btn-primary {
    width: 100%; padding: 11px 16px; border-radius: 10px; border: none;
    background: var(--accent); color: var(--accent-fg);
    font-size: 13.5px; font-weight: 700; cursor: pointer;
    transition: background .15s, opacity .15s;
  }
  .btn-primary:hover { background: var(--accent-hover); }
  .btn-primary:disabled { opacity: 0.5; cursor: default; }

  #workspace {
    display: none; flex: 1; flex-direction: column; min-height: 0;
  }
  #chat {
    flex: 1; overflow-y: auto; padding: 22px 18px;
    display: flex; flex-direction: column; gap: 16px;
    max-width: 860px; width: 100%; margin: 0 auto;
  }
  .empty {
    margin: auto; text-align: center; max-width: 520px; padding: 20px;
  }
  .empty h2 { margin: 0 0 8px; font-size: 20px; font-weight: 700; }
  .empty p { margin: 0 0 18px; font-size: 13px; color: var(--muted); line-height: 1.5; }
  .chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .chip {
    padding: 7px 12px; border-radius: 999px;
    border: 1px solid var(--border); background: var(--surface);
    color: var(--fg-2); font-size: 12px; cursor: pointer;
    transition: border-color .15s, color .15s;
  }
  .chip:hover { border-color: var(--accent); color: var(--accent); }

  .msg-row { display: flex; flex-direction: column; gap: 4px; max-width: 84%; }
  .msg-row.user { align-self: flex-end; align-items: flex-end; }
  .msg-row.assistant { align-self: flex-start; align-items: flex-start; max-width: 92%; }
  .msg-meta {
    display: flex; align-items: center; gap: 8px;
    font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em;
    padding: 0 4px;
  }
  .msg-bubble {
    padding: 12px 16px; border-radius: 14px;
    border: 1px solid var(--border); background: var(--surface);
    font-size: 14px; line-height: 1.65; word-break: break-word;
  }
  .msg-row.user .msg-bubble {
    background: var(--accent-soft);
    border-color: var(--accent);
    white-space: pre-wrap;
  }
  .msg-bubble p { margin: 0 0 10px; }
  .msg-bubble p:last-child { margin-bottom: 0; }
  .msg-bubble h1, .msg-bubble h2, .msg-bubble h3 {
    margin: 12px 0 6px; font-weight: 700; line-height: 1.3;
  }
  .msg-bubble h1 { font-size: 17px; }
  .msg-bubble h2 { font-size: 15.5px; }
  .msg-bubble h3 { font-size: 14.5px; }
  .msg-bubble ul, .msg-bubble ol { margin: 6px 0 10px; padding-left: 20px; }
  .msg-bubble li { margin: 3px 0; }
  .msg-bubble blockquote {
    margin: 8px 0; padding: 6px 12px; border-left: 3px solid var(--accent);
    background: var(--bg); color: var(--fg-2); border-radius: 0 8px 8px 0;
  }
  .msg-bubble code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12.5px; background: var(--code-bg);
    padding: 2px 5px; border-radius: 5px;
  }
  .code-wrap {
    margin: 10px 0; border-radius: 10px; overflow: hidden;
    border: 1px solid var(--border); background: var(--code-bg);
  }
  .code-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 6px 12px; border-bottom: 1px solid var(--border);
    font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; color: var(--muted);
  }
  .code-wrap pre {
    margin: 0; padding: 12px; overflow-x: auto; font-size: 12.5px; line-height: 1.5;
  }
  .code-wrap pre code { background: none; padding: 0; }
  .copy-btn {
    border: 1px solid var(--border); background: transparent; color: var(--muted);
    border-radius: 6px; padding: 2px 8px; font-size: 11px; cursor: pointer;
  }
  .copy-btn:hover { color: var(--fg); border-color: var(--border-strong); }
  .dots { display: inline-flex; gap: 4px; padding: 4px 2px; }
  .dots i {
    width: 6px; height: 6px; border-radius: 50%; background: var(--accent);
    animation: pulse 1.2s infinite ease-in-out;
  }
  .dots i:nth-child(2) { animation-delay: 0.2s; }
  .dots i:nth-child(3) { animation-delay: 0.4s; }
  @keyframes pulse { 0%, 80%, 100% { opacity: 0.25; transform: scale(0.8); } 40% { opacity: 1; transform: scale(1); } }

  footer {
    padding: 12px 18px 16px;
    border-top: 1px solid var(--border);
    background: var(--surface);
    flex-shrink: 0;
  }
  #chatForm {
    max-width: 860px; margin: 0 auto;
    display: flex; align-items: flex-end; gap: 10px;
    background: var(--bg); border: 1px solid var(--border-strong);
    border-radius: 14px; padding: 8px 10px 8px 14px;
  }
  #chatForm:focus-within { border-color: var(--accent); }
  #msgInput {
    flex: 1; border: none; background: transparent; color: var(--fg);
    font: inherit; font-size: 14px; line-height: 1.5;
    resize: none; max-height: 160px; outline: none; padding: 4px 0;
  }
  #sendBtn {
    width: 36px; height: 36px; border-radius: 50%; border: none;
    background: var(--accent); color: var(--accent-fg);
    display: inline-flex; align-items: center; justify-content: center;
    cursor: pointer; flex-shrink: 0; transition: background .15s, opacity .15s;
  }
  #sendBtn:hover { background: var(--accent-hover); }
  #sendBtn:disabled { opacity: 0.45; cursor: default; }
  .foot-hint {
    max-width: 860px; margin: 6px auto 0;
    font-size: 11px; color: var(--muted); text-align: center;
  }
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="brand-badge">NB</div>
    <div>
      <h1>Nidus<span>Byte</span> LAN</h1>
      <div class="sub">Local-first private network studio</div>
    </div>
  </div>
  <div class="header-right">
    <div class="pill" title="Runtime Status">
      <span id="statusDot" class="dot"></span>
      <span id="modelStatus">Local-first</span>
    </div>
    <button id="clearBtn" class="icon-btn" type="button" title="Clear chat" style="display:none;" aria-label="Clear chat">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
    </button>
    <button id="themeBtn" class="icon-btn" type="button" title="Toggle theme" aria-label="Toggle theme">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
    </button>
  </div>
</header>

<div id="loginWrap">
  <div id="login">
    <div class="brand-badge" style="margin:0 auto;width:44px;height:44px;font-size:16px;">NB</div>
    <h2>Connect to NidusByte LAN</h2>
    <p>Enter the 6-digit pairing PIN shown in NidusByte → Local API Server.</p>
    <input id="pinInput" maxlength="6" inputmode="numeric" placeholder="000000" autocomplete="off" />
    <div id="err"></div>
    <button id="loginBtn" class="btn-primary" type="button">Connect</button>
  </div>
</div>

<div id="workspace">
  <main id="chat">
    <div id="emptyState" class="empty">
      <h2>Local AI, right on your LAN</h2>
      <p>Prompts stay strictly on your private network. No cloud servers, no telemetry.</p>
      <div class="chips">
        <button type="button" class="chip" data-prompt="Summarize the key differences between GGUF and Safetensors in 4 bullet points.">GGUF vs Safetensors</button>
        <button type="button" class="chip" data-prompt="Write a clean Python function to parse a CSV file safely without external libraries.">Python CSV helper</button>
        <button type="button" class="chip" data-prompt="Explain how quantization (Q4_K_M vs Q8_0) affects memory and quality.">Explain quantization</button>
      </div>
    </div>
  </main>
  <footer>
    <form id="chatForm">
      <textarea id="msgInput" rows="1" placeholder="Message local model... (Enter to send, Shift+Enter for newline)"></textarea>
      <button id="sendBtn" type="submit" title="Send" aria-label="Send">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
      </button>
    </form>
    <div class="foot-hint">Private LAN session • Powered by NidusByte</div>
  </footer>
</div>

<script>
let token = null;
const history = [];
const root = document.documentElement;
const savedTheme = localStorage.getItem('nb-lan-theme') || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
root.setAttribute('data-theme', savedTheme);
document.getElementById('themeBtn').onclick = () => {
  const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  localStorage.setItem('nb-lan-theme', next);
};

const pinInput = document.getElementById('pinInput');
const errEl = document.getElementById('err');
const chatEl = document.getElementById('chat');
const emptyEl = document.getElementById('emptyState');
const msgInput = document.getElementById('msgInput');
const sendBtn = document.getElementById('sendBtn');
const params = new URLSearchParams(location.search);
if (params.get('pin')) pinInput.value = params.get('pin');

function escapeHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function cleanLatexMath(src) {
  return src
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, inner) => cleanMathExpr(inner))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => cleanMathExpr(inner))
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => cleanMathExpr(inner))
    .replace(/(^|[^\\])\$([^$\n]+?)\$/g, (_, pre, inner) => pre + cleanMathExpr(inner));
}

function cleanMathExpr(expr) {
  return expr
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\neq/g, '≠')
    .replace(/\\le(q)?/g, '≤')
    .replace(/\\ge(q)?/g, '≥')
    .replace(/\\approx/g, '≈')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\left|\\right/g, '')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

function formatInline(raw) {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  return s;
}

function renderMarkdown(rawText) {
  const cleaned = cleanLatexMath(String(rawText || '').replace(/\r\n/g, '\n'));
  const segments = cleaned.split(/```/);
  let html = '';
  segments.forEach((seg, idx) => {
    if (idx % 2 === 1) {
      const nl = seg.indexOf('\n');
      const lang = nl > -1 ? seg.slice(0, nl).trim() : 'code';
      const code = nl > -1 ? seg.slice(nl + 1) : seg;
      const safeCode = escapeHtml(code.replace(/\n$/, ''));
      html += '<div class="code-wrap"><div class="code-head"><span>' + escapeHtml(lang || 'code') + '</span><button type="button" class="copy-btn" data-copy="' + encodeURIComponent(code) + '">Copy</button></div><pre><code>' + safeCode + '</code></pre></div>';
      return;
    }
    const lines = seg.split('\n');
    let inUl = false, inOl = false;
    const closeLists = () => {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (inOl) { html += '</ol>'; inOl = false; }
    };
    for (const line of lines) {
      const t = line.trim();
      if (!t) { closeLists(); continue; }
      const h3 = t.match(/^###\s+(.+)/);
      const h2 = t.match(/^##\s+(.+)/);
      const h1 = t.match(/^#\s+(.+)/);
      if (h3) { closeLists(); html += '<h3>' + formatInline(h3[1]) + '</h3>'; continue; }
      if (h2) { closeLists(); html += '<h2>' + formatInline(h2[1]) + '</h2>'; continue; }
      if (h1) { closeLists(); html += '<h1>' + formatInline(h1[1]) + '</h1>'; continue; }
      const bq = t.match(/^>\s+(.+)/);
      if (bq) { closeLists(); html += '<blockquote>' + formatInline(bq[1]) + '</blockquote>'; continue; }
      const ul = t.match(/^[-*•]\s+(.+)/);
      if (ul) {
        if (inOl) { html += '</ol>'; inOl = false; }
        if (!inUl) { html += '<ul>'; inUl = true; }
        html += '<li>' + formatInline(ul[1]) + '</li>';
        continue;
      }
      const ol = t.match(/^\d+\.\s+(.+)/);
      if (ol) {
        if (inUl) { html += '</ul>'; inUl = false; }
        if (!inOl) { html += '<ol>'; inOl = true; }
        html += '<li>' + formatInline(ol[1]) + '</li>';
        continue;
      }
      closeLists();
      html += '<p>' + formatInline(t) + '</p>';
    }
    closeLists();
  });
  return html || '<p></p>';
}

chatEl.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  const text = decodeURIComponent(btn.getAttribute('data-copy') || '');
  navigator.clipboard?.writeText(text);
  const prev = btn.textContent;
  btn.textContent = 'Copied';
  setTimeout(() => { btn.textContent = prev; }, 1400);
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.onclick = () => {
    msgInput.value = chip.getAttribute('data-prompt') || '';
    msgInput.focus();
  };
});

async function refreshStatus() {
  if (!token) return;
  try {
    const st = await fetch('/api/status', { headers:{ Authorization:'Bearer ' + token } }).then(x => x.json());
    const dot = document.getElementById('statusDot');
    const lbl = document.getElementById('modelStatus');
    if (st.activeModelId) {
      dot.classList.add('live');
      lbl.textContent = st.activeModelId + (st.backend ? ' • ' + st.backend.toUpperCase() : '');
    } else {
      dot.classList.remove('live');
      lbl.textContent = st.state || 'Idle';
    }
  } catch {}
}

async function login() {
  errEl.textContent = '';
  const r = await fetch('/api/auth', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ pin: pinInput.value.trim() }) });
  const d = await r.json();
  if (!r.ok || !d.token) { errEl.textContent = d.error || 'Invalid PIN'; return; }
  token = d.token;
  document.getElementById('loginWrap').style.display = 'none';
  document.getElementById('workspace').style.display = 'flex';
  document.getElementById('clearBtn').style.display = 'inline-flex';
  await refreshStatus();
  msgInput.focus();
}
document.getElementById('loginBtn').onclick = login;
pinInput.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
if (params.get('pin')) login();

document.getElementById('clearBtn').onclick = () => {
  history.length = 0;
  chatEl.querySelectorAll('.msg-row').forEach(n => n.remove());
  emptyEl.style.display = 'block';
};

function addMsg(role, text, isThinking) {
  emptyEl.style.display = 'none';
  const row = document.createElement('div');
  row.className = 'msg-row ' + role;
  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const ts = new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
  meta.innerHTML = '<span>' + (role === 'user' ? 'You' : 'Assistant') + ' • ' + ts + '</span>';
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  if (isThinking) {
    bubble.innerHTML = '<div class="dots"><i></i><i></i><i></i></div>';
  } else if (role === 'assistant') {
    bubble.innerHTML = renderMarkdown(text);
    const cp = document.createElement('button');
    cp.type = 'button';
    cp.className = 'copy-btn';
    cp.setAttribute('data-copy', encodeURIComponent(text));
    cp.textContent = 'Copy';
    meta.appendChild(cp);
  } else {
    bubble.textContent = text;
  }
  row.appendChild(meta);
  row.appendChild(bubble);
  chatEl.appendChild(row);
  chatEl.scrollTop = chatEl.scrollHeight;
  return { row, meta, bubble };
}

msgInput.addEventListener('input', () => {
  msgInput.style.height = 'auto';
  msgInput.style.height = Math.min(msgInput.scrollHeight, 160) + 'px';
});
msgInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    document.getElementById('chatForm').requestSubmit();
  }
});

document.getElementById('chatForm').onsubmit = async (e) => {
  e.preventDefault();
  const text = msgInput.value.trim();
  if (!text || !token) return;
  msgInput.value = '';
  msgInput.style.height = 'auto';
  history.push({ role:'user', content:text });
  addMsg('user', text, false);
  const reply = addMsg('assistant', '', true);
  sendBtn.disabled = true;
  try {
    const r = await fetch('/api/chat', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + token },
      body: JSON.stringify({ messages: history, max_tokens: 1024, temperature: 0.7 })
    });
    const d = await r.json();
    const content = d?.choices?.[0]?.message?.content || d?.error || 'No response';
    reply.bubble.innerHTML = renderMarkdown(content);
    const cp = document.createElement('button');
    cp.type = 'button';
    cp.className = 'copy-btn';
    cp.setAttribute('data-copy', encodeURIComponent(content));
    cp.textContent = 'Copy';
    reply.meta.appendChild(cp);
    history.push({ role:'assistant', content });
  } catch (err) {
    reply.bubble.textContent = 'Connection error: ' + err;
  } finally {
    sendBtn.disabled = false;
    chatEl.scrollTop = chatEl.scrollHeight;
  }
};
</script>
</body>
</html>"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lan_web_gateway_is_disabled_by_default_and_enforces_pin_auth() {
        let gw = LanWebGateway::new();
        let initial = gw.status();
        assert!(!initial.running);
        assert_eq!(initial.pin.len(), 6);

        let runtime = Arc::new(RuntimeSupervisor::new(std::env::temp_dir()));
        let started = gw.start(Some(0), true, runtime).await.expect("start");
        assert!(started.running);
        assert_eq!(started.bind_ip, "127.0.0.1");

        let client = Client::new();
        // 1. Web UI HTML served on /
        let html = client
            .get(&started.url)
            .send()
            .await
            .expect("get /")
            .text()
            .await
            .expect("html");
        assert!(html.contains("NidusByte LAN"));

        // 2. Unauthenticated /api/status rejected with 401
        let unauth = client
            .get(format!("{}/api/status", started.url))
            .send()
            .await
            .expect("unauth");
        assert_eq!(unauth.status().as_u16(), 401);

        // 3. Valid PIN returns token, which unlocks /api/status
        let auth_resp: serde_json::Value = client
            .post(format!("{}/api/auth", started.url))
            .json(&serde_json::json!({ "pin": started.pin }))
            .send()
            .await
            .expect("auth")
            .json()
            .await
            .expect("json");
        let token = auth_resp["token"].as_str().expect("token");

        let authed = client
            .get(format!("{}/api/status", started.url))
            .header("Authorization", format!("Bearer {token}"))
            .send()
            .await
            .expect("authed");
        assert_eq!(authed.status().as_u16(), 200);
        assert!(!gw.status().active_clients.is_empty());

        let stopped = gw.stop().expect("stop");
        assert!(!stopped.running);
        assert!(stopped.active_clients.is_empty());
    }
}
