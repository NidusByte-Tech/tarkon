//! Exact KV-cache planning for installed GGUF models and the hardware intelligence summary.

use super::*;

/// Architecture dimensions extracted from a real GGUF v2/v3 header for exact KV-cache calculation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufArchitectureDims {
    pub block_count: u64,
    pub head_count: Option<u64>,
    pub head_count_kv: Option<u64>,
    pub key_length: Option<u64>,
    pub value_length: Option<u64>,
    pub embedding_length: Option<u64>,
    pub native_context_length: Option<u64>,
}

/// Exact hardware fit & layer-offload plan derived from a real installed GGUF model header.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModelHardwarePlan {
    pub model_id: String,
    pub weight_bytes: u64,
    pub total_layers: u32,
    pub recommended_gpu_layers: u32,
    pub gpu_offload_pct: u8,
    pub exact_kv_cache_bytes: u64,
    pub compute_buffer_bytes: u64,
    pub estimated_working_set_bytes: u64,
    pub requested_context_tokens: u32,
    pub max_safe_context_tokens: Option<u32>,
    pub execution_mode: ExecutionMode,
    pub recommended_backend: AccelerationBackend,
    pub multi_gpu_tensor_split: bool,
    pub kv_cache_quantized: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HardwareTier {
    Entry,
    Standard,
    Workstation,
    Enthusiast,
}

/// High-level hardware intelligence summary derived strictly from measured `HardwareSnapshot` data.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareIntelligenceSummary {
    pub tier: HardwareTier,
    pub effective_vram_bytes: Option<u64>,
    pub total_ram_bytes: Option<u64>,
    pub discrete_gpu_count: u32,
    pub multi_gpu_detected: bool,
    pub unified_memory: bool,
    pub max_recommended_q4_params: String,
    pub recommended_backend: AccelerationBackend,
    pub strengths: Vec<String>,
    pub bottlenecks: Vec<String>,
}

/// Computes exact Transformer KV-cache memory in bytes from GGUF architecture dimensions:
/// `layers * ctx * head_count_kv * (key_dim + value_dim) * bytes_per_elem`.
/// `bytes_per_elem`: 2 for FP16 KV cache, 1 for Q8_0 KV cache.
pub fn estimate_exact_kv_cache_bytes(
    dims: &GgufArchitectureDims,
    context_tokens: u32,
    kv_bytes_per_elem: u64,
) -> Option<u64> {
    if dims.block_count == 0 || context_tokens == 0 {
        return None;
    }
    let kv_heads = dims.head_count_kv.or(dims.head_count)?;
    let inferred_head_dim = match (dims.embedding_length, dims.head_count) {
        (Some(emb), Some(h)) if h > 0 => Some(emb / h),
        _ => None,
    };
    let k_dim = dims.key_length.or(inferred_head_dim)?;
    let v_dim = dims
        .value_length
        .or(dims.key_length)
        .or(inferred_head_dim)?;
    let per_token = dims
        .block_count
        .saturating_mul(kv_heads)
        .saturating_mul(k_dim.saturating_add(v_dim))
        .saturating_mul(kv_bytes_per_elem.max(1));
    Some(per_token.saturating_mul(u64::from(context_tokens)))
}

/// Conversation memory and compute buffer, exact where the dimensions allow it.
pub(super) fn kv_and_compute_bytes(
    weight_bytes: u64,
    quantization: Option<&str>,
    dims: Option<&GgufArchitectureDims>,
    context_tokens: u32,
    kv_bytes_per_elem: u64,
) -> (u64, u64) {
    let (rough_kv, compute) =
        estimate_kv_and_compute_bytes(Some(weight_bytes), quantization, context_tokens);
    let exact_kv = dims
        .and_then(|dims| estimate_exact_kv_cache_bytes(dims, context_tokens, kv_bytes_per_elem));
    (exact_kv.unwrap_or(rough_kv), compute)
}

