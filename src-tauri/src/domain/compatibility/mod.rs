//! Compatibility engine: artifact grouping, hard gates, memory estimates, scoring, and
//! installation plans (`PROJECT_SPEC.md` §7). Post-install GGUF planning and the hardware
//! intelligence summary live in [`installed`].

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::domain::{
    AccelerationBackend, ArtifactFormat, CatalogArtifactFile, Confidence, HardwareSnapshot,
};

const GIB: u64 = 1024 * 1024 * 1024;
const MIB: u64 = 1024 * 1024;
const MIN_OS_RESERVE_BYTES: u64 = 2 * GIB;
/// Left free on every GPU.
const GPU_RESERVE_BYTES: u64 = 512 * MIB;
const RUNTIME_OVERHEAD_BYTES: u64 = 384 * MIB;
const DISK_STAGING_OVERHEAD_MIN: u64 = 512 * MIB;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeProfile {
    Eco,
    #[default]
    Balanced,
    Performance,
}

impl RuntimeProfile {
    pub fn default_context_tokens(self) -> u32 {
        match self {
            RuntimeProfile::Eco => 2048,
            RuntimeProfile::Balanced => 4096,
            RuntimeProfile::Performance => 8192,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CompatibilityStatus {
    Optimal,
    Compatible,
    Limited,
    Unverified,
    Incompatible,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExecutionMode {
    GpuOffload,
    Hybrid,
    CpuOnly,
    Insufficient,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactGroup {
    pub group_id: String,
    pub display_name: String,
    pub format: ArtifactFormat,
    pub quantization: Option<String>,
    pub files: Vec<CatalogArtifactFile>,
    pub total_bytes: Option<u64>,
    pub expected_shards: Option<u32>,
    pub is_complete: bool,
    pub installable_in_mvp: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEstimate {
    pub weight_bytes: Option<u64>,
    pub kv_cache_bytes: u64,
    pub compute_buffer_bytes: u64,
    pub runtime_overhead_bytes: u64,
    pub estimated_working_set_bytes: Option<u64>,
    #[serde(default)]
    pub system_ram_bytes: Option<u64>,
    #[serde(default)]
    pub os_available_ram_bytes: Option<u64>,
    pub available_ram_budget_bytes: Option<u64>,
    pub available_vram_budget_bytes: Option<u64>,
    #[serde(default)]
    pub estimated_vram_working_set_bytes: Option<u64>,
    #[serde(default)]
    pub estimated_ram_working_set_bytes: Option<u64>,
    #[serde(default)]
    pub remaining_vram_margin_bytes: Option<i64>,
    #[serde(default)]
    pub remaining_ram_margin_bytes: Option<i64>,
    #[serde(default)]
    pub remaining_margin_bytes: Option<i64>,
    pub unified_memory: bool,
    pub context_tokens: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreBreakdown {
    pub resource_fit: u8,
    pub task_fit: u8,
    pub estimated_quality: u8,
    pub performance: u8,
    pub metadata_confidence: u8,
    pub total: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactCompatibility {
    pub group: ArtifactGroup,
    pub status: CompatibilityStatus,
    pub execution_mode: ExecutionMode,
    pub recommended_backend: AccelerationBackend,
    pub recommended_profile: RuntimeProfile,
    pub recommended_context: u32,
    #[serde(default)]
    pub estimated_gpu_offload_pct: Option<u8>,
    #[serde(default)]
    pub max_safe_context_tokens: Option<u32>,
    #[serde(default)]
    pub multi_gpu_tensor_split: bool,
    pub score: Option<ScoreBreakdown>,
    pub memory_estimate: MemoryEstimate,
    pub required_disk_bytes: Option<u64>,
    pub disk_sufficient: Option<bool>,
    pub reasons: Vec<String>,
    pub limitations: Vec<String>,
    pub confidence: Confidence,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibilityReport {
    pub repo_id: String,
    pub snapshot_id: String,
    pub profile: RuntimeProfile,
    pub task: String,
    pub artifacts: Vec<ArtifactCompatibility>,
    pub best_group_id: Option<String>,
    #[serde(default)]
    pub memory_fallback_used: bool,
    #[serde(default)]
    pub memory_warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallationPlan {
    pub plan_id: String,
    pub repo_id: String,
    pub commit_sha: Option<String>,
    pub group_id: String,
    pub files: Vec<CatalogArtifactFile>,
    pub download_bytes: Option<u64>,
    pub required_disk_bytes: Option<u64>,
    pub available_disk_bytes: Option<u64>,
    pub target_path: String,
    pub runtime_name: String,
    pub recommended_backend: AccelerationBackend,
    pub recommended_profile: RuntimeProfile,
    pub recommended_context: u32,
    pub compatibility_status: CompatibilityStatus,
    pub can_proceed: bool,
    pub blocking_reasons: Vec<String>,
}

/// Groups raw repository files into executable artifact groups (merging split GGUF/Safetensors shards and ONNX data pairs).
pub fn group_model_artifacts(files: &[CatalogArtifactFile]) -> Vec<ArtifactGroup> {
    let mut grouped: BTreeMap<String, Vec<CatalogArtifactFile>> = BTreeMap::new();

    for file in files {
        if !matches!(
            file.format,
            ArtifactFormat::Gguf
                | ArtifactFormat::Safetensors
                | ArtifactFormat::Onnx
                | ArtifactFormat::Mlx
        ) {
            continue;
        }
        let key = artifact_group_key(file);
        grouped.entry(key).or_default().push(file.clone());
    }

    let mut result = Vec::new();
    for (group_id, mut group_files) in grouped {
        group_files.sort_by(|a, b| a.path.cmp(&b.path));
        let first = &group_files[0];
        let format = first.format;
        let quantization = first.quantization.clone();
        let expected_shards = group_files.iter().filter_map(|f| f.shard_total).max();

        let is_complete = match expected_shards {
            Some(total) => {
                let unique_indices: std::collections::BTreeSet<u32> = group_files
                    .iter()
                    .filter_map(|f| f.shard_index)
                    .filter(|&i| i >= 1 && i <= total)
                    .collect();
                unique_indices.len() == total as usize
            }
            None => true,
        };

        let all_sizes_known = group_files.iter().all(|f| f.size_bytes.is_some());
        let total_bytes = if all_sizes_known {
            Some(
                group_files
                    .iter()
                    .filter_map(|f| f.size_bytes)
                    .fold(0u64, u64::saturating_add),
            )
        } else {
            None
        };

        let installable_in_mvp = group_files.iter().all(|f| f.installable_in_mvp)
            && matches!(
                format,
                ArtifactFormat::Gguf
                    | ArtifactFormat::Safetensors
                    | ArtifactFormat::Onnx
                    | ArtifactFormat::Mlx
            );

        let display_name = if let Some(ref q) = quantization {
            if let Some(total) = expected_shards {
                format!("{q} ({total} shards)")
            } else {
                q.clone()
            }
        } else {
            let base = first
                .path
                .rsplit('/')
                .next()
                .unwrap_or(&first.path)
                .to_string();
            if let Some(total) = expected_shards {
                format!("{base} ({total} shards)")
            } else {
                base
            }
        };

        result.push(ArtifactGroup {
            group_id,
            display_name,
            format,
            quantization,
            files: group_files,
            total_bytes,
            expected_shards,
            is_complete,
            installable_in_mvp,
        });
    }

    result
}

fn artifact_group_key(file: &CatalogArtifactFile) -> String {
    if matches!(
        file.format,
        ArtifactFormat::Gguf | ArtifactFormat::Safetensors | ArtifactFormat::Mlx
    ) && file.shard_total.is_some()
    {
        let lower = file.path.to_ascii_lowercase();
        let ext = if lower.ends_with(".safetensors") {
            "safetensors"
        } else {
            "gguf"
        };
        if let Some(of_pos) = lower.rfind("-of-") {
            let prefix = &file.path[..of_pos];
            if let Some(idx_pos) = prefix.rfind('-') {
                return format!("{}.{ext}", &prefix[..idx_pos]);
            }
        }
    }
    if file.format == ArtifactFormat::Onnx {
        let lower = file.path.to_ascii_lowercase();
        if lower.ends_with(".onnx_data") {
            let stem_len = file.path.len().saturating_sub(".onnx_data".len());
            return format!("{}.onnx", &file.path[..stem_len]);
        }
    }
    file.path.clone()
}

/// Approximate bits-per-weight (multiplied by 10 for integer math) for common GGUF quantizations.
fn quantization_bpw_x10(quant: Option<&str>) -> u64 {
    let Some(q) = quant else {
        return 50; // ~5.0 bpw neutral default
    };
    let u = q.to_ascii_uppercase();
    if u.starts_with("F32") {
        320
    } else if u.starts_with("F16") || u.starts_with("BF16") {
        160
    } else if u.starts_with("Q8") {
        85
    } else if u.starts_with("Q6") {
        66
    } else if u.starts_with("Q5") {
        57
    } else if u.starts_with("Q4_K_M") || u.starts_with("Q4_K_S") || u.starts_with("IQ4") {
        48
    } else if u.starts_with("Q4") {
        45
    } else if u.starts_with("Q3") {
        35
    } else if u.starts_with("Q2") || u.starts_with("IQ2") {
        26
    } else {
        50
    }
}

/// Quantization-aware KV cache + compute buffer estimate scaled by inferred parameter count and context tokens.
fn estimate_kv_and_compute_bytes(
    weight_bytes: Option<u64>,
    quantization: Option<&str>,
    context_tokens: u32,
) -> (u64, u64) {
    let ctx_scale = (u64::from(context_tokens) / 2048).max(1);
    let bpw_x10 = quantization_bpw_x10(quantization);

    // Infer approximate parameter count in billions: params_b ≈ (weight_bytes * 8 * 10) / (bpw_x10 * 1e9)
    let inferred_params_b = weight_bytes
        .map(|w| {
            let bits_x10 = u128::from(w) * 80;
            let denom = u128::from(bpw_x10) * 1_000_000_000u128;
            (bits_x10 / denom.max(1)).clamp(1, 200) as u64
        })
        .unwrap_or(7);

    // GQA-aware conservative heuristic (~32 MiB per 1B params per 2k ctx, bounded 64..1024 MiB/2k)
    let kv_per_2k_mib = (inferred_params_b * 32).clamp(64, 1024);
    let kv_cache_bytes = kv_per_2k_mib * MIB * ctx_scale;
    let weight_gib = weight_bytes.unwrap_or(4 * GIB) / GIB;
    let compute_buffer_bytes = (256 + (weight_gib.min(32) * 16)) * MIB;
    (kv_cache_bytes, compute_buffer_bytes)
}

/// Computes the highest standard context window that fits within the active memory budget.
fn compute_max_safe_context(
    weight_bytes: u64,
    quantization: Option<&str>,
    memory_budget: u64,
) -> Option<u32> {
    const CANDIDATES: [u32; 6] = [2048, 4096, 8192, 16384, 32768, 65536];
    let mut best = None;
    for ctx in CANDIDATES {
        let (kv, compute) = estimate_kv_and_compute_bytes(Some(weight_bytes), quantization, ctx);
        let ws = weight_bytes
            .saturating_add(kv)
            .saturating_add(compute)
            .saturating_add(RUNTIME_OVERHEAD_BYTES);
        if pct(ws, memory_budget) <= 90 {
            best = Some(ctx);
        } else {
            break;
        }
    }
    best
}

fn required_disk_with_staging(total_bytes: u64) -> u64 {
    let pct_margin = total_bytes / 10;
    total_bytes.saturating_add(pct_margin.max(DISK_STAGING_OVERHEAD_MIN))
}

fn quantization_quality_score(quant: Option<&str>) -> u8 {
    let Some(q) = quant else {
        return 12; // neutral out of 20
    };
    let upper = q.to_ascii_uppercase();
    if upper.starts_with("Q8") || upper == "F16" || upper == "BF16" {
        20
    } else if upper.starts_with("Q6") {
        18
    } else if upper.starts_with("Q5") {
        17
    } else if upper.starts_with("Q4_K_M") || upper.starts_with("IQ4") {
        16
    } else if upper.starts_with("Q4") {
        14
    } else if upper.starts_with("Q3") {
        10
    } else {
        7
    }
}

/// Evaluates all executable artifact groups in a repository against a live HardwareSnapshot.
pub fn evaluate_compatibility(
    repo_id: &str,
    files: &[CatalogArtifactFile],
    snapshot: &HardwareSnapshot,
    profile: RuntimeProfile,
    task: &str,
) -> CompatibilityReport {
    let groups = group_model_artifacts(files);
    let context_tokens = profile.default_context_tokens();

    let mut memory_warnings: Vec<String> = Vec::new();
    let ram_fallback_used =
        snapshot.memory.available_bytes.is_none() && snapshot.memory.total_bytes.is_some();
    if ram_fallback_used {
        memory_warnings.push(
            "Available system RAM could not be measured; falling back to total physical RAM with a conservative OS reserve."
                .to_string(),
        );
    } else if snapshot.memory.available_bytes == Some(0) {
        memory_warnings.push(
            "Available system RAM is critically low (0 GiB reported by OS); safe RAM budget is 0 GiB."
                .to_string(),
        );
    }

    let total_ram = snapshot.memory.total_bytes;
    let avail_ram = snapshot.memory.available_bytes.or(total_ram);
    let mut ram_budget = avail_ram.map(|avail| avail.saturating_sub(ram_reserve_bytes(total_ram)));

    // Apply macOS Memory Pressure & Swap pressure scaling
    if let Some(level) = snapshot.memory.pressure_level.as_deref() {
        match level {
            "critical" => {
                ram_budget = ram_budget.map(|b| (b * 65) / 100);
                memory_warnings.push(
                    "Critical memory pressure detected (macOS Memory Pressure / high swap); safe RAM budget reduced by 35%."
                        .to_string(),
                );
            }
            "warn" => {
                ram_budget = ram_budget.map(|b| (b * 85) / 100);
                memory_warnings.push(
                    "Elevated memory pressure or swap usage detected; safe RAM budget reduced conservatively by 15%."
                        .to_string(),
                );
            }
            _ => {}
        }
    }

    if let (Some(swap_total), Some(swap_used)) = (
        snapshot.memory.swap_total_bytes,
        snapshot.memory.swap_used_bytes,
    ) {
        if swap_total > 0 && swap_used >= 2 * GIB && swap_used.saturating_mul(2) >= swap_total {
            memory_warnings.push(format!(
                "High swap usage detected ({:.1} GiB / {:.1} GiB); model loading may be slower or trigger paging.",
                swap_used as f64 / GIB as f64,
                swap_total as f64 / GIB as f64
            ));
        }
    }

    // Unified memory must never be double-counted with discrete VRAM.
    // Only flag VRAM fallback when the primary GPU (highest VRAM capacity) lacks
    // live available VRAM; secondary/integrated adapters (e.g. Win32_VideoController iGPUs)
    // should not trigger a false-positive fallback warning when a discrete GPU is measured live.
    let primary_gpu_with_vram = if snapshot.memory.is_unified_memory {
        None
    } else {
        snapshot
            .gpus
            .iter()
            .filter(|g| g.available_vram_bytes.or(g.total_vram_bytes).is_some())
            .max_by_key(|g| {
                (
                    g.total_vram_bytes.or(g.available_vram_bytes).unwrap_or(0),
                    g.available_vram_bytes.is_some(),
                )
            })
    };
    let vram_fallback_used = primary_gpu_with_vram
        .map(|g| g.available_vram_bytes.is_none() && g.total_vram_bytes.is_some())
        .unwrap_or(false);
    if vram_fallback_used {
        memory_warnings.push(
            "Available GPU VRAM could not be measured; falling back to total GPU VRAM for estimation."
                .to_string(),
        );
    }
    let memory_fallback_used = ram_fallback_used || vram_fallback_used;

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
    let primary_vram_budget = discrete_vrams.iter().copied().max();
    let total_vram_budget = if discrete_vrams.is_empty() {
        None
    } else {
        Some(
            discrete_vrams
                .iter()
                .copied()
                .fold(0u64, u64::saturating_add),
        )
    };
    let discrete_gpu_count = discrete_vrams.len();

    let mut evaluated: Vec<ArtifactCompatibility> = groups
        .into_iter()
        .map(|group| {
            evaluate_single_group(
                group,
                snapshot,
                profile,
                context_tokens,
                ram_budget,
                primary_vram_budget,
                total_vram_budget,
                discrete_gpu_count,
            )
        })
        .collect();

    // Sort: Optimal -> Compatible -> Limited -> Unverified -> Incompatible, then by total score desc.
    evaluated.sort_by(|a, b| {
        a.status.cmp(&b.status).then_with(|| {
            let sa = a.score.as_ref().map(|s| s.total).unwrap_or(0);
            let sb = b.score.as_ref().map(|s| s.total).unwrap_or(0);
            sb.cmp(&sa)
        })
    });

    let best_group_id = evaluated
        .iter()
        .find(|item| {
            matches!(
                item.status,
                CompatibilityStatus::Optimal
                    | CompatibilityStatus::Compatible
                    | CompatibilityStatus::Limited
            )
        })
        .map(|item| item.group.group_id.clone());

    CompatibilityReport {
        repo_id: repo_id.to_string(),
        snapshot_id: snapshot.id.clone(),
        profile,
        task: task.to_string(),
        artifacts: evaluated,
        best_group_id,
        memory_fallback_used,
        memory_warnings,
    }
}

#[allow(clippy::too_many_arguments)]
fn evaluate_single_group(
    group: ArtifactGroup,
    snapshot: &HardwareSnapshot,
    profile: RuntimeProfile,
    context_tokens: u32,
    ram_budget: Option<u64>,
    primary_vram_budget: Option<u64>,
    vram_budget: Option<u64>,
    discrete_gpu_count: usize,
) -> ArtifactCompatibility {
    let mut reasons = Vec::new();
    let mut limitations = Vec::new();

    let (kv_cache_bytes, compute_buffer_bytes) = estimate_kv_and_compute_bytes(
        group.total_bytes,
        group.quantization.as_deref(),
        context_tokens,
    );
    let working_set = group.total_bytes.map(|w| {
        w.saturating_add(kv_cache_bytes)
            .saturating_add(compute_buffer_bytes)
            .saturating_add(RUNTIME_OVERHEAD_BYTES)
    });

    let required_disk_bytes = group.total_bytes.map(required_disk_with_staging);
    let disk_sufficient = match (required_disk_bytes, snapshot.target_disk.available_bytes) {
        (Some(req), Some(avail)) => Some(avail >= req),
        _ => None,
    };

    let effective_budget = match (vram_budget, ram_budget) {
        (Some(v), Some(r)) => Some(v.max(r)),
        (Some(v), None) => Some(v),
        (None, Some(r)) => Some(r),
        (None, None) => None,
    };
    let remaining_margin_bytes = match (effective_budget, working_set) {
        (Some(budget), Some(need)) => Some(budget as i64 - need as i64),
        _ => None,
    };

    let mut memory_estimate = MemoryEstimate {
        weight_bytes: group.total_bytes,
        kv_cache_bytes,
        compute_buffer_bytes,
        runtime_overhead_bytes: RUNTIME_OVERHEAD_BYTES,
        estimated_working_set_bytes: working_set,
        system_ram_bytes: snapshot.memory.total_bytes,
        os_available_ram_bytes: snapshot.memory.available_bytes,
        available_ram_budget_bytes: ram_budget,
        available_vram_budget_bytes: vram_budget,
        estimated_vram_working_set_bytes: None,
        estimated_ram_working_set_bytes: working_set,
        remaining_vram_margin_bytes: None,
        remaining_ram_margin_bytes: match (ram_budget, working_set) {
            (Some(r), Some(need)) => Some(r as i64 - need as i64),
            _ => None,
        },
        remaining_margin_bytes,
        unified_memory: snapshot.memory.is_unified_memory,
        context_tokens,
    };

    // Hard Gate 1: Format / role support
    if !group.installable_in_mvp {
        limitations.push(
            "Artifact role (e.g. auxiliary projector or unsupported file type) cannot be installed standalone."
                .to_string(),
        );
        return ArtifactCompatibility {
            group,
            status: CompatibilityStatus::Incompatible,
            execution_mode: ExecutionMode::Insufficient,
            recommended_backend: AccelerationBackend::Cpu,
            recommended_profile: profile,
            recommended_context: context_tokens,
            estimated_gpu_offload_pct: None,
            max_safe_context_tokens: None,
            multi_gpu_tensor_split: false,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: Confidence::High,
        };
    }

    // Hard Gate 1b: Apple Silicon requirement for MLX format
    if group.format == ArtifactFormat::Mlx && !snapshot.memory.is_unified_memory {
        limitations.push(
            "MLX models require Apple Silicon unified memory (macOS) and cannot run on this hardware."
                .to_string(),
        );
        return ArtifactCompatibility {
            group,
            status: CompatibilityStatus::Incompatible,
            execution_mode: ExecutionMode::Insufficient,
            recommended_backend: AccelerationBackend::Cpu,
            recommended_profile: profile,
            recommended_context: context_tokens,
            estimated_gpu_offload_pct: None,
            max_safe_context_tokens: None,
            multi_gpu_tensor_split: false,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: Confidence::High,
        };
    }

    // Hard Gate 2: Complete shard set
    if !group.is_complete {
        limitations.push(
            "Split GGUF shard set is incomplete in this repository revision; installation is blocked."
                .to_string(),
        );
        return ArtifactCompatibility {
            group,
            status: CompatibilityStatus::Incompatible,
            execution_mode: ExecutionMode::Insufficient,
            recommended_backend: AccelerationBackend::Cpu,
            recommended_profile: profile,
            recommended_context: context_tokens,
            estimated_gpu_offload_pct: None,
            max_safe_context_tokens: None,
            multi_gpu_tensor_split: false,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: Confidence::High,
        };
    }

    // Hard Gate 3: Disk budget
    if disk_sufficient == Some(false) {
        limitations.push(
            "Insufficient free disk space in the target model directory (including temporary .part staging margin)."
                .to_string(),
        );
        return ArtifactCompatibility {
            group,
            status: CompatibilityStatus::Incompatible,
            execution_mode: ExecutionMode::Insufficient,
            recommended_backend: snapshot.capabilities.recommended_backend,
            recommended_profile: profile,
            recommended_context: context_tokens,
            estimated_gpu_offload_pct: None,
            max_safe_context_tokens: None,
            multi_gpu_tensor_split: false,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: Confidence::High,
        };
    }

    // Missing size or system memory -> Unverified (never guess Optimal)
    let (Some(ws), Some(ram_b)) = (working_set, ram_budget) else {
        limitations.push(
            "Model file size or available system memory is unknown; compatibility cannot be verified."
                .to_string(),
        );
        return ArtifactCompatibility {
            group,
            status: CompatibilityStatus::Unverified,
            execution_mode: ExecutionMode::CpuOnly,
            recommended_backend: snapshot.capabilities.recommended_backend,
            recommended_profile: RuntimeProfile::Eco,
            recommended_context: RuntimeProfile::Eco.default_context_tokens(),
            estimated_gpu_offload_pct: None,
            max_safe_context_tokens: None,
            multi_gpu_tensor_split: false,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: Confidence::Low,
        };
    };

    // Unified memory (Apple Silicon) vs Discrete GPU vs CPU-only
    let (status, execution_mode, backend, resource_score, perf_score, rec_profile, rec_ctx): (
        CompatibilityStatus,
        ExecutionMode,
        AccelerationBackend,
        u8,
        u8,
        RuntimeProfile,
        u32,
    ) = if snapshot.memory.is_unified_memory {
        let ratio = pct(ws, ram_b);
        if ratio <= 75 {
            reasons.push("Fits comfortably within Apple Silicon unified memory budget with Metal acceleration.".to_string());
            (
                CompatibilityStatus::Optimal,
                ExecutionMode::GpuOffload,
                AccelerationBackend::Metal,
                34,
                15,
                profile,
                context_tokens,
            )
        } else if ratio <= 92 {
            reasons.push(
                "Fits within unified memory using Metal, with tighter memory headroom.".to_string(),
            );
            limitations.push(
                "Consider Eco profile or lower context if other heavy apps are open.".to_string(),
            );
            (
                CompatibilityStatus::Limited,
                ExecutionMode::GpuOffload,
                AccelerationBackend::Metal,
                22,
                11,
                RuntimeProfile::Eco,
                2048,
            )
        } else {
            limitations
                .push("Estimated working set exceeds safe unified memory budget.".to_string());
            (
                CompatibilityStatus::Incompatible,
                ExecutionMode::Insufficient,
                AccelerationBackend::Metal,
                0,
                0,
                RuntimeProfile::Eco,
                2048,
            )
        }
    } else if let Some(vram_b) = vram_budget {
        let vram_ratio = pct(ws, vram_b);
        let ram_ratio = pct(ws, ram_b);
        let gpu_backend = snapshot.capabilities.recommended_backend;

        if vram_ratio <= 85 {
            reasons.push(format!(
                "Fits fully in dedicated GPU VRAM ({gpu_backend:?}) with comfortable headroom."
            ));
            (
                CompatibilityStatus::Optimal,
                ExecutionMode::GpuOffload,
                gpu_backend,
                35,
                15,
                profile,
                context_tokens,
            )
        } else if ram_ratio <= 85 && vram_b >= 2 * GIB {
            reasons.push("Supported via hybrid GPU + system RAM offload.".to_string());
            limitations.push(
                "Partial CPU offload will reduce generation throughput compared to full VRAM fit."
                    .to_string(),
            );
            (
                CompatibilityStatus::Compatible,
                ExecutionMode::Hybrid,
                gpu_backend,
                26,
                10,
                profile,
                context_tokens,
            )
        } else if ram_ratio <= 95 {
            reasons.push("Can run with reduced context and heavy CPU offload.".to_string());
            limitations.push(
                "Memory headroom is tight (85–95% of safe budget); lower context recommended."
                    .to_string(),
            );
            (
                CompatibilityStatus::Limited,
                ExecutionMode::Hybrid,
                gpu_backend,
                16,
                7,
                RuntimeProfile::Eco,
                2048,
            )
        } else {
            limitations.push(
                "Estimated working set exceeds available VRAM and safe system RAM budget."
                    .to_string(),
            );
            (
                CompatibilityStatus::Incompatible,
                ExecutionMode::Insufficient,
                gpu_backend,
                0,
                0,
                RuntimeProfile::Eco,
                2048,
            )
        }
    } else {
        // CPU-only path
        let ram_ratio = pct(ws, ram_b);
        if ram_ratio <= 75 {
            reasons.push("Fits comfortably in system RAM for CPU execution.".to_string());
            limitations
                .push("No dedicated GPU detected; token generation will run on CPU.".to_string());
            (
                CompatibilityStatus::Compatible,
                ExecutionMode::CpuOnly,
                AccelerationBackend::Cpu,
                27,
                8,
                profile,
                context_tokens,
            )
        } else if ram_ratio <= 92 {
            reasons.push("Can run on CPU with conservative context limits.".to_string());
            limitations.push(
                "High RAM utilization on CPU-only hardware; expect slower responses.".to_string(),
            );
            (
                CompatibilityStatus::Limited,
                ExecutionMode::CpuOnly,
                AccelerationBackend::Cpu,
                17,
                5,
                RuntimeProfile::Eco,
                2048,
            )
        } else {
            limitations.push("Estimated working set exceeds safe system RAM budget.".to_string());
            (
                CompatibilityStatus::Incompatible,
                ExecutionMode::Insufficient,
                AccelerationBackend::Cpu,
                0,
                0,
                RuntimeProfile::Eco,
                2048,
            )
        }
    };

    let mut multi_gpu_tensor_split = false;
    let estimated_gpu_offload_pct: Option<u8> = if snapshot.memory.is_unified_memory {
        if status == CompatibilityStatus::Incompatible {
            Some(0)
        } else {
            Some(100)
        }
    } else if let Some(vram_b) = vram_budget {
        if ws == 0 || status == CompatibilityStatus::Incompatible {
            Some(0)
        } else if pct(ws, vram_b) <= 85 {
            if discrete_gpu_count > 1 {
                if let Some(p_vram) = primary_vram_budget {
                    if pct(ws, p_vram) > 85 {
                        multi_gpu_tensor_split = true;
                        reasons.push(format!(
                            "Spans {discrete_gpu_count} discrete GPUs via multi-GPU tensor split."
                        ));
                    }
                }
            }
            Some(100)
        } else {
            let offload = vram_b
                .saturating_sub(kv_cache_bytes.min(vram_b / 2))
                .saturating_mul(100)
                / ws.max(1);
            Some(offload.min(95) as u8)
        }
    } else {
        Some(0)
    };

    let active_mem_budget = if snapshot.memory.is_unified_memory {
        ram_b
    } else if let Some(vram_b) = vram_budget {
        if execution_mode == ExecutionMode::GpuOffload {
            vram_b
        } else {
            ram_b
        }
    } else {
        ram_b
    };
    let max_safe_context_tokens = group.total_bytes.and_then(|w| {
        compute_max_safe_context(w, group.quantization.as_deref(), active_mem_budget)
    });

    // Separate RAM and VRAM working-set allocations and headroom by execution mode so GPU offload
    // and hybrid modes never label the total working set as required system RAM.
    if snapshot.memory.is_unified_memory {
        memory_estimate.estimated_vram_working_set_bytes = None;
        memory_estimate.estimated_ram_working_set_bytes = Some(ws);
        memory_estimate.remaining_vram_margin_bytes = None;
        memory_estimate.remaining_ram_margin_bytes = Some(ram_b as i64 - ws as i64);
        memory_estimate.remaining_margin_bytes = memory_estimate.remaining_ram_margin_bytes;
    } else if let Some(vram_b) = vram_budget {
        match execution_mode {
            ExecutionMode::GpuOffload => {
                let host_ram_need = RUNTIME_OVERHEAD_BYTES;
                memory_estimate.estimated_vram_working_set_bytes = Some(ws);
                memory_estimate.estimated_ram_working_set_bytes = Some(host_ram_need);
                memory_estimate.remaining_vram_margin_bytes = Some(vram_b as i64 - ws as i64);
                memory_estimate.remaining_ram_margin_bytes =
                    Some(ram_b as i64 - host_ram_need as i64);
                memory_estimate.remaining_margin_bytes =
                    memory_estimate.remaining_vram_margin_bytes;
            }
            ExecutionMode::Hybrid => {
                let offload_pct = u64::from(estimated_gpu_offload_pct.unwrap_or(0));
                let vram_need = ws
                    .saturating_mul(offload_pct)
                    .saturating_div(100)
                    .min(vram_b);
                let ram_need = ws.saturating_sub(vram_need);
                memory_estimate.estimated_vram_working_set_bytes = Some(vram_need);
                memory_estimate.estimated_ram_working_set_bytes = Some(ram_need);
                memory_estimate.remaining_vram_margin_bytes =
                    Some(vram_b as i64 - vram_need as i64);
                memory_estimate.remaining_ram_margin_bytes = Some(ram_b as i64 - ram_need as i64);
                memory_estimate.remaining_margin_bytes = memory_estimate.remaining_ram_margin_bytes;
            }
            ExecutionMode::CpuOnly => {
                memory_estimate.estimated_vram_working_set_bytes = None;
                memory_estimate.estimated_ram_working_set_bytes = Some(ws);
                memory_estimate.remaining_vram_margin_bytes = None;
                memory_estimate.remaining_ram_margin_bytes = Some(ram_b as i64 - ws as i64);
                memory_estimate.remaining_margin_bytes = memory_estimate.remaining_ram_margin_bytes;
            }
            ExecutionMode::Insufficient => {
                memory_estimate.estimated_vram_working_set_bytes = Some(ws);
                memory_estimate.estimated_ram_working_set_bytes = Some(ws);
                memory_estimate.remaining_vram_margin_bytes = Some(vram_b as i64 - ws as i64);
                memory_estimate.remaining_ram_margin_bytes = Some(ram_b as i64 - ws as i64);
                memory_estimate.remaining_margin_bytes = Some(vram_b.max(ram_b) as i64 - ws as i64);
            }
        }
    } else {
        memory_estimate.estimated_vram_working_set_bytes = None;
        memory_estimate.estimated_ram_working_set_bytes = Some(ws);
        memory_estimate.remaining_vram_margin_bytes = None;
        memory_estimate.remaining_ram_margin_bytes = Some(ram_b as i64 - ws as i64);
        memory_estimate.remaining_margin_bytes = memory_estimate.remaining_ram_margin_bytes;
    }

    if status == CompatibilityStatus::Incompatible {
        return ArtifactCompatibility {
            group,
            status,
            execution_mode,
            recommended_backend: backend,
            recommended_profile: rec_profile,
            recommended_context: rec_ctx,
            estimated_gpu_offload_pct,
            max_safe_context_tokens,
            multi_gpu_tensor_split,
            score: None,
            memory_estimate,
            required_disk_bytes,
            disk_sufficient,
            reasons,
            limitations,
            confidence: snapshot.confidence,
        };
    }

    match group.format {
        ArtifactFormat::Gguf => {
            if let Some(ref q) = group.quantization {
                reasons.push(format!(
                    "GGUF quantization {q} selected for local llama.cpp execution."
                ));
            }
        }
        ArtifactFormat::Mlx => {
            reasons.push(
                "MLX format matched to Apple Silicon unified memory (requires mlx-lm backend)."
                    .to_string(),
            );
        }
        ArtifactFormat::Onnx => {
            reasons.push(
                "ONNX GenAI format ready for download (requires ONNX Runtime GenAI backend to execute)."
                    .to_string(),
            );
        }
        ArtifactFormat::Safetensors => {
            reasons.push(
                "Safetensors weights ready for download (run via mlx-lm on macOS or convert to GGUF for llama.cpp)."
                    .to_string(),
            );
        }
        ArtifactFormat::Other => {}
    }
    if disk_sufficient == Some(true) {
        reasons.push("Sufficient free disk space verified for download and staging.".to_string());
    }

    let task_fit: u8 = 22; // text chat/instruct MVP baseline (out of 25)
    let estimated_quality = quantization_quality_score(group.quantization.as_deref());
    let metadata_confidence: u8 = match snapshot.confidence {
        Confidence::High => 5,
        Confidence::Medium => 3,
        Confidence::Low => 1,
    };
    let total = resource_score
        .saturating_add(task_fit)
        .saturating_add(estimated_quality)
        .saturating_add(perf_score)
        .saturating_add(metadata_confidence)
        .min(100);

    ArtifactCompatibility {
        group,
        status,
        execution_mode,
        recommended_backend: backend,
        recommended_profile: rec_profile,
        recommended_context: rec_ctx,
        estimated_gpu_offload_pct,
        max_safe_context_tokens,
        multi_gpu_tensor_split,
        score: Some(ScoreBreakdown {
            resource_fit: resource_score,
            task_fit,
            estimated_quality,
            performance: perf_score,
            metadata_confidence,
            total,
        }),
        memory_estimate,
        required_disk_bytes,
        disk_sufficient,
        reasons,
        limitations,
        confidence: snapshot.confidence,
    }
}

/// Main memory left to the system and other programs.
fn ram_reserve_bytes(total_ram: Option<u64>) -> u64 {
    total_ram.map_or(MIN_OS_RESERVE_BYTES, |total| {
        (total / 7).max(MIN_OS_RESERVE_BYTES)
    })
}

fn pct(used: u64, budget: u64) -> u64 {
    if budget == 0 {
        return u64::MAX;
    }
    used.saturating_mul(100) / budget
}

/// Builds a transparent installation plan for a chosen artifact group.
pub fn build_installation_plan(
    repo_id: &str,
    commit_sha: Option<String>,
    artifact: &ArtifactCompatibility,
    snapshot: &HardwareSnapshot,
) -> InstallationPlan {
    let mut blocking_reasons = Vec::new();

    if artifact.status == CompatibilityStatus::Incompatible {
        blocking_reasons.extend(artifact.limitations.clone());
    }
    if !artifact.group.is_complete {
        blocking_reasons.push("Missing GGUF shards in selected artifact group.".to_string());
    }
    if artifact.disk_sufficient == Some(false) {
        blocking_reasons.push("Insufficient free disk space at target path.".to_string());
    }

    let can_proceed = blocking_reasons.is_empty();

    let runtime_name = match artifact.group.format {
        ArtifactFormat::Gguf => "llama.cpp (llama-server)",
        ArtifactFormat::Mlx => "mlx-lm (Apple Silicon)",
        ArtifactFormat::Onnx => "ONNX Runtime GenAI",
        ArtifactFormat::Safetensors => "Safetensors (mlx-lm / GGUF convert)",
        ArtifactFormat::Other => "Unsupported",
    };

    InstallationPlan {
        plan_id: format!(
            "plan-{}-{}",
            repo_id.replace('/', "_"),
            artifact.group.group_id
        ),
        repo_id: repo_id.to_string(),
        commit_sha,
        group_id: artifact.group.group_id.clone(),
        files: artifact.group.files.clone(),
        download_bytes: artifact.group.total_bytes,
        required_disk_bytes: artifact.required_disk_bytes,
        available_disk_bytes: snapshot.target_disk.available_bytes,
        target_path: snapshot.target_disk.target_path.clone(),
        runtime_name: runtime_name.to_string(),
        recommended_backend: artifact.recommended_backend,
        recommended_profile: artifact.recommended_profile,
        recommended_context: artifact.recommended_context,
        compatibility_status: artifact.status,
        can_proceed,
        blocking_reasons,
    }
}

mod budget;
mod installed;

pub use budget::*;
pub use installed::*;

#[cfg(test)]
mod tests;
