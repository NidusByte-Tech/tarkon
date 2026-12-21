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
    let mut args = vec![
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
    ];
    if let Some(ref mmproj) = config.mmproj_path {
        if !mmproj.trim().is_empty() {
            args.push("--mmproj".to_string());
            args.push(mmproj.clone());
        }
    }
    if let Some(ref lora) = config.lora_path {
        if !lora.trim().is_empty() {
            args.push("--lora".to_string());
            args.push(lora.clone());
        }
    }
    args
}

/// Discovers a companion multimodal projector (`*mmproj*.gguf`) in the same directory as `model_path`.
pub fn find_mmproj_for_model(model_path: &Path) -> Option<PathBuf> {
    let parent = model_path.parent()?;
    let entries = std::fs::read_dir(parent).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() || path == model_path {
            continue;
        }
        let lower = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.to_ascii_lowercase())
            .unwrap_or_default();
        if lower.contains("mmproj") && lower.ends_with(".gguf") {
            return Some(path);
        }
    }
    None
}

/// Converts internal `ChatMessage`s into OpenAI-compatible JSON (supporting multimodal image parts).
pub fn serialize_chat_messages(messages: &[ChatMessage]) -> serde_json::Value {
    let serialized: Vec<serde_json::Value> = messages
        .iter()
        .map(|msg| {
            if msg.images.is_empty() {
                json!({
                    "role": msg.role,
                    "content": msg.content,
                })
            } else {
                let mut parts = Vec::with_capacity(msg.images.len() + 1);
                parts.push(json!({
                    "type": "text",
                    "text": if msg.content.trim().is_empty() { "" } else { msg.content.as_str() },
                }));
                for img in &msg.images {
                    parts.push(json!({
                        "type": "image_url",
                        "image_url": { "url": img },
                    }));
                }
                json!({
                    "role": msg.role,
                    "content": parts,
                })
            }
        })
        .collect();
    serde_json::Value::Array(serialized)
}

