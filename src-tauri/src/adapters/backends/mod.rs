//! Multi-backend runtime discovery, launch specification, and health probing
//! (`llama.cpp`, Apple Silicon `MLX LM`, and `ONNX Runtime GenAI`).

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};

use crate::adapters::llama_cpp::{
    build_llama_server_args, check_health, detect_llama_server_version, find_mmproj_for_model,
    locate_llama_server_binary, HealthStatus,
};
use crate::domain::{AppError, ArtifactFormat, ErrorCode, RuntimeConfig};

const LOOPBACK_HOST: &str = "127.0.0.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeEngineId {
    LlamaCpp,
    MlxLm,
    OnnxRuntimeGenAi,
}

impl RuntimeEngineId {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::LlamaCpp => "llama_cpp",
            Self::MlxLm => "mlx_lm",
            Self::OnnxRuntimeGenAi => "onnxruntime_genai",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::LlamaCpp => "llama.cpp (llama-server)",
            Self::MlxLm => "MLX LM (Apple Silicon)",
            Self::OnnxRuntimeGenAi => "ONNX Runtime GenAI",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackendHealthStrategy {
    /// `llama-server` exposes `GET /health` (200 = Ready, 503 = Loading).
    LlamaHealth,
    /// OpenAI-compatible servers such as `mlx_lm.server` expose `GET /v1/models`.
    OpenAiModels,
    /// Probes `/health` first, falling back to `/v1/models` when `/health` is absent.
    HealthOrModels,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackendLaunchSpec {
    pub engine_id: RuntimeEngineId,
    pub engine_name: String,
    pub binary: PathBuf,
    pub args: Vec<String>,
    pub health_strategy: BackendHealthStrategy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBackendInfo {
    pub id: String,
    pub name: String,
    pub supported_formats: Vec<ArtifactFormat>,
    pub available: bool,
    pub platform_supported: bool,
    pub binary_path: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub managed_dir: Option<String>,
    pub install_hint: String,
}

fn find_in_path(candidates: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in candidates {
            let full = dir.join(name);
            if full.is_file() {
                return Some(full);
            }
        }
    }
    None
}

fn detect_cli_version(binary: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(binary);
    cmd.args(args);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    combined
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(64).collect())
}

/// Locates `mlx_lm.server` on Apple Silicon macOS (managed runtimes dir, managed venv, or PATH).
pub fn locate_mlx_server_binary(runtimes_dir: &Path) -> Option<PathBuf> {
    if !cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        return None;
    }
    let managed_candidates = [
        runtimes_dir.join("mlx").join("mlx_lm.server"),
        runtimes_dir
            .join("mlx")
            .join("venv")
            .join("bin")
            .join("mlx_lm.server"),
    ];
    for candidate in managed_candidates {
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    find_in_path(&["mlx_lm.server"])
}

/// Locates an ONNX Runtime GenAI OpenAI-compatible server binary in managed runtimes dir or PATH.
pub fn locate_onnx_genai_binary(runtimes_dir: &Path) -> Option<PathBuf> {
    let candidates: &[&str] = if cfg!(windows) {
        &["ort-genai-server.exe", "onnxruntime-genai.exe"]
    } else {
        &["ort-genai-server", "onnxruntime-genai"]
    };
    let managed_dirs = [
        runtimes_dir.join("onnx"),
        runtimes_dir.join("onnx").join("bin"),
        runtimes_dir.join("onnx").join("venv").join("Scripts"),
        runtimes_dir.join("onnx").join("venv").join("bin"),
    ];
    for dir in managed_dirs {
        for name in candidates {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    find_in_path(candidates)
}

/// Builds strictly loopback-bound (`127.0.0.1`) CLI arguments for `mlx_lm.server`.
pub fn build_mlx_server_args(model_dir: &Path, port: u16, config: &RuntimeConfig) -> Vec<String> {
    let mut args = vec![
        "--model".to_string(),
        model_dir.to_string_lossy().to_string(),
        "--host".to_string(),
        LOOPBACK_HOST.to_string(),
        "--port".to_string(),
        port.to_string(),
    ];
    if let Some(ref lora) = config.lora_path {
        let trimmed = lora.trim();
        if !trimmed.is_empty() {
            args.push("--adapter-path".to_string());
            args.push(trimmed.to_string());
        }
    }
    args
}

/// Builds strictly loopback-bound (`127.0.0.1`) CLI arguments for `ort-genai-server` / ONNX Runtime GenAI.
pub fn build_onnx_genai_server_args(
    model_dir: &Path,
    port: u16,
    config: &RuntimeConfig,
) -> Vec<String> {
    vec![
        "--model".to_string(),
        model_dir.to_string_lossy().to_string(),
        "--host".to_string(),
        LOOPBACK_HOST.to_string(),
        "--port".to_string(),
        port.to_string(),
        "--max-length".to_string(),
        config.context_size.to_string(),
    ]
}

/// Resolves the appropriate local backend binary, loopback arguments, and health strategy for a model format.
pub fn resolve_backend_launch_spec(
    runtimes_dir: &Path,
    format: ArtifactFormat,
    model_path: &Path,
    install_dir: &str,
    port: u16,
    config: &mut RuntimeConfig,
) -> Result<BackendLaunchSpec, AppError> {
    match format {
        ArtifactFormat::Gguf => {
            let Some(bin) = locate_llama_server_binary(runtimes_dir) else {
                return Err(AppError {
                    code: ErrorCode::NotFound,
                    message: "llama-server binary was not found in app-data/runtimes/llama_cpp or PATH. Install a verified llama.cpp release binary first.".to_string(),
                    retryable: false,
                    details: None,
                });
            };
            if config.mmproj_path.is_none() {
                if let Some(mmproj) = find_mmproj_for_model(model_path) {
                    config.mmproj_path = Some(mmproj.to_string_lossy().to_string());
                }
            }
            if let Some(ref lora) = config.lora_path {
                let trimmed = lora.trim();
                if !trimmed.is_empty() && !Path::new(trimmed).is_file() {
                    return Err(AppError::invalid_input(format!(
                        "LoRA adapter file not found: {trimmed}"
                    )));
                }
            }
            let args = build_llama_server_args(model_path, port, config);
            Ok(BackendLaunchSpec {
                engine_id: RuntimeEngineId::LlamaCpp,
                engine_name: RuntimeEngineId::LlamaCpp.display_name().to_string(),
                binary: bin,
                args,
                health_strategy: BackendHealthStrategy::LlamaHealth,
            })
        }
        ArtifactFormat::Mlx | ArtifactFormat::Safetensors => {
            let Some(mlx_bin) = locate_mlx_server_binary(runtimes_dir) else {
                return Err(AppError {
                    code: ErrorCode::NotFound,
                    message: format!(
                        "Model format {format:?} requires `mlx_lm.server` (Apple Silicon macOS: `pip install mlx-lm`) or local conversion to GGUF for llama.cpp."
                    ),
                    retryable: false,
                    details: None,
                });
            };
            if let Some(ref lora) = config.lora_path {
                let trimmed = lora.trim();
                if !trimmed.is_empty() && !Path::new(trimmed).exists() {
                    return Err(AppError::invalid_input(format!(
                        "LoRA adapter path not found: {trimmed}"
                    )));
                }
            }
            let model_dir = model_path
                .parent()
                .unwrap_or_else(|| Path::new(install_dir));
            let args = build_mlx_server_args(model_dir, port, config);
            Ok(BackendLaunchSpec {
                engine_id: RuntimeEngineId::MlxLm,
                engine_name: RuntimeEngineId::MlxLm.display_name().to_string(),
                binary: mlx_bin,
                args,
                health_strategy: BackendHealthStrategy::OpenAiModels,
            })
        }
        ArtifactFormat::Onnx => {
            let Some(onnx_bin) = locate_onnx_genai_binary(runtimes_dir) else {
                return Err(AppError {
                    code: ErrorCode::NotFound,
                    message: "ONNX models require an ONNX Runtime GenAI OpenAI-compatible server binary (`ort-genai-server` in app-data/runtimes/onnx or PATH).".to_string(),
                    retryable: false,
                    details: None,
                });
            };
            let model_dir = model_path
                .parent()
                .unwrap_or_else(|| Path::new(install_dir));
            let args = build_onnx_genai_server_args(model_dir, port, config);
            Ok(BackendLaunchSpec {
                engine_id: RuntimeEngineId::OnnxRuntimeGenAi,
                engine_name: RuntimeEngineId::OnnxRuntimeGenAi.display_name().to_string(),
                binary: onnx_bin,
                args,
                health_strategy: BackendHealthStrategy::HealthOrModels,
            })
        }
        ArtifactFormat::Other => Err(AppError::invalid_input(
            "Unsupported model artifact format for local execution.",
        )),
    }
}

/// Checks OpenAI-compatible `/v1/models` endpoint on loopback `127.0.0.1` for readiness.
pub async fn check_openai_models_health(http: &Client, port: u16) -> HealthStatus {
    let url = format!("http://{LOOPBACK_HOST}:{port}/v1/models");
    let Ok(resp) = http.get(url).timeout(Duration::from_secs(2)).send().await else {
        return HealthStatus::Unavailable;
    };
    match resp.status() {
        StatusCode::OK => HealthStatus::Ready,
        StatusCode::SERVICE_UNAVAILABLE => HealthStatus::Loading,
        _ => HealthStatus::Unavailable,
    }
}

/// Dispatches health probing according to the active backend's strategy.
pub async fn check_backend_health(
    http: &Client,
    port: u16,
    strategy: BackendHealthStrategy,
) -> HealthStatus {
    match strategy {
        BackendHealthStrategy::LlamaHealth => check_health(http, port).await,
        BackendHealthStrategy::OpenAiModels => check_openai_models_health(http, port).await,
        BackendHealthStrategy::HealthOrModels => match check_health(http, port).await {
            HealthStatus::Ready => HealthStatus::Ready,
            HealthStatus::Loading => HealthStatus::Loading,
            HealthStatus::Unavailable => check_openai_models_health(http, port).await,
        },
    }
}

/// Detects real locally installed inference backends (never fabricates availability).
pub fn detect_available_backends(runtimes_dir: &Path) -> Vec<RuntimeBackendInfo> {
    let llama_bin = locate_llama_server_binary(runtimes_dir);
    let llama_ver = llama_bin.as_deref().and_then(detect_llama_server_version);
    let mlx_supported = cfg!(all(target_os = "macos", target_arch = "aarch64"));
    let mlx_bin = locate_mlx_server_binary(runtimes_dir);
    let mlx_ver = mlx_bin
        .as_deref()
        .and_then(|p| detect_cli_version(p, &["--version"]));
    let onnx_bin = locate_onnx_genai_binary(runtimes_dir);
    let onnx_ver = onnx_bin
        .as_deref()
        .and_then(|p| detect_cli_version(p, &["--version"]));

    vec![
        RuntimeBackendInfo {
            id: RuntimeEngineId::LlamaCpp.as_str().to_string(),
            name: RuntimeEngineId::LlamaCpp.display_name().to_string(),
            supported_formats: vec![ArtifactFormat::Gguf],
            available: llama_bin.is_some(),
            platform_supported: true,
            binary_path: llama_bin.map(|p| p.to_string_lossy().to_string()),
            version: llama_ver,
            managed_dir: Some(runtimes_dir.join("llama_cpp").to_string_lossy().to_string()),
            install_hint: "Install from AI Engine one-click installer or ggml-org/llama.cpp."
                .to_string(),
        },
        RuntimeBackendInfo {
            id: RuntimeEngineId::MlxLm.as_str().to_string(),
            name: RuntimeEngineId::MlxLm.display_name().to_string(),
            supported_formats: vec![ArtifactFormat::Mlx, ArtifactFormat::Safetensors],
            available: mlx_bin.is_some(),
            platform_supported: mlx_supported,
            binary_path: mlx_bin.map(|p| p.to_string_lossy().to_string()),
            version: mlx_ver,
            managed_dir: Some(runtimes_dir.join("mlx").to_string_lossy().to_string()),
            install_hint: if mlx_supported {
                "pip install mlx-lm".to_string()
            } else {
                "Requires Apple Silicon (macOS arm64).".to_string()
            },
        },
        RuntimeBackendInfo {
            id: RuntimeEngineId::OnnxRuntimeGenAi.as_str().to_string(),
            name: RuntimeEngineId::OnnxRuntimeGenAi.display_name().to_string(),
            supported_formats: vec![ArtifactFormat::Onnx],
            available: onnx_bin.is_some(),
            platform_supported: true,
            binary_path: onnx_bin.map(|p| p.to_string_lossy().to_string()),
            version: onnx_ver,
            managed_dir: Some(runtimes_dir.join("onnx").to_string_lossy().to_string()),
            install_hint: "Place ort-genai-server in managed onnx/ folder or install on PATH."
                .to_string(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::RuntimeProfile;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn sample_config() -> RuntimeConfig {
        RuntimeConfig {
            profile: RuntimeProfile::Balanced,
            context_size: 4096,
            threads: 4,
            gpu_layers: 99,
            batch_size: 512,
            mmproj_path: None,
            lora_path: None,
        }
    }

    #[test]
    fn detects_three_standard_backends_honestly() {
        let tmp = std::env::temp_dir().join("nidusbyte-test-empty-runtimes");
        let backends = detect_available_backends(&tmp);
        assert_eq!(backends.len(), 3);
        assert_eq!(backends[0].id, "llama_cpp");
        assert_eq!(backends[0].supported_formats, vec![ArtifactFormat::Gguf]);
        assert!(backends[0].managed_dir.is_some());
        assert_eq!(backends[1].id, "mlx_lm");
        assert_eq!(
            backends[1].supported_formats,
            vec![ArtifactFormat::Mlx, ArtifactFormat::Safetensors]
        );
        assert_eq!(backends[2].id, "onnxruntime_genai");
        assert_eq!(backends[2].supported_formats, vec![ArtifactFormat::Onnx]);
        if !cfg!(all(target_os = "macos", target_arch = "aarch64")) {
            assert!(!backends[1].platform_supported);
            assert!(!backends[1].available);
        }
    }

    #[test]
    fn mlx_and_onnx_args_strictly_bind_loopback() {
        let mut cfg = sample_config();
        cfg.lora_path = Some("/tmp/adapter".to_string());
        let mlx_args = build_mlx_server_args(Path::new("/models/qwen-mlx"), 11435, &cfg);
        assert!(mlx_args.contains(&"127.0.0.1".to_string()));
        assert!(!mlx_args.contains(&"0.0.0.0".to_string()));
        assert!(mlx_args.contains(&"--adapter-path".to_string()));
        assert!(mlx_args.contains(&"/tmp/adapter".to_string()));

        let onnx_args = build_onnx_genai_server_args(Path::new("/models/phi-onnx"), 11436, &cfg);
        assert!(onnx_args.contains(&"127.0.0.1".to_string()));
        assert!(!onnx_args.contains(&"0.0.0.0".to_string()));
        assert!(onnx_args.contains(&"--max-length".to_string()));
        assert!(onnx_args.contains(&"4096".to_string()));
    }

    #[test]
    fn resolves_onnx_launch_spec_when_managed_binary_exists() {
        let unique = format!(
            "nidusbyte-test-onnx-spec-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique);
        let onnx_dir = root.join("onnx");
        std::fs::create_dir_all(&onnx_dir).unwrap();
        let bin_name = if cfg!(windows) {
            "ort-genai-server.exe"
        } else {
            "ort-genai-server"
        };
        let bin_path = onnx_dir.join(bin_name);
        std::fs::write(&bin_path, b"stub").unwrap();

        let mut cfg = sample_config();
        let spec = resolve_backend_launch_spec(
            &root,
            ArtifactFormat::Onnx,
            Path::new("/models/phi3/model.onnx"),
            "/models/phi3",
            18080,
            &mut cfg,
        )
        .expect("onnx launch spec should resolve");

        assert_eq!(spec.engine_id, RuntimeEngineId::OnnxRuntimeGenAi);
        assert_eq!(spec.binary, bin_path);
        assert_eq!(spec.health_strategy, BackendHealthStrategy::HealthOrModels);
        assert!(spec.args.contains(&"127.0.0.1".to_string()));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn health_or_models_falls_back_to_v1_models_on_loopback() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 1024];
                let n = socket.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let resp = if req.starts_with("GET /v1/models") {
                    "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: 11\r\n\r\n{\"data\":[]}"
                } else {
                    "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
                };
                socket.write_all(resp.as_bytes()).await.unwrap();
                let _ = socket.shutdown().await;
            }
        });

        let http = Client::new();
        let status = check_backend_health(&http, port, BackendHealthStrategy::HealthOrModels).await;
        assert_eq!(status, HealthStatus::Ready);
        let _ = server.await;
    }
}
