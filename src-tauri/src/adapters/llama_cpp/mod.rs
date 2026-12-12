//! Verified `llama.cpp` (`llama-server`) adapter.
//! - Strictly binds to `127.0.0.1` (loopback only; `0.0.0.0` is prohibited).
//! - Passes arguments as discrete OS arguments (no shell string interpolation).
//! - Streams chat completions over SSE and never logs prompt or token content.

use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::{Client, StatusCode};
use serde_json::json;

use crate::domain::{AppError, ChatMessage, ErrorCode, InferenceOptions, RuntimeConfig};

pub const LOOPBACK_HOST: &str = "127.0.0.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HealthStatus {
    Ready,
    Loading,
    Unavailable,
}

/// Allocates an ephemeral free TCP port on loopback `127.0.0.1`.
pub fn pick_loopback_port() -> Result<u16, AppError> {
    let listener = TcpListener::bind((LOOPBACK_HOST, 0)).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Unable to allocate a free local loopback port for llama-server.".to_string(),
        retryable: true,
        details: None,
    })?;
    let port = listener
        .local_addr()
        .map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Unable to inspect allocated loopback port.".to_string(),
            retryable: true,
            details: None,
        })?
        .port();
    Ok(port)
}

/// Builds discrete OS arguments for `llama-server`. Never uses shell interpolation or `0.0.0.0`.
pub fn build_llama_server_args(
    model_path: &Path,
    port: u16,
    config: &RuntimeConfig,
) -> Vec<String> {
    vec![
        "-m".to_string(),
        model_path.to_string_lossy().to_string(),
        "--host".to_string(),
        LOOPBACK_HOST.to_string(),
        "--port".to_string(),
        port.to_string(),
        "-c".to_string(),
        config.context_size.clamp(512, 32_768).to_string(),
        "-t".to_string(),
        config.threads.clamp(1, 64).to_string(),
        "-ngl".to_string(),
        config.gpu_layers.min(999).to_string(),
        "-b".to_string(),
        config.batch_size.clamp(64, 4096).to_string(),
    ]
}

/// Locates `llama-server` (`llama-server.exe` on Windows) inside NidusByte's managed runtimes dir or PATH.
pub fn locate_llama_server_binary(runtimes_dir: &Path) -> Option<PathBuf> {
    let bin_name = if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    };

    let managed_root = runtimes_dir.join("llama_cpp");
    if let Some(found) = find_file_recursive(&managed_root, bin_name, 0) {
        return Some(found);
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

fn find_file_recursive(dir: &Path, target_name: &str, depth: usize) -> Option<PathBuf> {
    if depth > 4 || !dir.is_dir() {
        return None;
    }
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.eq_ignore_ascii_case(target_name))
                .unwrap_or(false)
        {
            return Some(path);
        }
        if path.is_dir() {
            if let Some(found) = find_file_recursive(&path, target_name, depth + 1) {
                return Some(found);
            }
        }
    }
    None
}

/// Checks `GET http://127.0.0.1:{port}/health`.
pub async fn check_health(http: &Client, port: u16) -> HealthStatus {
    let url = format!("http://{LOOPBACK_HOST}:{port}/health");
    let Ok(resp) = http.get(url).timeout(Duration::from_secs(2)).send().await else {
        return HealthStatus::Unavailable;
    };
    match resp.status() {
        StatusCode::OK => HealthStatus::Ready,
        StatusCode::SERVICE_UNAVAILABLE => HealthStatus::Loading,
        _ => HealthStatus::Unavailable,
    }
}

/// Parses a single SSE `data: ...` line from `llama-server` `/v1/chat/completions` streaming output.
pub fn parse_sse_delta_line(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let payload = trimmed.strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let parsed: serde_json::Value = serde_json::from_str(payload).ok()?;
    parsed
        .get("choices")?
        .get(0)?
        .get("delta")?
        .get("content")?
        .as_str()
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

/// Streams chat completion deltas from a local loopback `llama-server` instance.
pub async fn stream_chat_completion<F>(
    http: &Client,
    port: u16,
    messages: &[ChatMessage],
    options: &InferenceOptions,
    cancel_flag: &AtomicBool,
    mut on_delta: F,
) -> Result<bool, AppError>
where
    F: FnMut(String),
{
    let url = format!("http://{LOOPBACK_HOST}:{port}/v1/chat/completions");
    let body = json!({
        "messages": messages,
        "stream": true,
        "temperature": options.temperature.unwrap_or(0.7).clamp(0.0, 2.0),
        "top_p": options.top_p.unwrap_or(0.9).clamp(0.05, 1.0),
        "max_tokens": options.max_tokens.unwrap_or(512).clamp(16, 8192),
    });

    let response = http
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|_| AppError {
            code: ErrorCode::NetworkError,
            message: "Unable to connect to the local llama-server instance.".to_string(),
            retryable: true,
            details: None,
        })?;

    if !response.status().is_success() {
        return Err(AppError {
            code: ErrorCode::InternalError,
            message: format!(
                "Local llama-server returned HTTP {}.",
                response.status().as_u16()
            ),
            retryable: response.status().is_server_error(),
            details: None,
        });
    }

    let mut buffer = String::new();
    let mut stream = response.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            return Ok(true);
        }
        let chunk = chunk_res.map_err(|_| AppError {
            code: ErrorCode::NetworkError,
            message: "Stream interrupted while reading tokens from local runtime.".to_string(),
            retryable: false,
            details: None,
        })?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(newline_pos) = buffer.find('\n') {
            let line = buffer[..newline_pos].to_string();
            buffer.drain(..=newline_pos);
            if let Some(delta) = parse_sse_delta_line(&line) {
                on_delta(delta);
            }
        }
    }

    if !buffer.trim().is_empty() {
        if let Some(delta) = parse_sse_delta_line(&buffer) {
            on_delta(delta);
        }
    }

    Ok(cancel_flag.load(Ordering::SeqCst))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::RuntimeProfile;

    #[test]
    fn args_strictly_bind_loopback_and_never_wildcard() {
        let cfg = RuntimeConfig {
            profile: RuntimeProfile::Balanced,
            context_size: 4096,
            threads: 6,
            gpu_layers: 0,
            batch_size: 512,
        };
        let args = build_llama_server_args(Path::new("/models/demo.gguf"), 18473, &cfg);
        assert!(args.windows(2).any(|w| w == ["--host", "127.0.0.1"]));
        assert!(!args.iter().any(|a| a.contains("0.0.0.0")));
        assert!(args.windows(2).any(|w| w == ["-m", "/models/demo.gguf"]));
        assert!(args.windows(2).any(|w| w == ["--port", "18473"]));
    }

    #[test]
    fn parses_sse_token_deltas_and_ignores_done() {
        let line = r#"data: {"choices":[{"delta":{"content":"Merhaba"}}]}"#;
        assert_eq!(parse_sse_delta_line(line).as_deref(), Some("Merhaba"));
        assert_eq!(parse_sse_delta_line("data: [DONE]"), None);
        assert_eq!(parse_sse_delta_line(": keepalive"), None);
    }
}
