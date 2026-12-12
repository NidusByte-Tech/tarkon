pub mod error;
pub mod hardware;
pub mod models;

pub use error::{AppError, ErrorCode};
pub use hardware::{
    AccelerationBackend, Confidence, CpuInfo, DiskInfo, GpuInfo, GpuVendor, HardwareCapabilities,
    HardwareSnapshot, MemoryInfo, OsInfo,
};
pub use models::{AppInfo, InstalledModelSummary, Language, Settings, SettingsPatch, ThemeMode};
