use super::*;
use crate::domain::{
    CpuInfo, DiskInfo, GpuInfo, GpuVendor, HardwareCapabilities, MemoryInfo, OsInfo,
};

fn make_gguf(
    path: &str,
    size: Option<u64>,
    quant: Option<&str>,
    shard: Option<(u32, u32)>,
) -> CatalogArtifactFile {
    CatalogArtifactFile {
        path: path.to_string(),
        size_bytes: size,
        sha256: None,
        format: ArtifactFormat::Gguf,
        quantization: quant.map(ToOwned::to_owned),
        shard_index: shard.map(|s| s.0),
        shard_total: shard.map(|s| s.1),
        installable_in_mvp: true,
    }
}

fn make_snapshot(
    total_ram_gib: u64,
    vram_gib: Option<u64>,
    unified: bool,
    free_disk_gib: u64,
) -> HardwareSnapshot {
    let gpus = if unified {
        vec![GpuInfo {
            name: Some("Apple M3 Pro".to_string()),
            vendor: GpuVendor::Apple,
            driver_version: None,
            backend: AccelerationBackend::Metal,
            total_vram_bytes: None,
            available_vram_bytes: None,
            unified_memory: true,
            source: "test".to_string(),
            confidence: Confidence::High,
        }]
    } else if let Some(vram) = vram_gib {
        vec![GpuInfo {
            name: Some("NVIDIA RTX 4070".to_string()),
            vendor: GpuVendor::Nvidia,
            driver_version: Some("566.36".to_string()),
            backend: AccelerationBackend::Cuda,
            total_vram_bytes: Some(vram * GIB),
            available_vram_bytes: Some(vram * GIB),
            unified_memory: false,
            source: "test".to_string(),
            confidence: Confidence::High,
        }]
    } else {
        vec![]
    };

    let recommended_backend = if unified {
        AccelerationBackend::Metal
    } else if vram_gib.is_some() {
        AccelerationBackend::Cuda
    } else {
        AccelerationBackend::Cpu
    };

    HardwareSnapshot {
        id: "hw-fixture".to_string(),
        captured_at: "2026-12-12T22:00:00Z".to_string(),
        os: OsInfo {
            name: "TestOS".to_string(),
            version: Some("1.0".to_string()),
            arch: "x86_64".to_string(),
        },
        cpu: CpuInfo {
            name: Some("Test CPU".to_string()),
            physical_cores: Some(8),
            logical_cores: Some(16),
            instruction_sets: vec!["AVX2".to_string()],
        },
        memory: MemoryInfo {
            total_bytes: Some(total_ram_gib * GIB),
            available_bytes: Some((total_ram_gib - 2) * GIB),
            is_unified_memory: unified,
            source: "test".to_string(),
            memory_type: None,
            speed_mhz: None,
            manufacturer: None,
            model: None,
            swap_total_bytes: None,
            swap_used_bytes: None,
            pressure_level: None,
        },
        gpus,
        target_disk: DiskInfo {
            target_path: "/models".to_string(),
            mount_point: Some("/".to_string()),
            total_bytes: Some(500 * GIB),
            available_bytes: Some(free_disk_gib * GIB),
            source: "test".to_string(),
            media_type: None,
            model: None,
        },
        capabilities: HardwareCapabilities {
            recommended_backend,
            cpu_fallback_available: true,
            detected_backends: vec![recommended_backend, AccelerationBackend::Cpu],
            notes: vec![],
        },
        confidence: Confidence::High,
    }
}

#[test]
fn groups_complete_and_incomplete_split_gguf_shards() {
    let files = vec![
        make_gguf(
            "m-Q4_K_M-00001-of-00002.gguf",
            Some(2 * GIB),
            Some("Q4_K_M"),
            Some((1, 2)),
        ),
        make_gguf(
            "m-Q4_K_M-00002-of-00002.gguf",
            Some(2 * GIB),
            Some("Q4_K_M"),
            Some((2, 2)),
        ),
        make_gguf(
            "m-Q8_0-00001-of-00003.gguf",
            Some(3 * GIB),
            Some("Q8_0"),
            Some((1, 3)),
        ),
        make_gguf(
            "m-Q8_0-00002-of-00003.gguf",
            Some(3 * GIB),
            Some("Q8_0"),
            Some((2, 3)),
        ),
    ];

    let groups = group_model_artifacts(&files);
    assert_eq!(groups.len(), 2);

    let complete = groups
        .iter()
        .find(|g| g.quantization.as_deref() == Some("Q4_K_M"))
        .unwrap();
    assert!(complete.is_complete);
    assert_eq!(complete.total_bytes, Some(4 * GIB));

    let incomplete = groups
        .iter()
        .find(|g| g.quantization.as_deref() == Some("Q8_0"))
        .unwrap();
    assert!(!incomplete.is_complete);
}

