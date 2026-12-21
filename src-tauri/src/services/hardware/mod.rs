use std::path::Path;

use crate::adapters::platform::scan_system_hardware;
use crate::domain::HardwareSnapshot;

/// Performs a live hardware scan targeting the configured models directory (if any).
pub fn perform_hardware_scan(models_dir: Option<&str>) -> HardwareSnapshot {
    let target = models_dir.map(Path::new);
    scan_system_hardware(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Live scan of the machine running the tests: asserts only invariants that hold on any
    /// host (unknown values stay `None`, never a fabricated zero).
    #[test]
    fn live_scan_reports_this_host_without_fabricating_values() {
        let models_dir = tempfile::tempdir().unwrap();
        let target = models_dir.path().to_string_lossy().to_string();
        let snapshot = perform_hardware_scan(Some(&target));

        assert!(!snapshot.id.is_empty());
        assert!(!snapshot.captured_at.is_empty());
        assert!(!snapshot.os.name.is_empty());
        assert_eq!(snapshot.os.arch, std::env::consts::ARCH);
        assert_ne!(snapshot.cpu.logical_cores, Some(0));
        assert_ne!(snapshot.cpu.physical_cores, Some(0));
        assert_ne!(snapshot.memory.total_bytes, Some(0));
        if let (Some(total), Some(available)) =
            (snapshot.memory.total_bytes, snapshot.memory.available_bytes)
        {
            assert!(available <= total);
        }
        for gpu in &snapshot.gpus {
            assert_ne!(gpu.total_vram_bytes, Some(0), "{:?}", gpu.name);
        }
        assert!(snapshot.capabilities.cpu_fallback_available);
        if let (Some(total), Some(available)) = (
            snapshot.target_disk.total_bytes,
            snapshot.target_disk.available_bytes,
        ) {
            assert!(available <= total);
        }
    }

    #[test]
    fn scans_without_a_configured_models_directory() {
        let snapshot = perform_hardware_scan(None);
        assert!(!snapshot.os.name.is_empty());
    }
}