/// Evaluates an installed GGUF model with real header dimensions against live hardware,
/// computing exact KV cache bytes, exact recommended `--n-gpu-layers`, and max safe context.
pub fn evaluate_installed_gguf_plan(
    model_id: &str,
    weight_bytes: u64,
    quantization: Option<&str>,
    dims: &GgufArchitectureDims,
    snapshot: &HardwareSnapshot,
    requested_context: u32,
    kv_cache_q8: bool,
) -> InstalledModelHardwarePlan {
    let kv_elem_bytes = if kv_cache_q8 { 1 } else { 2 };
    let (exact_kv, compute_buf) = kv_and_compute_bytes(
        weight_bytes,
        quantization,
        Some(dims),
        requested_context,
        kv_elem_bytes,
    );
    let working_set = weight_bytes
        .saturating_add(exact_kv)
        .saturating_add(compute_buf)
        .saturating_add(RUNTIME_OVERHEAD_BYTES);

    let total_ram = snapshot.memory.total_bytes;
    let avail_ram = snapshot.memory.available_bytes.or(total_ram);
    let ram_budget = avail_ram.map(|avail| avail.saturating_sub(ram_reserve_bytes(total_ram)));

    let discrete_vrams: Vec<u64> = if snapshot.memory.is_unified_memory {
        Vec::new()
    } else {
        snapshot
            .gpus
            .iter()
            .filter_map(|g| g.available_vram_bytes.or(g.total_vram_bytes))
            .map(|v| v.saturating_sub(GPU_RESERVE_BYTES))
            .filter(|&v| v > 0)
            .collect()
    };
    let primary_vram = discrete_vrams.iter().copied().max();
    let total_vram = if discrete_vrams.is_empty() {
        None
    } else {
        Some(
            discrete_vrams
                .iter()
                .copied()
                .fold(0u64, u64::saturating_add),
        )
    };

    let total_layers = dims.block_count.min(u64::from(u32::MAX)) as u32;
    let mut multi_gpu_tensor_split = false;

    let (execution_mode, recommended_backend, recommended_gpu_layers, active_budget) =
        if snapshot.memory.is_unified_memory {
            let budget = ram_budget.unwrap_or(0);
            if pct(working_set, budget) <= 92 {
                (
                    ExecutionMode::GpuOffload,
                    AccelerationBackend::Metal,
                    total_layers,
                    budget,
                )
            } else {
                (
                    ExecutionMode::Insufficient,
                    AccelerationBackend::Metal,
                    0,
                    budget,
                )
            }
        } else if let Some(vram_b) = total_vram {
            let backend = snapshot.capabilities.recommended_backend;
            if pct(working_set, vram_b) <= 88 {
                if discrete_vrams.len() > 1 {
                    if let Some(p_vram) = primary_vram {
                        if pct(working_set, p_vram) > 88 {
                            multi_gpu_tensor_split = true;
                        }
                    }
                }
                (ExecutionMode::GpuOffload, backend, total_layers, vram_b)
            } else if let Some(ram_b) = ram_budget {
                if pct(working_set, ram_b) <= 92 {
                    let overhead = exact_kv
                        .min(vram_b / 2)
                        .saturating_add(compute_buf.min(vram_b / 4));
                    let vram_for_weights = vram_b.saturating_sub(overhead);
                    let layers = if weight_bytes > 0 {
                        ((u128::from(vram_for_weights) * u128::from(total_layers))
                            / u128::from(weight_bytes)) as u32
                    } else {
                        0
                    }
                    .min(total_layers.saturating_sub(1));
                    (ExecutionMode::Hybrid, backend, layers, ram_b)
                } else {
                    (ExecutionMode::Insufficient, backend, 0, ram_b)
                }
            } else {
                (ExecutionMode::Insufficient, backend, 0, vram_b)
            }
        } else {
            let budget = ram_budget.unwrap_or(0);
            if pct(working_set, budget) <= 92 {
                (ExecutionMode::CpuOnly, AccelerationBackend::Cpu, 0, budget)
            } else {
                (
                    ExecutionMode::Insufficient,
                    AccelerationBackend::Cpu,
                    0,
                    budget,
                )
            }
        };

    let gpu_offload_pct = if total_layers == 0 {
        0
    } else {
        ((u64::from(recommended_gpu_layers) * 100) / u64::from(total_layers)).min(100) as u8
    };

    // Compute exact max safe context window clamped to model's native context length.
    let native_cap = dims
        .native_context_length
        .map(|c| c.min(u64::from(u32::MAX)) as u32)
        .unwrap_or(65536);
    const CTX_STEPS: [u32; 6] = [2048, 4096, 8192, 16384, 32768, 65536];
    let mut max_safe_ctx = None;
    for ctx in CTX_STEPS {
        if ctx > native_cap {
            break;
        }
        let kv = estimate_exact_kv_cache_bytes(dims, ctx, kv_elem_bytes).unwrap_or_else(|| {
            estimate_kv_and_compute_bytes(Some(weight_bytes), quantization, ctx).0
        });
        let ws = weight_bytes
            .saturating_add(kv)
            .saturating_add(compute_buf)
            .saturating_add(RUNTIME_OVERHEAD_BYTES);
        if pct(ws, active_budget) <= 90 {
            max_safe_ctx = Some(ctx);
        } else {
            break;
        }
    }

    InstalledModelHardwarePlan {
        model_id: model_id.to_string(),
        weight_bytes,
        total_layers,
        recommended_gpu_layers,
        gpu_offload_pct,
        exact_kv_cache_bytes: exact_kv,
        compute_buffer_bytes: compute_buf,
        estimated_working_set_bytes: working_set,
        requested_context_tokens: requested_context,
        max_safe_context_tokens: max_safe_ctx,
        execution_mode,
        recommended_backend,
        multi_gpu_tensor_split,
        kv_cache_quantized: kv_cache_q8,
    }
}

