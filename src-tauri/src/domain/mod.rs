pub mod benchmark;
pub mod catalog;
pub mod compatibility;
pub mod downloads;
pub mod error;
pub mod hardware;
pub mod knowledge;
pub mod models;
pub mod runtime;
pub mod tools;

pub use benchmark::{BenchmarkProgressEvent, BenchmarkResult, BenchmarkRunSample};

pub use catalog::{
    ArtifactFormat, CatalogArtifactFile, CatalogModelDetails, CatalogModelSummary,
    CatalogSearchFilters, CatalogSearchRequest, CatalogSearchResponse, CatalogSort, HfTokenStatus,
};
pub use compatibility::{
    ArtifactCompatibility, ArtifactGroup, CompatibilityReport, CompatibilityStatus, ExecutionMode,
    InstallationPlan, MemoryEstimate, RuntimeProfile, ScoreBreakdown,
};
pub use downloads::{
    DownloadJob, DownloadState, InstalledFileRecord, InstalledModelManifest, ModelProvenance,
};
pub use error::{AppError, ErrorCode};
pub use hardware::{
    AccelerationBackend, Confidence, CpuInfo, DiskInfo, GpuInfo, GpuVendor, HardwareCapabilities,
    HardwareSnapshot, MemoryInfo, OsInfo,
};
pub use models::{AppInfo, InstalledModelSummary, Language, Settings, SettingsPatch, ThemeMode};
pub use runtime::{
    ChatMessage, InferenceDeltaEvent, InferenceDoneEvent, InferenceOptions, InferenceStartResult,
    InsufficientMemoryDetails, LoadedModel, ModelSlot, RuntimeConfig, RuntimeState,
    RuntimeStatusSnapshot, SlotStatus,
};
