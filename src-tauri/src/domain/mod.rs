pub mod catalog;
pub mod compatibility;
pub mod error;
pub mod hardware;
pub mod models;

pub use catalog::{
    ArtifactFormat, CatalogArtifactFile, CatalogModelDetails, CatalogModelSummary,
    CatalogSearchFilters, CatalogSearchRequest, CatalogSearchResponse, CatalogSort, HfTokenStatus,
};
pub use compatibility::{
    ArtifactCompatibility, ArtifactGroup, CompatibilityReport, CompatibilityStatus, ExecutionMode,
    InstallationPlan, MemoryEstimate, RuntimeProfile, ScoreBreakdown,
};
pub use error::{AppError, ErrorCode};
pub use hardware::{
    AccelerationBackend, Confidence, CpuInfo, DiskInfo, GpuInfo, GpuVendor, HardwareCapabilities,
    HardwareSnapshot, MemoryInfo, OsInfo,
};
pub use models::{AppInfo, InstalledModelSummary, Language, Settings, SettingsPatch, ThemeMode};
