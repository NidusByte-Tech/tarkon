use std::path::Path;

use crate::adapters::platform::scan_system_hardware;
use crate::domain::HardwareSnapshot;

/// Performs a live hardware scan targeting the configured models directory (if any).
pub fn perform_hardware_scan(models_dir: Option<&str>) -> HardwareSnapshot {
    let target = models_dir.map(Path::new);
    scan_system_hardware(target)
}