/// Produces an honest hardware intelligence summary derived strictly from measured OS metrics.
pub fn summarize_hardware_intelligence(snapshot: &HardwareSnapshot) -> HardwareIntelligenceSummary {
    let total_ram = snapshot.memory.total_bytes;
    let unified = snapshot.memory.is_unified_memory;

    let discrete_vrams: Vec<u64> = if unified {
        Vec::new()
    } else {
        snapshot
            .gpus
            .iter()
            .filter_map(|g| g.total_vram_bytes.or(g.available_vram_bytes))
            .filter(|&v| v > 0)
            .collect()
    };
    let discrete_gpu_count = discrete_vrams.len() as u32;
    let multi_gpu_detected = discrete_gpu_count > 1;
    let effective_vram_bytes = if unified {
        total_ram
    } else if discrete_vrams.is_empty() {
        None
    } else {
        Some(
            discrete_vrams
                .iter()
                .copied()
                .fold(0u64, u64::saturating_add),
        )
    };

    let accel_gib = effective_vram_bytes.unwrap_or(0) / GIB;
    let ram_gib = total_ram.unwrap_or(0) / GIB;

    let (tier, max_recommended_q4_params) = if accel_gib >= 32 {
        (HardwareTier::Enthusiast, "32B–70B (Q4_K_M)".to_string())
    } else if accel_gib >= 16 {
        (HardwareTier::Workstation, "14B–32B (Q4_K_M)".to_string())
    } else if accel_gib >= 8 || ram_gib >= 16 {
        (HardwareTier::Standard, "7B–12B (Q4_K_M)".to_string())
    } else {
        (HardwareTier::Entry, "1B–4B (Q4_K_M)".to_string())
    };

    let mut strengths = Vec::new();
    let mut bottlenecks = Vec::new();

    if unified {
        strengths.push("Unified memory pool enables zero-copy Metal GPU acceleration.".to_string());
    } else if multi_gpu_detected {
        strengths.push(format!(
            "{discrete_gpu_count} discrete GPUs detected ({accel_gib} GiB combined VRAM) for multi-GPU tensor split."
        ));
    } else if accel_gib >= 8 {
        strengths.push(format!(
            "Dedicated GPU VRAM ({accel_gib} GiB) supports fast hardware-accelerated inference."
        ));
    } else {
        bottlenecks.push(
            "No high-VRAM discrete GPU detected; larger models will rely on CPU or hybrid offload."
                .to_string(),
        );
    }

    if ram_gib > 0 && ram_gib < 16 {
        bottlenecks.push(format!(
            "System RAM ({ram_gib} GiB) limits context size and hybrid CPU offload headroom."
        ));
    } else if ram_gib >= 32 {
        strengths.push(format!(
            "{ram_gib} GiB system RAM provides ample headroom for hybrid offload and long context."
        ));
    }

    if let Some(ref media) = snapshot.target_disk.media_type {
        let lower = media.to_ascii_lowercase();
        if lower.contains("nvme") {
            strengths.push("NVMe SSD target storage enables fast cold model loading.".to_string());
        } else if lower.contains("hdd") {
            bottlenecks.push(
                "HDD target storage may noticeably slow initial GGUF model loading.".to_string(),
            );
        }
    }

    HardwareIntelligenceSummary {
        tier,
        effective_vram_bytes,
        total_ram_bytes: total_ram,
        discrete_gpu_count,
        multi_gpu_detected,
        unified_memory: unified,
        max_recommended_q4_params,
        recommended_backend: snapshot.capabilities.recommended_backend,
        strengths,
        bottlenecks,
    }
}
