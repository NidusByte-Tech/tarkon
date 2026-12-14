use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GpuVendor {
    Nvidia,
    Amd,
    Intel,
    Apple,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccelerationBackend {
    Metal,
    Cuda,
    Vulkan,
    Rocm,
    Cpu,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsInfo {
    pub name: String,
    pub version: Option<String>,
    pub arch: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CpuInfo {
    pub name: Option<String>,
    pub physical_cores: Option<u32>,
    pub logical_cores: Option<u32>,
    pub instruction_sets: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub total_bytes: Option<u64>,
    pub available_bytes: Option<u64>,
    pub is_unified_memory: bool,
    pub source: String,
    #[serde(default)]
    pub memory_type: Option<String>,
    #[serde(default)]
    pub speed_mhz: Option<u32>,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub swap_total_bytes: Option<u64>,
    #[serde(default)]
    pub swap_used_bytes: Option<u64>,
    #[serde(default)]
    pub pressure_level: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: Option<String>,
    pub vendor: GpuVendor,
    pub driver_version: Option<String>,
    pub backend: AccelerationBackend,
    pub total_vram_bytes: Option<u64>,
    pub available_vram_bytes: Option<u64>,
    pub unified_memory: bool,
    pub source: String,
    pub confidence: Confidence,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub target_path: String,
    pub mount_point: Option<String>,
    pub total_bytes: Option<u64>,
    pub available_bytes: Option<u64>,
    pub source: String,
    #[serde(default)]
    pub media_type: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareCapabilities {
    pub recommended_backend: AccelerationBackend,
    pub cpu_fallback_available: bool,
    pub detected_backends: Vec<AccelerationBackend>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareSnapshot {
    pub id: String,
    pub captured_at: String,
    pub os: OsInfo,
    pub cpu: CpuInfo,
    pub memory: MemoryInfo,
    pub gpus: Vec<GpuInfo>,
    pub target_disk: DiskInfo,
    pub capabilities: HardwareCapabilities,
    pub confidence: Confidence,
}

/// Derives hardware acceleration capabilities conservatively from detected GPUs and OS.
/// Never assumes runtime verification before an actual runtime probe runs in later stages.
pub fn derive_capabilities(os_name: &str, gpus: &[GpuInfo]) -> HardwareCapabilities {
    let mut detected_backends: Vec<AccelerationBackend> = Vec::new();
    let mut notes: Vec<String> = Vec::new();

    for gpu in gpus {
        if !detected_backends.contains(&gpu.backend) {
            detected_backends.push(gpu.backend);
        }
    }

    if !detected_backends.contains(&AccelerationBackend::Cpu) {
        detected_backends.push(AccelerationBackend::Cpu);
    }

    let recommended_backend = if detected_backends.contains(&AccelerationBackend::Metal) {
        AccelerationBackend::Metal
    } else if detected_backends.contains(&AccelerationBackend::Cuda) {
        AccelerationBackend::Cuda
    } else if detected_backends.contains(&AccelerationBackend::Vulkan) {
        AccelerationBackend::Vulkan
    } else if detected_backends.contains(&AccelerationBackend::Rocm) {
        AccelerationBackend::Rocm
    } else {
        AccelerationBackend::Cpu
    };

    if gpus.is_empty() {
        notes.push("No dedicated GPU detected; CPU fallback will be used.".to_string());
    } else {
        notes.push(format!(
            "Hardware probe detected {} GPU(s) on {os_name}; backend execution will be verified by runtime probe in Stage 5.",
            gpus.len()
        ));
    }

    if gpus.iter().any(|g| g.unified_memory) {
        notes.push(
            "Unified memory detected: system RAM and GPU memory share a single physical pool and are not double-counted."
                .to_string(),
        );
    }

    HardwareCapabilities {
        recommended_backend,
        cpu_fallback_available: true,
        detected_backends,
        notes,
    }
}

/// Infers GPU vendor from a device name string.
pub fn classify_gpu_vendor(name: &str) -> GpuVendor {
    let lower = name.to_ascii_lowercase();
    if lower.contains("nvidia")
        || lower.contains("geforce")
        || lower.contains("rtx")
        || lower.contains("gtx")
        || lower.contains("quadro")
        || lower.contains("tesla")
    {
        GpuVendor::Nvidia
    } else if lower.contains("amd")
        || lower.contains("radeon")
        || lower.contains("ryzen")
        || lower.contains("firepro")
    {
        GpuVendor::Amd
    } else if lower.contains("intel")
        || lower.contains("arc ")
        || lower.contains("uhd")
        || lower.contains("iris")
    {
        GpuVendor::Intel
    } else if lower.contains("apple") {
        GpuVendor::Apple
    } else {
        GpuVendor::Unknown
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_fields_serialize_as_null_not_zero() {
        let gpu = GpuInfo {
            name: Some("Integrated Graphics".to_string()),
            vendor: GpuVendor::Intel,
            driver_version: None,
            backend: AccelerationBackend::Vulkan,
            total_vram_bytes: None,
            available_vram_bytes: None,
            unified_memory: false,
            source: "test".to_string(),
            confidence: Confidence::Low,
        };

        let json = serde_json::to_value(&gpu).expect("serialize GpuInfo");
        assert!(json["driverVersion"].is_null());
        assert!(json["totalVramBytes"].is_null());
        assert!(json["availableVramBytes"].is_null());
    }

    #[test]
    fn cpu_only_system_recommends_cpu_fallback() {
        let caps = derive_capabilities("linux", &[]);
        assert_eq!(caps.recommended_backend, AccelerationBackend::Cpu);
        assert!(caps.cpu_fallback_available);
        assert_eq!(caps.detected_backends, vec![AccelerationBackend::Cpu]);
    }

    #[test]
    fn apple_silicon_unified_memory_recommends_metal_and_adds_note() {
        let gpus = vec![GpuInfo {
            name: Some("Apple M3 Pro".to_string()),
            vendor: GpuVendor::Apple,
            driver_version: None,
            backend: AccelerationBackend::Metal,
            total_vram_bytes: None,
            available_vram_bytes: None,
            unified_memory: true,
            source: "system_profiler".to_string(),
            confidence: Confidence::High,
        }];

        let caps = derive_capabilities("macos", &gpus);
        assert_eq!(caps.recommended_backend, AccelerationBackend::Metal);
        assert!(caps.notes.iter().any(|n| n.contains("Unified memory")));
    }

    #[test]
    fn gpu_vendor_classification_handles_major_vendors() {
        assert_eq!(
            classify_gpu_vendor("NVIDIA GeForce RTX 4070"),
            GpuVendor::Nvidia
        );
        assert_eq!(classify_gpu_vendor("AMD Radeon RX 7800 XT"), GpuVendor::Amd);
        assert_eq!(
            classify_gpu_vendor("Intel(R) Arc(TM) A770"),
            GpuVendor::Intel
        );
        assert_eq!(classify_gpu_vendor("Apple M4 Max"), GpuVendor::Apple);
        assert_eq!(classify_gpu_vendor("Virtual Display"), GpuVendor::Unknown);
    }
}
