use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use sysinfo::{DiskKind, Disks, System};

use crate::domain::compatibility::{GpuMemory, MemoryReading};
use crate::domain::hardware::{classify_gpu_vendor, derive_capabilities};
use crate::domain::{
    AccelerationBackend, Confidence, CpuInfo, DiskInfo, GpuInfo, GpuVendor, HardwareSnapshot,
    MemoryInfo, OsInfo,
};

const MIB_TO_BYTES: u64 = 1024 * 1024;
/// Win32_VideoController.AdapterRAM is a 32-bit uint capped at ~4 GiB (4293918720).
const WIN32_ADAPTER_RAM_CAP: u64 = 4_293_918_720;

/// Formats a UTC timestamp in ISO-8601 format (YYYY-MM-DDTHH:MM:SSZ) without extra crates.
pub fn utc_now_iso8601() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_unix_secs_iso8601(secs)
}

fn format_unix_secs_iso8601(total_secs: u64) -> String {
    let secs_of_day = total_secs % 86_400;
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;

    // Howard Hinnant's civil_from_days algorithm (days since 1970-01-01)
    let z = (total_secs / 86_400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(month <= 2);

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

/// Parses an ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`) back into Unix epoch seconds.
pub fn parse_iso8601_utc_secs(ts: &str) -> Option<u64> {
    let bytes = ts.as_bytes();
    if bytes.len() != 20
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
        || bytes[19] != b'Z'
    {
        return None;
    }

    let year: i64 = ts[0..4].parse().ok()?;
    let month: u32 = ts[5..7].parse().ok()?;
    let day: u32 = ts[8..10].parse().ok()?;
    let hour: u64 = ts[11..13].parse().ok()?;
    let minute: u64 = ts[14..16].parse().ok()?;
    let second: u64 = ts[17..19].parse().ok()?;

    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }

    // Howard Hinnant's days_from_civil algorithm (inverse of civil_from_days)
    let y = year - i64::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = u64::from(month);
    let d = u64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe as i64 - 719_468;
    if days < 0 {
        return None;
    }

    Some((days as u64) * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Returns `true` if `captured_at` is unparseable or older than `max_age_secs` relative to `now_secs`.
pub fn is_timestamp_stale_at(captured_at: &str, now_secs: u64, max_age_secs: u64) -> bool {
    match parse_iso8601_utc_secs(captured_at) {
        Some(captured_secs) => now_secs.saturating_sub(captured_secs) >= max_age_secs,
        None => true,
    }
}

/// Returns `true` if `captured_at` is older than `max_age_secs` relative to current system time.
pub fn is_snapshot_stale(captured_at: &str, max_age_secs: u64) -> bool {
    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    is_timestamp_stale_at(captured_at, now_secs, max_age_secs)
}

/// Normalizes OS memory readings so genuinely exhausted RAM (`available == 0` while `used > 0`)
/// is preserved as `Some(0)` rather than turned into `None` (which would falsely fall back to `total_bytes`).
pub fn normalize_memory_readings(
    total_mem: u64,
    available_mem: u64,
    used_mem: u64,
) -> (Option<u64>, Option<u64>) {
    if total_mem == 0 {
        return (None, None);
    }
    let available = if available_mem > 0 {
        Some(available_mem.min(total_mem))
    } else if used_mem > 0 {
        Some(0)
    } else {
        None
    };
    (Some(total_mem), available)
}

/// Detects runtime CPU instruction sets relevant to local LLM inference.
pub fn detect_cpu_instruction_sets() -> Vec<String> {
    let mut sets = Vec::new();

    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::arch::is_x86_feature_detected!("sse4.2") {
            sets.push("SSE4.2".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx") {
            sets.push("AVX".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx2") {
            sets.push("AVX2".to_string());
        }
        if std::arch::is_x86_feature_detected!("fma") {
            sets.push("FMA".to_string());
        }
        if std::arch::is_x86_feature_detected!("f16c") {
            sets.push("F16C".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx512f") {
            sets.push("AVX-512F".to_string());
        }
    }

    #[cfg(target_arch = "aarch64")]
    {
        if std::arch::is_aarch64_feature_detected!("neon") {
            sets.push("NEON".to_string());
        }
        if std::arch::is_aarch64_feature_detected!("fp16") {
            sets.push("FP16".to_string());
        }
        if std::arch::is_aarch64_feature_detected!("dotprod") {
            sets.push("DOTPROD".to_string());
        }
    }

    sets
}

fn parse_optional_mib_to_bytes(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("[n/a]") || trimmed == "N/A" {
        return None;
    }
    trimmed
        .parse::<u64>()
        .ok()
        .filter(|&v| v > 0)
        .map(|mib| mib.saturating_mul(MIB_TO_BYTES))
}

/// Parses `nvidia-smi --query-gpu=name,driver_version,memory.total,memory.free --format=csv,noheader,nounits`.
pub fn parse_nvidia_smi_csv(stdout: &str) -> Vec<GpuInfo> {
    let mut gpus = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split(',').map(str::trim).collect();
        if parts.len() < 4 {
            continue;
        }

        let name = if parts[0].is_empty() {
            None
        } else {
            Some(parts[0].to_string())
        };
        let driver_version = if parts[1].is_empty() || parts[1].eq_ignore_ascii_case("[n/a]") {
            None
        } else {
            Some(parts[1].to_string())
        };
        let total_vram_bytes = parse_optional_mib_to_bytes(parts[2]);
        // A full card has 0 MiB free. That is a reading, not a missing one.
        let available_vram_bytes = parts[3].parse::<u64>().ok().map(|mib| mib * MIB_TO_BYTES);

        gpus.push(GpuInfo {
            name,
            vendor: GpuVendor::Nvidia,
            driver_version,
            backend: AccelerationBackend::Cuda,
            total_vram_bytes,
            available_vram_bytes,
            unified_memory: false,
            source: "nvidia-smi".to_string(),
            confidence: if total_vram_bytes.is_some() {
                Confidence::High
            } else {
                Confidence::Medium
            },
        });
    }
    gpus
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Win32VideoController {
    name: Option<String>,
    driver_version: Option<String>,
    #[serde(rename = "AdapterRAM")]
    adapter_ram: Option<u64>,
}

/// Parses JSON output from `Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM | ConvertTo-Json -Compress`.
pub fn parse_windows_cim_gpus(stdout: &str) -> Vec<GpuInfo> {
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    let controllers: Vec<Win32VideoController> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else {
        serde_json::from_str::<Win32VideoController>(trimmed)
            .map(|one| vec![one])
            .unwrap_or_default()
    };

    controllers
        .into_iter()
        .filter_map(|ctrl| {
            let name = ctrl
                .name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())?;
            let vendor = classify_gpu_vendor(&name);
            let backend = match vendor {
                GpuVendor::Nvidia => AccelerationBackend::Cuda,
                GpuVendor::Amd | GpuVendor::Intel => AccelerationBackend::Vulkan,
                GpuVendor::Apple => AccelerationBackend::Metal,
                GpuVendor::Unknown => AccelerationBackend::Cpu,
            };

            // Win32_VideoController.AdapterRAM is 32-bit; values at the ~4 GiB ceiling are unreliable.
            let (total_vram_bytes, confidence) = match ctrl.adapter_ram {
                Some(0) | None => (None, Confidence::Low),
                Some(v) if v >= WIN32_ADAPTER_RAM_CAP => (None, Confidence::Low),
                Some(v) => (Some(v), Confidence::Medium),
            };

            Some(GpuInfo {
                name: Some(name),
                vendor,
                driver_version: ctrl
                    .driver_version
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                backend,
                total_vram_bytes,
                available_vram_bytes: None,
                unified_memory: false,
                source: "win32-cim".to_string(),
                confidence,
            })
        })
        .collect()
}

/// Parses JSON output from `system_profiler SPDisplaysDataType -json` on macOS.
pub fn parse_macos_displays_json(stdout: &str, is_apple_silicon: bool) -> Vec<GpuInfo> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(stdout) else {
        return Vec::new();
    };
    let Some(items) = value.get("SPDisplaysDataType").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut gpus = Vec::new();
    for item in items {
        let name = item
            .get("sppci_model")
            .or_else(|| item.get("_name"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        let Some(gpu_name) = name else {
            continue;
        };

        let vendor = classify_gpu_vendor(&gpu_name);
        let unified = is_apple_silicon || vendor == GpuVendor::Apple;
        let backend = if unified || vendor == GpuVendor::Apple {
            AccelerationBackend::Metal
        } else {
            AccelerationBackend::Cpu
        };

        gpus.push(GpuInfo {
            name: Some(gpu_name),
            vendor: if unified { GpuVendor::Apple } else { vendor },
            driver_version: None,
            backend,
            // Apple Silicon unified memory shares system RAM and must never be double-counted.
            total_vram_bytes: None,
            available_vram_bytes: None,
            unified_memory: unified,
            source: "system_profiler".to_string(),
            confidence: if unified {
                Confidence::High
            } else {
                Confidence::Medium
            },
        });
    }
    gpus
}

/// Parses `lspci` output on Linux to detect GPU devices without fabricating VRAM sizes.
pub fn parse_linux_lspci_gpus(stdout: &str) -> Vec<GpuInfo> {
    let mut gpus = Vec::new();
    for line in stdout.lines() {
        let lower = line.to_ascii_lowercase();
        if !(lower.contains("vga compatible controller")
            || lower.contains("3d controller")
            || lower.contains("display controller"))
        {
            continue;
        }
        let name = line
            .split_once(':')
            .and_then(|(_, rest)| rest.split_once(':'))
            .map(|(_, desc)| desc.trim().to_string())
            .filter(|s| !s.is_empty());

        let Some(gpu_name) = name else {
            continue;
        };
        let vendor = classify_gpu_vendor(&gpu_name);
        let backend = match vendor {
            GpuVendor::Nvidia => AccelerationBackend::Cuda,
            GpuVendor::Amd | GpuVendor::Intel => AccelerationBackend::Vulkan,
            GpuVendor::Apple => AccelerationBackend::Metal,
            GpuVendor::Unknown => AccelerationBackend::Cpu,
        };

        gpus.push(GpuInfo {
            name: Some(gpu_name),
            vendor,
            driver_version: None,
            backend,
            total_vram_bytes: None,
            available_vram_bytes: None,
            unified_memory: false,
            source: "lspci".to_string(),
            confidence: Confidence::Low,
        });
    }
    gpus
}

fn run_optional_command(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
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
    String::from_utf8(output.stdout).ok()
}

fn probe_nvidia_smi() -> Vec<GpuInfo> {
    let Some(stdout) = run_optional_command(
        "nvidia-smi",
        &[
            "--query-gpu=name,driver_version,memory.total,memory.free",
            "--format=csv,noheader,nounits",
        ],
    ) else {
        return Vec::new();
    };
    parse_nvidia_smi_csv(&stdout)
}

/// Main memory and GPU memory at this moment, without the rest of a hardware scan.
/// `known_gpus` are those of the last scan. They give the total where nothing reports what is free.
pub fn read_memory(known_gpus: &[GpuInfo]) -> MemoryReading {
    let mut sys = System::new();
    sys.refresh_memory();
    let (total, free) = (sys.total_memory(), sys.available_memory());
    let (swap_total, swap_used) = (sys.total_swap(), sys.used_swap());
    let (ram_total_bytes, ram_free_bytes) =
        normalize_memory_readings(total, free, sys.used_memory());
    let pressure = probe_memory_pressure(total, free, swap_total, swap_used)
        .filter(|level| matches!(level.as_str(), "warn" | "critical"))
        .map(|level| {
            let gib = |bytes: u64| bytes as f64 / (1024 * MIB_TO_BYTES) as f64;
            format!(
                "System memory pressure is {level} (swap {:.1}/{:.1} GiB).",
                gib(swap_used),
                gib(swap_total)
            )
        });

    let unified = has_unified_memory(known_gpus);
    let mut gpus = if unified {
        Vec::new()
    } else {
        probe_nvidia_smi()
    };
    if gpus.is_empty() && !unified {
        gpus = known_gpus.to_vec();
    }
    MemoryReading {
        ram_total_bytes,
        ram_free_bytes,
        unified,
        gpus: gpus
            .iter()
            .map(|gpu| GpuMemory {
                total_bytes: gpu.total_vram_bytes,
                free_bytes: gpu.available_vram_bytes,
            })
            .collect(),
        pressure,
    }
}

fn has_unified_memory(gpus: &[GpuInfo]) -> bool {
    (std::env::consts::OS == "macos" && std::env::consts::ARCH == "aarch64")
        || gpus.iter().any(|gpu| gpu.unified_memory)
}

fn probe_gpus() -> Vec<GpuInfo> {
    let mut gpus = probe_nvidia_smi();

    #[cfg(target_os = "windows")]
    {
        if let Some(stdout) = run_optional_command(
            "powershell",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM | ConvertTo-Json -Compress",
            ],
        ) {
            for gpu in parse_windows_cim_gpus(&stdout) {
                let duplicate_nvidia = gpu.vendor == GpuVendor::Nvidia
                    && gpus.iter().any(|existing| existing.vendor == GpuVendor::Nvidia);
                if !duplicate_nvidia {
                    gpus.push(gpu);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let is_apple_silicon = std::env::consts::ARCH == "aarch64";
        if let Some(stdout) =
            run_optional_command("system_profiler", &["SPDisplaysDataType", "-json"])
        {
            gpus.extend(parse_macos_displays_json(&stdout, is_apple_silicon));
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(stdout) = run_optional_command("lspci", &[]) {
            for gpu in parse_linux_lspci_gpus(&stdout) {
                let duplicate_nvidia = gpu.vendor == GpuVendor::Nvidia
                    && gpus
                        .iter()
                        .any(|existing| existing.vendor == GpuVendor::Nvidia);
                if !duplicate_nvidia {
                    gpus.push(gpu);
                }
            }
        }
    }

    gpus
}

#[derive(Debug, Default)]
struct MemoryHardwareDetails {
    memory_type: Option<String>,
    speed_mhz: Option<u32>,
    manufacturer: Option<String>,
    model: Option<String>,
}

fn clean_hw_string(raw: Option<String>) -> Option<String> {
    let trimmed = raw?.trim().to_string();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower == "unknown"
        || lower == "undefined"
        || lower == "none"
        || lower == "unspecified"
        || lower == "not specified"
        || lower == "to be filled by o.e.m."
        || trimmed.chars().all(|c| c == '0')
    {
        return None;
    }
    Some(trimmed)
}

fn smbios_memory_type_label(code: u32) -> Option<&'static str> {
    match code {
        20 => Some("DDR"),
        21 => Some("DDR2"),
        24 => Some("DDR3"),
        26 => Some("DDR4"),
        27 => Some("LPDDR"),
        28 => Some("LPDDR2"),
        29 => Some("LPDDR3"),
        30 => Some("LPDDR4"),
        34 => Some("DDR5"),
        35 => Some("LPDDR5"),
        _ => None,
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Win32PhysicalMemory {
    manufacturer: Option<String>,
    part_number: Option<String>,
    #[serde(rename = "SMBIOSMemoryType")]
    smbios_memory_type: Option<u32>,
    configured_clock_speed: Option<u32>,
    speed: Option<u32>,
}

/// Parses JSON output from `Get-CimInstance Win32_PhysicalMemory | Select-Object Manufacturer,PartNumber,SMBIOSMemoryType,ConfiguredClockSpeed,Speed | ConvertTo-Json -Compress`.
pub fn parse_windows_cim_memory(
    stdout: &str,
) -> (Option<String>, Option<u32>, Option<String>, Option<String>) {
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return (None, None, None, None);
    }
    let modules: Vec<Win32PhysicalMemory> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else {
        serde_json::from_str::<Win32PhysicalMemory>(trimmed)
            .map(|one| vec![one])
            .unwrap_or_default()
    };

    let mut memory_type: Option<String> = None;
    let mut speed_mhz: Option<u32> = None;
    let mut manufacturer: Option<String> = None;
    let mut model: Option<String> = None;

    for m in modules {
        if memory_type.is_none() {
            memory_type = m
                .smbios_memory_type
                .and_then(smbios_memory_type_label)
                .map(ToOwned::to_owned);
        }
        if speed_mhz.is_none() {
            speed_mhz = m
                .configured_clock_speed
                .filter(|&v| v > 0)
                .or_else(|| m.speed.filter(|&v| v > 0));
        }
        if manufacturer.is_none() {
            manufacturer = clean_hw_string(m.manufacturer);
        }
        if model.is_none() {
            model = clean_hw_string(m.part_number);
        }
    }

    (memory_type, speed_mhz, manufacturer, model)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Win32PhysicalDisk {
    friendly_name: Option<String>,
    media_type: Option<String>,
    bus_type: Option<String>,
    model: Option<String>,
}

/// Parses JSON output from Windows `Get-PhysicalDisk` for the target drive letter.
pub fn parse_windows_cim_disk(stdout: &str) -> (Option<String>, Option<String>) {
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return (None, None);
    }
    let disk: Option<Win32PhysicalDisk> = if trimmed.starts_with('[') {
        serde_json::from_str::<Vec<Win32PhysicalDisk>>(trimmed)
            .ok()
            .and_then(|mut v| {
                if v.is_empty() {
                    None
                } else {
                    Some(v.remove(0))
                }
            })
    } else {
        serde_json::from_str::<Win32PhysicalDisk>(trimmed).ok()
    };

    let Some(d) = disk else {
        return (None, None);
    };

    let bus = clean_hw_string(d.bus_type);
    let media = clean_hw_string(d.media_type);
    let media_type = match (bus.as_deref(), media.as_deref()) {
        (Some(b), Some(m)) if b.eq_ignore_ascii_case("nvme") && m.eq_ignore_ascii_case("ssd") => {
            Some("NVMe SSD".to_string())
        }
        (Some(b), Some(m)) if b.eq_ignore_ascii_case("sata") && m.eq_ignore_ascii_case("ssd") => {
            Some("SATA SSD".to_string())
        }
        (Some(b), None) if b.eq_ignore_ascii_case("nvme") => Some("NVMe SSD".to_string()),
        (_, Some(m)) => Some(m.to_string()),
        _ => None,
    };

    let model = clean_hw_string(d.friendly_name).or_else(|| clean_hw_string(d.model));
    (media_type, model)
}

/// Parses macOS `sysctl -n kern.memorystatus_vm_pressure_level` (1=normal, 2=warn, 4=critical).
pub fn parse_macos_memory_pressure(raw: &str) -> Option<String> {
    match raw.trim() {
        "1" => Some("normal".to_string()),
        "2" => Some("warn".to_string()),
        "4" => Some("critical".to_string()),
        _ => None,
    }
}

/// Evaluates system memory pressure using macOS kernel VM pressure when available,
/// or real swap utilization and free RAM ratio on Windows/Linux.
pub fn probe_memory_pressure(
    total_mem: u64,
    available_mem: u64,
    swap_total: u64,
    swap_used: u64,
) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(stdout) =
            run_optional_command("sysctl", &["-n", "kern.memorystatus_vm_pressure_level"])
        {
            if let Some(level) = parse_macos_memory_pressure(&stdout) {
                return Some(level);
            }
        }
    }

    let swap_ratio = if swap_total > 0 {
        (swap_used as f64) / (swap_total as f64)
    } else {
        0.0
    };
    let free_ratio = if total_mem > 0 {
        (available_mem as f64) / (total_mem as f64)
    } else {
        1.0
    };

    if (swap_total > 0 && swap_ratio >= 0.85) || (total_mem > 0 && free_ratio < 0.10) {
        Some("critical".to_string())
    } else if (swap_total > 0 && swap_ratio >= 0.60) || (total_mem > 0 && free_ratio < 0.20) {
        Some("warn".to_string())
    } else if total_mem > 0 {
        Some("normal".to_string())
    } else {
        None
    }
}

fn probe_memory_details() -> MemoryHardwareDetails {
    #[cfg(target_os = "windows")]
    {
        if let Some(stdout) = run_optional_command(
            "powershell",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-CimInstance Win32_PhysicalMemory | Select-Object Manufacturer,PartNumber,SMBIOSMemoryType,ConfiguredClockSpeed,Speed | ConvertTo-Json -Compress",
            ],
        ) {
            let (memory_type, speed_mhz, manufacturer, model) = parse_windows_cim_memory(&stdout);
            return MemoryHardwareDetails {
                memory_type,
                speed_mhz,
                manufacturer,
                model,
            };
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(stdout) =
            run_optional_command("system_profiler", &["SPMemoryDataType", "-json"])
        {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&stdout) {
                if let Some(arr) = val.get("SPMemoryDataType").and_then(|v| v.as_array()) {
                    for entry in arr {
                        let mem_type = entry
                            .get("dimm_type")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let mfg = entry
                            .get("dimm_manufacturer")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        if mem_type.is_some() || mfg.is_some() {
                            return MemoryHardwareDetails {
                                memory_type: clean_hw_string(mem_type),
                                speed_mhz: None,
                                manufacturer: clean_hw_string(mfg),
                                model: None,
                            };
                        }
                    }
                }
            }
        }
    }

    MemoryHardwareDetails::default()
}

fn probe_windows_disk_details(mount_point: &str) -> (Option<String>, Option<String>) {
    #[cfg(target_os = "windows")]
    {
        let drive_letter = mount_point
            .chars()
            .next()
            .filter(|c| c.is_ascii_alphabetic());
        if let Some(letter) = drive_letter {
            let script = format!(
                "$d = Get-Partition -DriveLetter {letter} -ErrorAction SilentlyContinue | Get-Disk -ErrorAction SilentlyContinue; if ($d) {{ Get-PhysicalDisk | Where-Object DeviceId -eq $d.Number | Select-Object FriendlyName,MediaType,BusType,Model | ConvertTo-Json -Compress }}"
            );
            if let Some(stdout) = run_optional_command(
                "powershell",
                &["-NoProfile", "-NonInteractive", "-Command", &script],
            ) {
                return parse_windows_cim_disk(&stdout);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = mount_point;
    (None, None)
}

fn resolve_target_path(explicit_path: Option<&Path>) -> PathBuf {
    if let Some(path) = explicit_path {
        return path.to_path_buf();
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn probe_target_disk(target_path: &Path) -> DiskInfo {
    let canonical = target_path
        .canonicalize()
        .unwrap_or_else(|_| target_path.to_path_buf());
    let target_str = canonical.to_string_lossy().to_string();
    let normalized_target = target_str.trim_start_matches(r"\\?\").to_lowercase();

    let disks = Disks::new_with_refreshed_list();
    let mut best_match: Option<(usize, String, u64, u64, DiskKind)> = None;

    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        let normalized_mount = mount.to_lowercase();
        if normalized_target.starts_with(&normalized_mount) {
            let match_len = normalized_mount.len();
            if best_match
                .as_ref()
                .map(|(len, _, _, _, _)| match_len > *len)
                .unwrap_or(true)
            {
                best_match = Some((
                    match_len,
                    mount,
                    disk.total_space(),
                    disk.available_space(),
                    disk.kind(),
                ));
            }
        }
    }

    match best_match {
        Some((_, mount, total, avail, kind)) => {
            let sysinfo_kind = match kind {
                DiskKind::SSD => Some("SSD".to_string()),
                DiskKind::HDD => Some("HDD".to_string()),
                DiskKind::Unknown(_) => None,
            };
            let (cim_media, cim_model) = probe_windows_disk_details(&mount);
            DiskInfo {
                target_path: target_str.trim_start_matches(r"\\?\").to_string(),
                mount_point: Some(mount),
                total_bytes: if total > 0 { Some(total) } else { None },
                available_bytes: Some(avail),
                source: if cim_model.is_some() || cim_media.is_some() {
                    "sysinfo+cim".to_string()
                } else {
                    "sysinfo".to_string()
                },
                media_type: cim_media.or(sysinfo_kind),
                model: cim_model,
            }
        }
        None => DiskInfo {
            target_path: target_str.trim_start_matches(r"\\?\").to_string(),
            mount_point: None,
            total_bytes: None,
            available_bytes: None,
            source: "sysinfo".to_string(),
            media_type: None,
            model: None,
        },
    }
}

/// Captures a real, live HardwareSnapshot on the current machine without requiring elevation.
pub fn scan_system_hardware(target_path: Option<&Path>) -> HardwareSnapshot {
    let mut sys = System::new();
    sys.refresh_cpu_all();
    sys.refresh_memory();

    let os_name = System::name().unwrap_or_else(|| std::env::consts::OS.to_string());
    let os_version = System::os_version().or_else(System::long_os_version);
    let arch = std::env::consts::ARCH.to_string();

    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty());
    let physical_cores = sys.physical_core_count().map(|c| c as u32);
    let logical_cores = {
        let count = sys.cpus().len();
        if count > 0 {
            Some(count as u32)
        } else {
            None
        }
    };

    let total_mem = sys.total_memory();
    let available_mem = sys.available_memory();
    let used_mem = sys.used_memory();
    let (total_mem_opt, available_mem_opt) =
        normalize_memory_readings(total_mem, available_mem, used_mem);
    let swap_total = sys.total_swap();
    let swap_used = sys.used_swap();
    let pressure_level = probe_memory_pressure(total_mem, available_mem, swap_total, swap_used);
    let mem_details = probe_memory_details();

    let gpus = probe_gpus();
    let is_unified_memory = has_unified_memory(&gpus);

    let resolved_path = resolve_target_path(target_path);
    let target_disk = probe_target_disk(&resolved_path);
    let capabilities = derive_capabilities(&os_name, &gpus);

    let confidence = if cpu_name.is_some()
        && total_mem > 0
        && target_disk.available_bytes.is_some()
        && (gpus.is_empty() || gpus.iter().any(|g| g.confidence == Confidence::High))
    {
        Confidence::High
    } else if total_mem > 0 {
        Confidence::Medium
    } else {
        Confidence::Low
    };

    let captured_at = utc_now_iso8601();
    let epoch_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    HardwareSnapshot {
        id: format!("hw-{epoch_ms}"),
        captured_at,
        os: OsInfo {
            name: os_name,
            version: os_version,
            arch,
        },
        cpu: CpuInfo {
            name: cpu_name,
            physical_cores,
            logical_cores,
            instruction_sets: detect_cpu_instruction_sets(),
        },
        memory: MemoryInfo {
            total_bytes: total_mem_opt,
            available_bytes: available_mem_opt,
            is_unified_memory,
            source: if mem_details.memory_type.is_some()
                || mem_details.manufacturer.is_some()
                || mem_details.model.is_some()
            {
                "sysinfo+cim".to_string()
            } else {
                "sysinfo".to_string()
            },
            memory_type: mem_details.memory_type,
            speed_mhz: mem_details.speed_mhz,
            manufacturer: mem_details.manufacturer,
            model: mem_details.model,
            swap_total_bytes: if swap_total > 0 {
                Some(swap_total)
            } else {
                None
            },
            swap_used_bytes: if swap_total > 0 {
                Some(swap_used)
            } else {
                None
            },
            pressure_level,
        },
        gpus,
        target_disk,
        capabilities,
        confidence,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_unix_epoch_as_iso8601() {
        assert_eq!(format_unix_secs_iso8601(0), "1970-01-01T00:00:00Z");
        assert_eq!(
            format_unix_secs_iso8601(1_700_000_000),
            "2023-11-14T22:13:20Z"
        );
    }

    #[test]
    fn parses_nvidia_smi_csv_with_valid_and_unknown_vram() {
        let fixture = "\
NVIDIA GeForce RTX 4070, 566.36, 12282, 10840
NVIDIA RTX A2000, 566.36, [N/A], [N/A]
NVIDIA GeForce RTX 5060, 595.79, 8151, 0
";
        let gpus = parse_nvidia_smi_csv(fixture);
        assert_eq!(gpus.len(), 3);
        assert_eq!(gpus[2].available_vram_bytes, Some(0));

        assert_eq!(gpus[0].name.as_deref(), Some("NVIDIA GeForce RTX 4070"));
        assert_eq!(gpus[0].vendor, GpuVendor::Nvidia);
        assert_eq!(gpus[0].backend, AccelerationBackend::Cuda);
        assert_eq!(gpus[0].driver_version.as_deref(), Some("566.36"));
        assert_eq!(gpus[0].total_vram_bytes, Some(12_282 * MIB_TO_BYTES));
        assert_eq!(gpus[0].available_vram_bytes, Some(10_840 * MIB_TO_BYTES));
        assert_eq!(gpus[0].confidence, Confidence::High);

        assert_eq!(gpus[1].total_vram_bytes, None);
        assert_eq!(gpus[1].available_vram_bytes, None);
        assert_eq!(gpus[1].confidence, Confidence::Medium);
    }

    #[test]
    fn parses_windows_cim_gpus_and_flags_4gib_cap_as_unknown() {
        let fixture = r#"[
            {"Name":"AMD Radeon RX 7800 XT","DriverVersion":"32.0.12011.1036","AdapterRAM":4293918720},
            {"Name":"Intel(R) UHD Graphics","DriverVersion":"31.0.101.5186","AdapterRAM":1073741824}
        ]"#;
        let gpus = parse_windows_cim_gpus(fixture);
        assert_eq!(gpus.len(), 2);

        assert_eq!(gpus[0].vendor, GpuVendor::Amd);
        assert_eq!(gpus[0].backend, AccelerationBackend::Vulkan);
        assert_eq!(gpus[0].total_vram_bytes, None);
        assert_eq!(gpus[0].confidence, Confidence::Low);

        assert_eq!(gpus[1].vendor, GpuVendor::Intel);
        assert_eq!(gpus[1].total_vram_bytes, Some(1_073_741_824));
        assert_eq!(gpus[1].confidence, Confidence::Medium);
    }

    #[test]
    fn parses_macos_apple_silicon_without_double_counting_vram() {
        let fixture = r#"{
            "SPDisplaysDataType": [
                {
                    "_name": "Apple M3 Max",
                    "sppci_model": "Apple M3 Max",
                    "sppci_cores": "40"
                }
            ]
        }"#;
        let gpus = parse_macos_displays_json(fixture, true);
        assert_eq!(gpus.len(), 1);
        assert_eq!(gpus[0].vendor, GpuVendor::Apple);
        assert_eq!(gpus[0].backend, AccelerationBackend::Metal);
        assert!(gpus[0].unified_memory);
        assert_eq!(gpus[0].total_vram_bytes, None);
        assert_eq!(gpus[0].confidence, Confidence::High);
    }

    #[test]
    fn parses_linux_lspci_output_without_fabricating_vram() {
        let fixture = "\
00:02.0 VGA compatible controller: Intel Corporation Alder Lake-P Integrated Graphics Controller
01:00.0 3D controller: AMD Radeon RX 6700M
";
        let gpus = parse_linux_lspci_gpus(fixture);
        assert_eq!(gpus.len(), 2);
        assert_eq!(gpus[0].vendor, GpuVendor::Intel);
        assert_eq!(gpus[0].total_vram_bytes, None);
        assert_eq!(gpus[1].vendor, GpuVendor::Amd);
        assert_eq!(gpus[1].backend, AccelerationBackend::Vulkan);
    }

    #[test]
    fn parses_windows_cim_memory_and_disk_details() {
        let mem_json = r#"[
            {"Manufacturer":"Kingston","PartNumber":"KF556C36-16","SMBIOSMemoryType":34,"ConfiguredClockSpeed":5600,"Speed":4800}
        ]"#;
        let (mem_type, speed, mfg, model) = parse_windows_cim_memory(mem_json);
        assert_eq!(mem_type.as_deref(), Some("DDR5"));
        assert_eq!(speed, Some(5600));
        assert_eq!(mfg.as_deref(), Some("Kingston"));
        assert_eq!(model.as_deref(), Some("KF556C36-16"));

        let disk_json = r#"{"FriendlyName":"Samsung SSD 990 PRO 2TB","MediaType":"SSD","BusType":"NVMe","Model":"Samsung SSD 990 PRO 2TB"}"#;
        let (media, disk_model) = parse_windows_cim_disk(disk_json);
        assert_eq!(media.as_deref(), Some("NVMe SSD"));
        assert_eq!(disk_model.as_deref(), Some("Samsung SSD 990 PRO 2TB"));
    }

    #[test]
    fn parses_macos_memory_pressure_levels() {
        assert_eq!(
            parse_macos_memory_pressure("1\n").as_deref(),
            Some("normal")
        );
        assert_eq!(parse_macos_memory_pressure("2").as_deref(), Some("warn"));
        assert_eq!(
            parse_macos_memory_pressure("4").as_deref(),
            Some("critical")
        );
        assert_eq!(parse_macos_memory_pressure("99"), None);
    }

    #[test]
    fn real_device_hardware_scan_succeeds_with_measured_values() {
        let snapshot = scan_system_hardware(None);
        assert!(!snapshot.os.name.is_empty());
        assert!(!snapshot.os.arch.is_empty());
        assert!(snapshot.cpu.logical_cores.unwrap_or(0) > 0);
        assert!(snapshot.memory.total_bytes.unwrap_or(0) > 0);
        assert!(snapshot.capabilities.cpu_fallback_available);
        assert!(!snapshot.captured_at.is_empty());
    }

    #[test]
    fn iso8601_roundtrip_and_staleness_check() {
        let ts = format_unix_secs_iso8601(1_700_000_000);
        assert_eq!(parse_iso8601_utc_secs(&ts), Some(1_700_000_000));
        assert_eq!(parse_iso8601_utc_secs("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso8601_utc_secs("invalid"), None);

        // Fresh (10s old vs 30s TTL)
        assert!(!is_timestamp_stale_at(&ts, 1_700_000_010, 30));
        // Stale (30s old vs 30s TTL)
        assert!(is_timestamp_stale_at(&ts, 1_700_000_030, 30));
        // Unparseable timestamps are always treated as stale
        assert!(is_timestamp_stale_at("not-a-timestamp", 1_700_000_010, 30));
    }

    #[test]
    fn normalize_memory_preserves_zero_available_under_pressure() {
        let gib = 1024 * 1024 * 1024u64;
        // Normal live reading
        assert_eq!(
            normalize_memory_readings(32 * gib, 18 * gib, 14 * gib),
            (Some(32 * gib), Some(18 * gib))
        );
        // Zero available RAM when used_mem > 0 must stay Some(0), NOT None
        assert_eq!(
            normalize_memory_readings(16 * gib, 0, 16 * gib),
            (Some(16 * gib), Some(0))
        );
        // Both available and used are 0 -> unmeasurable -> None (triggers fallback)
        assert_eq!(
            normalize_memory_readings(16 * gib, 0, 0),
            (Some(16 * gib), None)
        );
        // Total is 0 -> completely unmeasurable
        assert_eq!(normalize_memory_readings(0, 0, 0), (None, None));
    }
}
