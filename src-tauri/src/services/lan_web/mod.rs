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
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>NidusByte — Local LAN Chat</title>
<style>
  :root { --bg:#1F2426; --surface:#252B2D; --border:#353D40; --fg:#E6E4DE; --muted:#9AA3A6; --accent:#2DD4BF; --accent-fg:#0C1B19; }
  @media (prefers-color-scheme: light) {
    :root { --bg:#EAE8E3; --surface:#F1EFEA; --border:#D4D1C9; --fg:#1D1F20; --muted:#5D6366; --accent:#0F766E; --accent-fg:#F8FAFC; }
  }
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:var(--bg); color:var(--fg); display:flex; flex-direction:column; height:100dvh; }
  header { padding:12px 16px; border-bottom:1px solid var(--border); background:var(--surface); display:flex; align-items:center; justify-content:space-between; }
  header h1 { margin:0; font-size:15px; font-weight:700; }
  header span { font-size:12px; color:var(--muted); font-family:ui-monospace, monospace; }
  main { flex:1; overflow-y:auto; padding:16px; max-width:780px; width:100%; margin:0 auto; display:flex; flex-direction:column; gap:12px; }
  .msg { padding:10px 14px; border-radius:10px; border:1px solid var(--border); background:var(--surface); white-space:pre-wrap; line-height:1.5; font-size:14px; max-width:85%; }
  .msg.user { align-self:flex-end; border-color:var(--accent); }
  .msg.assistant { align-self:flex-start; }
  footer { padding:12px 16px; border-top:1px solid var(--border); background:var(--surface); }
  form { max-width:780px; margin:0 auto; display:flex; gap:8px; }
  input, button { font:inherit; border-radius:8px; border:1px solid var(--border); padding:10px 12px; }
  input { flex:1; background:var(--bg); color:var(--fg); }
  button { background:var(--accent); color:var(--accent-fg); font-weight:600; border:none; cursor:pointer; }
  button:disabled { opacity:.5; cursor:default; }
  #login { max-width:340px; margin:auto; padding:24px; border-radius:12px; border:1px solid var(--border); background:var(--surface); text-align:center; }
  #login input { width:100%; text-align:center; letter-spacing:4px; font-size:18px; margin:12px 0; }
  #err { color:#f87171; font-size:12px; min-height:16px; }
</style>
</head>
<body>
<header>
  <h1>NidusByte LAN</h1>
  <span id="modelStatus">Local-first</span>
</header>
<div id="login">
  <h2 style="margin:0 0 6px;font-size:16px;">Enter 6-Digit PIN</h2>
  <p style="margin:0;font-size:12px;color:var(--muted);">Shown in NidusByte → API Server</p>
  <input id="pinInput" maxlength="6" inputmode="numeric" placeholder="000000" />
  <div id="err"></div>
  <button id="loginBtn" style="width:100%;">Connect</button>
</div>
<main id="chat" style="display:none;"></main>
<footer id="composer" style="display:none;">
  <form id="chatForm">
    <input id="msgInput" placeholder="Message local model..." autocomplete="off" />
    <button id="sendBtn" type="submit">Send</button>
  </form>
</footer>
<script>
let token = null;
const history = [];
const pinInput = document.getElementById('pinInput');
const errEl = document.getElementById('err');
const chatEl = document.getElementById('chat');
const params = new URLSearchParams(location.search);
if (params.get('pin')) pinInput.value = params.get('pin');

async function login() {
  errEl.textContent = '';
  const r = await fetch('/api/auth', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ pin: pinInput.value.trim() }) });
  const d = await r.json();
  if (!r.ok || !d.token) { errEl.textContent = d.error || 'Invalid PIN'; return; }
  token = d.token;
  document.getElementById('login').style.display = 'none';
  chatEl.style.display = 'flex';
  document.getElementById('composer').style.display = 'block';
  const st = await fetch('/api/status', { headers:{ Authorization:'Bearer ' + token } }).then(x => x.json());
  document.getElementById('modelStatus').textContent = st.activeModelId || st.state || 'Ready';
}
document.getElementById('loginBtn').onclick = login;
pinInput.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
if (params.get('pin')) login();

function addMsg(role, text) {
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.textContent = text;
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
  return div;
}

document.getElementById('chatForm').onsubmit = async (e) => {
  e.preventDefault();
  const inp = document.getElementById('msgInput');
  const text = inp.value.trim();
  if (!text || !token) return;
  inp.value = '';
  history.push({ role:'user', content:text });
  addMsg('user', text);
  const replyEl = addMsg('assistant', '...');
  const btn = document.getElementById('sendBtn');
  btn.disabled = true;
  try {
    const r = await fetch('/api/chat', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + token },
      body: JSON.stringify({ messages: history, max_tokens: 1024, temperature: 0.7 })
    });
    const d = await r.json();
    const content = d?.choices?.[0]?.message?.content || d?.error || 'No response';
    replyEl.textContent = content;
    history.push({ role:'assistant', content });
  } catch (err) {
    replyEl.textContent = 'Connection error: ' + err;
  } finally {
    btn.disabled = false;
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
