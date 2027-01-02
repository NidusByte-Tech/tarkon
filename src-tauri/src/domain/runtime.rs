use serde::{Deserialize, Serialize};

use crate::domain::compatibility::{MemoryNeed, MemoryShortage};
use crate::domain::{AccelerationBackend, HardwareSnapshot, RuntimeProfile};

/// One place for a running model (ADR-0007). Each slot has its own process, state and error.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ModelSlot {
    /// The main model: Playground, widget, LAN page and Local API.
    Chat,
    /// Another chat model, to compare it or to offer it through the Local API.
    Second,
    /// Turns text into vectors.
    Embedding,
}

impl ModelSlot {
    pub const ALL: [ModelSlot; 3] = [ModelSlot::Chat, ModelSlot::Second, ModelSlot::Embedding];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedModel {
    pub slot: ModelSlot,
    pub model_id: String,
    pub need_bytes: u64,
}

/// Why a model was not started, and which ones could be stopped to make room.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsufficientMemoryDetails {
    pub shortage: MemoryShortage,
    pub loaded_models: Vec<LoadedModel>,
}

/// What happens in one slot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotStatus {
    pub slot: ModelSlot,
    pub state: RuntimeState,
    pub active_model_id: Option<String>,
    pub active_engine_id: Option<String>,
    pub active_engine_name: Option<String>,
    pub port: Option<u16>,
    pub backend: AccelerationBackend,
    pub config: Option<RuntimeConfig>,
    /// Estimated when the model was started.
    pub need: Option<MemoryNeed>,
    pub last_error: Option<String>,
    pub oom_detected: bool,
    pub suggested_fallback: Option<String>,
    pub preflight_memory_warning: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeState {
    NotInstalled,
    Ready,
    Starting,
    Loading,
    Running,
    Stopping,
    Stopped,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeConfig {
    pub profile: RuntimeProfile,
    pub context_size: u32,
    pub threads: u32,
    pub gpu_layers: u32,
    pub batch_size: u32,
    #[serde(default)]
    pub mmproj_path: Option<String>,
    #[serde(default)]
    pub lora_path: Option<String>,
}

/// The engine, and the main model in the `chat` slot. `slots` describes all of them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatusSnapshot {
    pub state: RuntimeState,
    pub active_model_id: Option<String>,
    #[serde(default)]
    pub active_engine_id: Option<String>,
    #[serde(default)]
    pub active_engine_name: Option<String>,
    pub port: Option<u16>,
    pub backend: AccelerationBackend,
    pub binary_path: Option<String>,
    #[serde(default)]
    pub binary_version: Option<String>,
    #[serde(default)]
    pub managed_runtime_dir: Option<String>,
    pub config: Option<RuntimeConfig>,
    pub last_error: Option<String>,
    pub oom_detected: bool,
    pub suggested_fallback: Option<String>,
    #[serde(default)]
    pub preflight_memory_warning: Option<String>,
    /// In the order of [`ModelSlot::ALL`].
    #[serde(default)]
    pub slots: Vec<SlotStatus>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub images: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceOptions {
    pub temperature: Option<f32>,
    pub top_p: Option<f32>,
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub enable_thinking: Option<bool>,
}

impl Default for InferenceOptions {
    fn default() -> Self {
        Self {
            temperature: Some(0.7),
            top_p: Some(0.9),
            max_tokens: Some(1024),
            enable_thinking: Some(false),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceStartResult {
    pub request_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceDeltaEvent {
    pub seq: u64,
    pub request_id: String,
    pub delta: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceDoneEvent {
    pub seq: u64,
    pub request_id: String,
    pub cancelled: bool,
    pub error: Option<String>,
}

/// Computes a conservative, hardware-aware default `RuntimeConfig` for a given profile.
/// Never forces model maximum context automatically.
pub fn build_auto_config(
    snapshot: Option<&HardwareSnapshot>,
    profile: RuntimeProfile,
    force_cpu: bool,
) -> RuntimeConfig {
    let physical_cores = snapshot
        .and_then(|s| s.cpu.physical_cores.or(s.cpu.logical_cores))
        .unwrap_or(4);

    let threads = match profile {
        RuntimeProfile::Eco => (physical_cores / 2).clamp(2, 6),
        RuntimeProfile::Balanced => physical_cores.saturating_sub(1).clamp(2, 12),
        RuntimeProfile::Performance => physical_cores.clamp(2, 16),
    };

    let has_gpu = !force_cpu
        && snapshot
            .map(|s| !s.gpus.is_empty() || s.memory.is_unified_memory)
            .unwrap_or(false);

    let gpu_layers = if !has_gpu {
        0
    } else {
        match profile {
            RuntimeProfile::Eco => 24,
            RuntimeProfile::Balanced => 99,
            RuntimeProfile::Performance => 99,
        }
    };

    let (context_size, batch_size) = match profile {
        RuntimeProfile::Eco => (2048, 256),
        RuntimeProfile::Balanced => (4096, 512),
        RuntimeProfile::Performance => (8192, 1024),
    };

    RuntimeConfig {
        profile,
        context_size,
        threads,
        gpu_layers,
        batch_size,
        mmproj_path: None,
        lora_path: None,
    }
}

/// Classifies runtime stderr/error text to detect OOM conditions and provide actionable recovery guidance.
pub fn classify_runtime_error(stderr: &str) -> (bool, Option<String>) {
    let lower = stderr.to_ascii_lowercase();
    let is_oom = lower.contains("out of memory")
        || lower.contains("cudamalloc failed")
        || lower.contains("failed to allocate")
        || lower.contains("vk::outofdevicememoryerror")
        || lower.contains("insufficient memory")
        || lower.contains("metal buffer");

    if is_oom {
        (
            true,
            Some(
                "Out of memory detected. Try reducing context size/batch (Eco profile) or retry with CPU fallback (gpuLayers=0)."
                    .to_string(),
            ),
        )
    } else {
        (false, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_config_respects_cpu_fallback_and_conservative_context() {
        let cfg = build_auto_config(None, RuntimeProfile::Balanced, true);
        assert_eq!(cfg.gpu_layers, 0);
        assert_eq!(cfg.context_size, 4096);
        assert!(cfg.threads >= 2);

        let eco = build_auto_config(None, RuntimeProfile::Eco, true);
        assert_eq!(eco.context_size, 2048);
        assert_eq!(eco.batch_size, 256);
    }

    #[test]
    fn detects_oom_patterns_and_suggests_fallback() {
        let (oom, hint) = classify_runtime_error("ggml_cuda_op: cudaMalloc failed: out of memory");
        assert!(oom);
        assert!(hint.unwrap().contains("CPU fallback"));

        let (not_oom, no_hint) = classify_runtime_error("model file not found");
        assert!(!not_oom);
        assert!(no_hint.is_none());
    }
}