#[test]
fn evaluates_gpu_optimal_and_incomplete_shard_incompatible() {
    let snapshot = make_snapshot(32, Some(12), false, 100);
    let files = vec![
        make_gguf("model-Q4_K_M.gguf", Some(5 * GIB), Some("Q4_K_M"), None),
        make_gguf(
            "broken-Q8_0-00001-of-00002.gguf",
            Some(4 * GIB),
            Some("Q8_0"),
            Some((1, 2)),
        ),
    ];

    let report = evaluate_compatibility(
        "org/model",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );

    assert_eq!(report.artifacts[0].status, CompatibilityStatus::Optimal);
    assert_eq!(
        report.artifacts[0].execution_mode,
        ExecutionMode::GpuOffload
    );
    assert!(report.artifacts[0].score.as_ref().unwrap().total >= 80);
    assert_eq!(
        report.artifacts[1].status,
        CompatibilityStatus::Incompatible
    );
}

#[test]
fn evaluates_apple_silicon_unified_memory_without_double_counting() {
    let snapshot = make_snapshot(24, None, true, 100);
    let files = vec![make_gguf(
        "model-Q4_K_M.gguf",
        Some(10 * GIB),
        Some("Q4_K_M"),
        None,
    )];

    let report = evaluate_compatibility(
        "org/model",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "coding",
    );
    let first = &report.artifacts[0];
    assert_eq!(first.status, CompatibilityStatus::Optimal);
    assert_eq!(first.recommended_backend, AccelerationBackend::Metal);
    assert!(first.memory_estimate.unified_memory);
    assert_eq!(first.memory_estimate.available_vram_budget_bytes, None);
}

