//! Hardware scanning commands and the shared cached-snapshot helper.

use super::*;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareUpdatedEvent {
    pub seq: u64,
    pub snapshot: HardwareSnapshot,
}

/// Maximum age (seconds) for reusing a cached `HardwareSnapshot` before re-scanning live RAM/VRAM.
pub(super) const HARDWARE_SNAPSHOT_TTL_SECS: u64 = 30;

/// Scans local hardware (CPU, GPU, RAM/VRAM, target disk) and emits `hardware.updated`.
#[tauri::command(async)]
pub fn hardware_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    force: Option<bool>,
) -> Result<HardwareSnapshot, AppError> {
    let force_scan = force.unwrap_or(false);

    if !force_scan {
        let cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(snapshot) = cached.clone() {
            if !is_snapshot_stale(&snapshot.captured_at, HARDWARE_SNAPSHOT_TTL_SECS) {
                return Ok(snapshot);
            }
        }
    }

    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.models_dir.clone()
    };

    let snapshot = perform_hardware_scan(models_dir.as_deref());

    {
        let mut cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        *cached = Some(snapshot.clone());
    }

    let seq = state.hardware_event_seq.fetch_add(1, Ordering::Relaxed) + 1;
    let _ = app.emit(
        "hardware:updated",
        HardwareUpdatedEvent {
            seq,
            snapshot: snapshot.clone(),
        },
    );

    Ok(snapshot)
}

pub(super) fn get_or_scan_hardware(
    state: &State<'_, AppState>,
) -> Result<HardwareSnapshot, AppError> {
    {
        let cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        if let Some(snapshot) = cached.clone() {
            if !is_snapshot_stale(&snapshot.captured_at, HARDWARE_SNAPSHOT_TTL_SECS) {
                return Ok(snapshot);
            }
        }
    }

    let models_dir = {
        let settings = state
            .settings
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        settings.models_dir.clone()
    };
    let snapshot = perform_hardware_scan(models_dir.as_deref());
    {
        let mut cached = state
            .last_hardware_snapshot
            .lock()
            .map_err(|_| AppError::state_lock_failed())?;
        *cached = Some(snapshot.clone());
    }
    Ok(snapshot)
}

/// Returns a structured Hardware Intelligence summary derived from the real OS hardware scan.
#[tauri::command(async)]
pub fn hardware_intelligence(
    state: State<'_, AppState>,
) -> Result<crate::domain::compatibility::HardwareIntelligenceSummary, AppError> {
    let snapshot = get_or_scan_hardware(&state)?;
    Ok(crate::domain::compatibility::summarize_hardware_intelligence(&snapshot))
}