/// Locates `llama-server` (`llama-server.exe` on Windows) inside Tarkon's managed runtimes dir,
/// system PATH, or well-known package manager directories (WinGet, Scoop, Homebrew, etc.).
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

    // Check well-known package manager install locations directly so newly installed
    // binaries (e.g. `winget install ggml.llamacpp` or `brew install llama.cpp`) are
    // discovered immediately without restarting the running app to refresh PATH.
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let winget_links = PathBuf::from(&local_app_data)
                .join("Microsoft")
                .join("WinGet")
                .join("Links")
                .join(bin_name);
            if winget_links.is_file() {
                return Some(winget_links);
            }

            let winget_packages = PathBuf::from(&local_app_data)
                .join("Microsoft")
                .join("WinGet")
                .join("Packages");
            if let Ok(entries) = std::fs::read_dir(&winget_packages) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                    if name.contains("llama") {
                        if let Some(found) = find_file_recursive(&entry.path(), bin_name, 0) {
                            return Some(found);
                        }
                    }
                }
            }
        }

        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let scoop_shim = PathBuf::from(user_profile)
                .join("scoop")
                .join("shims")
                .join(bin_name);
            if scoop_shim.is_file() {
                return Some(scoop_shim);
            }
        }

        let choco_bin = PathBuf::from(r"C:\ProgramData\chocolatey\bin").join(bin_name);
        if choco_bin.is_file() {
            return Some(choco_bin);
        }
    }

    #[cfg(target_os = "macos")]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
            let candidate = PathBuf::from(dir).join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        for dir in ["/usr/local/bin", "/usr/bin"] {
            let candidate = PathBuf::from(dir).join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let local_bin = PathBuf::from(home)
                .join(".local")
                .join("bin")
                .join(bin_name);
            if local_bin.is_file() {
                return Some(local_bin);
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

/// Reads the version string reported by `llama-server --version` (hidden console on Windows).
pub fn detect_llama_server_version(binary: &Path) -> Option<String> {
    let mut cmd = std::process::Command::new(binary);
    cmd.arg("--version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    combined
        .lines()
        .map(str::trim)
        .find(|line| line.to_ascii_lowercase().contains("version:"))
        .or_else(|| combined.lines().map(str::trim).find(|l| !l.is_empty()))
        .map(|s| s.chars().take(64).collect())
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

/// Extracts `(content, reasoning_content)` from a single SSE `data: ...` line.
pub fn parse_sse_delta_parts(line: &str) -> (Option<String>, Option<String>) {
    let trimmed = line.trim();
    let Some(payload) = trimmed.strip_prefix("data:").map(str::trim) else {
        return (None, None);
    };
    if payload.is_empty() || payload == "[DONE]" {
        return (None, None);
    }
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(payload) else {
        return (None, None);
    };
    let Some(delta) = parsed
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("delta"))
    else {
        return (None, None);
    };

    let content = delta
        .get("content")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let reasoning = delta
        .get("reasoning_content")
        .or_else(|| delta.get("reasoning"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    (content, reasoning)
}

/// Parses a single SSE `data: ...` line from `llama-server` `/v1/chat/completions` streaming output.
pub fn parse_sse_delta_line(line: &str) -> Option<String> {
    let (content, reasoning) = parse_sse_delta_parts(line);
    content.or(reasoning)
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
        "messages": serialize_chat_messages(messages),
        "stream": true,
        "temperature": options.temperature.unwrap_or(0.7).clamp(0.0, 2.0),
        "top_p": options.top_p.unwrap_or(0.9).clamp(0.05, 1.0),
        "max_tokens": options.max_tokens.unwrap_or(1024).clamp(16, 8192),
        "chat_template_kwargs": {
            "enable_thinking": options.enable_thinking.unwrap_or(false)
        }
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
        let status_code = response.status();
        let body_text = response.text().await.unwrap_or_default();
        let message = format_llama_http_error(status_code.as_u16(), &body_text);
        return Err(AppError {
            code: ErrorCode::InternalError,
            message,
            retryable: status_code.is_server_error(),
            details: None,
        });
    }

    let mut buffer = String::new();
    let mut stream = response.bytes_stream();
    let mut in_reasoning = false;

    let mut emit_line = |line: &str| {
        let (content, reasoning) = parse_sse_delta_parts(line);
        if let Some(r) = reasoning {
            if !in_reasoning {
                in_reasoning = true;
                on_delta("<think>\n".to_string());
            }
            on_delta(r);
        }
        if let Some(c) = content {
            if in_reasoning {
                in_reasoning = false;
                on_delta("\n</think>\n\n".to_string());
            }
            on_delta(c);
        }
    };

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
            emit_line(&line);
        }
    }

    if !buffer.trim().is_empty() {
        emit_line(&buffer);
    }
    if in_reasoning {
        on_delta("\n</think>\n".to_string());
    }

    Ok(cancel_flag.load(Ordering::SeqCst))
}

/// Extracts a safe, actionable error message from a non-2xx `llama-server` HTTP response.
pub fn format_llama_http_error(status_code: u16, body: &str) -> String {
    let parsed_msg = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| e.get("message").or(Some(e)))
                .and_then(|m| m.as_str())
                .map(|s| s.trim().to_string())
        })
        .filter(|s| !s.is_empty());

    let detail = parsed_msg.unwrap_or_else(|| body.trim().chars().take(240).collect());
    let lower = detail.to_ascii_lowercase();

    if lower.contains("mmproj")
        || lower.contains("image input is not supported")
        || (lower.contains("image") && lower.contains("not supported"))
    {
        return "Active model does not support image input (missing mmproj vision projector). Load a Vision/Multimodal GGUF model with its companion mmproj file to analyze screenshots.".to_string();
    }

    if detail.is_empty() {
        format!("Local llama-server returned HTTP {status_code}.")
    } else {
        let short: String = detail.chars().take(240).collect();
        format!("Local llama-server returned HTTP {status_code}: {short}")
    }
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
            mmproj_path: Some("/models/mmproj-f16.gguf".to_string()),
            lora_path: Some("/models/custom-lora.gguf".to_string()),
        };
        let args = build_llama_server_args(Path::new("/models/demo.gguf"), 18473, &cfg);
        assert!(args.windows(2).any(|w| w == ["--host", "127.0.0.1"]));
        assert!(!args.iter().any(|a| a.contains("0.0.0.0")));
        assert!(args.windows(2).any(|w| w == ["-m", "/models/demo.gguf"]));
        assert!(args.windows(2).any(|w| w == ["--port", "18473"]));
        assert!(args
            .windows(2)
            .any(|w| w == ["--mmproj", "/models/mmproj-f16.gguf"]));
        assert!(args
            .windows(2)
            .any(|w| w == ["--lora", "/models/custom-lora.gguf"]));
    }

    #[test]
    fn serializes_multimodal_vision_messages_in_openai_format() {
        let msgs = vec![ChatMessage {
            role: "user".to_string(),
            content: "Describe this image".to_string(),
            images: vec!["data:image/png;base64,AAAA".to_string()],
        }];
        let val = serialize_chat_messages(&msgs);
        let content = val[0]["content"].as_array().expect("multimodal array");
        assert_eq!(content.len(), 2);
        assert_eq!(content[0]["type"], "text");
        assert_eq!(content[1]["type"], "image_url");
        assert_eq!(content[1]["image_url"]["url"], "data:image/png;base64,AAAA");

        let image_only = vec![ChatMessage {
            role: "user".to_string(),
            content: "   ".to_string(),
            images: vec!["data:image/png;base64,BBBB".to_string()],
        }];
        let val2 = serialize_chat_messages(&image_only);
        let content2 = val2[0]["content"].as_array().expect("multimodal array");
        assert_eq!(content2.len(), 2);
        assert_eq!(content2[0]["type"], "text");
        assert_eq!(content2[0]["text"], "");
        assert_eq!(content2[1]["type"], "image_url");
    }

    #[test]
    fn formats_llama_server_mmproj_and_generic_http_errors() {
        let mmproj_body = r#"{"error":{"code":500,"message":"image input is not supported - hint: if this is unexpected, you may need to provide the mmproj","type":"server_error"}}"#;
        let msg = format_llama_http_error(500, mmproj_body);
        assert!(msg.contains("mmproj"));
        assert!(msg.contains("Vision/Multimodal"));

        let ctx_body = r#"{"error":{"code":400,"message":"exceed_context_size_error"}}"#;
        let msg2 = format_llama_http_error(400, ctx_body);
        assert_eq!(
            msg2,
            "Local llama-server returned HTTP 400: exceed_context_size_error"
        );
    }

    #[test]
    fn parses_sse_token_deltas_and_ignores_done() {
        let line = r#"data: {"choices":[{"delta":{"content":"Merhaba"}}]}"#;
        assert_eq!(parse_sse_delta_line(line).as_deref(), Some("Merhaba"));
        let reasoning_line = r#"data: {"choices":[{"delta":{"reasoning_content":"Thinking..."}}]}"#;
        assert_eq!(
            parse_sse_delta_parts(reasoning_line),
            (None, Some("Thinking...".to_string()))
        );
        assert_eq!(parse_sse_delta_line("data: [DONE]"), None);
        assert_eq!(parse_sse_delta_line(": keepalive"), None);
    }
}