#[test]
fn blocks_installation_when_disk_space_is_insufficient() {
    let snapshot = make_snapshot(32, Some(12), false, 3);
    let files = vec![make_gguf(
        "model-Q4_K_M.gguf",
        Some(5 * GIB),
        Some("Q4_K_M"),
        None,
    )];

    let report = evaluate_compatibility(
        "org/model",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    assert_eq!(
        report.artifacts[0].status,
        CompatibilityStatus::Incompatible
    );
    assert_eq!(report.artifacts[0].disk_sufficient, Some(false));

    let plan = build_installation_plan("org/model", None, &report.artifacts[0], &snapshot);
    assert!(!plan.can_proceed);
    assert!(!plan.blocking_reasons.is_empty());
}

#[test]
fn marks_unknown_file_size_as_unverified() {
    let snapshot = make_snapshot(32, Some(12), false, 100);
    let files = vec![make_gguf("model-Q4_K_M.gguf", None, Some("Q4_K_M"), None)];

    let report = evaluate_compatibility(
        "org/model",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    assert_eq!(report.artifacts[0].status, CompatibilityStatus::Unverified);
    assert!(report.artifacts[0].score.is_none());
}

#[test]
fn supports_multi_gpu_tensor_split_and_computes_exact_gguf_kv_cache() {
    let mut snapshot = make_snapshot(64, Some(12), false, 200);
    // Add a second 12 GiB discrete GPU -> 24 GiB combined VRAM
    let second_gpu = snapshot.gpus[0].clone();
    snapshot.gpus.push(second_gpu);

    let files = vec![make_gguf(
        "large-14b-Q4_K_M.gguf",
        Some(14 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let report = evaluate_compatibility(
        "org/large-14b",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    assert_eq!(report.artifacts[0].status, CompatibilityStatus::Optimal);
    assert!(report.artifacts[0].multi_gpu_tensor_split);
    assert_eq!(report.artifacts[0].estimated_gpu_offload_pct, Some(100));
    assert!(report.artifacts[0].max_safe_context_tokens.unwrap_or(0) >= 4096);

    // Exact GGUF KV cache for 32 layers, 8 KV heads, 128 head dim, 4096 ctx, FP16 (2 bytes):
    // 32 * 4096 * 8 * (128 + 128) * 2 = 536,870,912 bytes (512 MiB)
    let dims = GgufArchitectureDims {
        block_count: 32,
        head_count: Some(32),
        head_count_kv: Some(8),
        key_length: Some(128),
        value_length: Some(128),
        embedding_length: Some(4096),
        native_context_length: Some(32768),
    };
    let exact_fp16 = estimate_exact_kv_cache_bytes(&dims, 4096, 2).unwrap();
    let exact_q8 = estimate_exact_kv_cache_bytes(&dims, 4096, 1).unwrap();
    assert_eq!(exact_fp16, 512 * MIB);
    assert_eq!(exact_q8, 256 * MIB);

    let plan = evaluate_installed_gguf_plan(
        "org/large-14b",
        14 * GIB,
        Some("Q4_K_M"),
        &dims,
        &snapshot,
        4096,
        false,
    );
    assert_eq!(plan.recommended_gpu_layers, 32);
    assert_eq!(plan.gpu_offload_pct, 100);
    assert!(plan.multi_gpu_tensor_split);

    let summary = summarize_hardware_intelligence(&snapshot);
    assert!(summary.multi_gpu_detected);
    assert_eq!(summary.discrete_gpu_count, 2);
    assert_eq!(summary.tier, HardwareTier::Workstation);
}

#[test]
fn vram_fallback_ignores_secondary_igpu_when_primary_discrete_gpu_is_measured_live() {
    let mut snapshot = make_snapshot(32, Some(8), false, 200);
    // Simulate Windows Win32_VideoController integrated GPU alongside live-measured NVIDIA GPU.
    snapshot.gpus.push(GpuInfo {
        name: Some("Intel(R) UHD Graphics".to_string()),
        vendor: GpuVendor::Intel,
        driver_version: Some("31.0.101.5186".to_string()),
        backend: AccelerationBackend::Vulkan,
        total_vram_bytes: Some(GIB),
        available_vram_bytes: None,
        unified_memory: false,
        source: "win32-cim".to_string(),
        confidence: Confidence::Medium,
    });

    let files = vec![make_gguf(
        "model-7b-Q4_K_M.gguf",
        Some(4 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let report = evaluate_compatibility(
        "org/model-7b",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    assert!(
        !report.memory_fallback_used,
        "secondary iGPU without live VRAM should not trigger fallback when primary GPU has live VRAM"
    );
}

#[test]
fn vram_fallback_triggers_when_primary_gpu_lacks_live_vram() {
    let mut snapshot = make_snapshot(32, Some(8), false, 200);
    snapshot.gpus[0].available_vram_bytes = None;

    let files = vec![make_gguf(
        "model-7b-Q4_K_M.gguf",
        Some(4 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let report = evaluate_compatibility(
        "org/model-7b",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    assert!(report.memory_fallback_used);
}

#[test]
fn zero_available_ram_does_not_fallback_to_total_and_marks_incompatible() {
    let mut snapshot = make_snapshot(32, None, false, 200);
    snapshot.memory.available_bytes = Some(0);

    let files = vec![make_gguf(
        "model-7b-Q4_K_M.gguf",
        Some(4 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let report = evaluate_compatibility(
        "org/model-7b",
        &files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );

    assert!(
        !report.memory_fallback_used,
        "Some(0) available RAM must not fall back to total_bytes"
    );
    assert!(
        report
            .memory_warnings
            .iter()
            .any(|w| w.contains("0 GiB reported by OS")),
        "expected critical low RAM warning"
    );
    let art = &report.artifacts[0];
    assert_eq!(art.status, CompatibilityStatus::Incompatible);
    assert_eq!(art.memory_estimate.os_available_ram_bytes, Some(0));
    assert_eq!(art.memory_estimate.available_ram_budget_bytes, Some(0));
}

#[test]
fn gpu_offload_and_hybrid_separate_ram_and_vram_budgets() {
    // 32 GiB system RAM, 12 GiB discrete VRAM
    let snapshot = make_snapshot(32, Some(12), false, 200);

    // 4 GiB model -> fits in VRAM (GpuOffload)
    let small_files = vec![make_gguf(
        "model-7b-Q4_K_M.gguf",
        Some(4 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let offload_report = evaluate_compatibility(
        "org/model-7b",
        &small_files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    let offload = &offload_report.artifacts[0];
    assert_eq!(offload.execution_mode, ExecutionMode::GpuOffload);
    assert_eq!(offload.memory_estimate.system_ram_bytes, Some(32 * GIB));
    assert!(offload.memory_estimate.os_available_ram_bytes.is_some());
    assert_eq!(
        offload.memory_estimate.estimated_vram_working_set_bytes,
        offload.memory_estimate.estimated_working_set_bytes
    );
    assert_eq!(
        offload.memory_estimate.estimated_ram_working_set_bytes,
        Some(RUNTIME_OVERHEAD_BYTES),
        "GPU offload should only require host runtime overhead in system RAM, not full working set"
    );
    assert!(offload.memory_estimate.remaining_vram_margin_bytes.unwrap() > 0);
    assert!(offload.memory_estimate.remaining_ram_margin_bytes.unwrap() > 0);

    // 14 GiB model -> exceeds 12 GiB VRAM, runs Hybrid across VRAM + RAM
    let large_files = vec![make_gguf(
        "model-24b-Q4_K_M.gguf",
        Some(14 * GIB),
        Some("Q4_K_M"),
        None,
    )];
    let hybrid_report = evaluate_compatibility(
        "org/model-24b",
        &large_files,
        &snapshot,
        RuntimeProfile::Balanced,
        "general-chat",
    );
    let hybrid = &hybrid_report.artifacts[0];
    assert_eq!(hybrid.execution_mode, ExecutionMode::Hybrid);
    let vram_used = hybrid
        .memory_estimate
        .estimated_vram_working_set_bytes
        .unwrap();
    let ram_used = hybrid
        .memory_estimate
        .estimated_ram_working_set_bytes
        .unwrap();
    let total_ws = hybrid.memory_estimate.estimated_working_set_bytes.unwrap();
    assert!(vram_used > 0 && ram_used > 0);
    assert_eq!(vram_used + ram_used, total_ws);
    assert!(
        ram_used < total_ws,
        "Hybrid mode must not attribute full working set to RAM"
    );
}
