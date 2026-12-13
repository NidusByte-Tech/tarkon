//! Multi-backend runtime discovery (llama.cpp, MLX on Apple Silicon, ONNX Runtime GenAI).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::adapters::llama_cpp::locate_llama_server_binary;
use crate::domain::ArtifactFormat;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeBackendInfo {
    pub id: String,
    pub name: String,
    pub supported_formats: Vec<ArtifactFormat>,
    pub available: bool,
    pub platform_supported: bool,
    pub binary_path: Option<String>,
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

/// Locates `mlx_lm.server` on Apple Silicon macOS (managed runtimes dir or PATH).
pub fn locate_mlx_server_binary(runtimes_dir: &Path) -> Option<PathBuf> {
    if !cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        return None;
    }
    let managed = runtimes_dir.join("mlx").join("mlx_lm.server");
    if managed.is_file() {
        return Some(managed);
    }
    find_in_path(&["mlx_lm.server"])
}

/// Locates an ONNX Runtime GenAI executable on PATH or managed runtimes dir.
pub fn locate_onnx_genai_binary(runtimes_dir: &Path) -> Option<PathBuf> {
    let candidates: &[&str] = if cfg!(windows) {
        &["ort-genai-server.exe", "onnxruntime-genai.exe"]
    } else {
        &["ort-genai-server", "onnxruntime-genai"]
    };
    let managed_dir = runtimes_dir.join("onnx");
    for name in candidates {
        let candidate = managed_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    find_in_path(candidates)
}

/// Detects real locally installed inference backends (never fabricates availability).
pub fn detect_available_backends(runtimes_dir: &Path) -> Vec<RuntimeBackendInfo> {
    let llama_bin = locate_llama_server_binary(runtimes_dir);
    let mlx_supported = cfg!(all(target_os = "macos", target_arch = "aarch64"));
    let mlx_bin = locate_mlx_server_binary(runtimes_dir);
    let onnx_bin = locate_onnx_genai_binary(runtimes_dir);

    vec![
        RuntimeBackendInfo {
            id: "llama_cpp".to_string(),
            name: "llama.cpp (llama-server)".to_string(),
            supported_formats: vec![ArtifactFormat::Gguf],
            available: llama_bin.is_some(),
            platform_supported: true,
            binary_path: llama_bin.map(|p| p.to_string_lossy().to_string()),
            install_hint: "Install from Playground one-click installer or ggml-org/llama.cpp."
                .to_string(),
        },
        RuntimeBackendInfo {
            id: "mlx_lm".to_string(),
            name: "MLX LM (Apple Silicon)".to_string(),
            supported_formats: vec![ArtifactFormat::Mlx, ArtifactFormat::Safetensors],
            available: mlx_bin.is_some(),
            platform_supported: mlx_supported,
            binary_path: mlx_bin.map(|p| p.to_string_lossy().to_string()),
            install_hint: if mlx_supported {
                "pip install mlx-lm".to_string()
            } else {
                "Requires Apple Silicon (macOS arm64).".to_string()
            },
        },
        RuntimeBackendInfo {
            id: "onnxruntime_genai".to_string(),
            name: "ONNX Runtime GenAI".to_string(),
            supported_formats: vec![ArtifactFormat::Onnx],
            available: onnx_bin.is_some(),
            platform_supported: true,
            binary_path: onnx_bin.map(|p| p.to_string_lossy().to_string()),
            install_hint: "pip install onnxruntime-genai".to_string(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_three_standard_backends_honestly() {
        let tmp = std::env::temp_dir().join("nidusbyte-test-empty-runtimes");
        let backends = detect_available_backends(&tmp);
        assert_eq!(backends.len(), 3);
        assert_eq!(backends[0].id, "llama_cpp");
        assert_eq!(backends[0].supported_formats, vec![ArtifactFormat::Gguf]);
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
}
