export type ErrorCode =
  | "NOT_IMPLEMENTED"
  | "INVALID_INPUT"
  | "STATE_LOCK_FAILED"
  | "OFFLINE_BLOCKED"
  | "INTERNAL_ERROR";

export interface AppError {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  details?: string;
}

export type Language = "tr" | "en";
export type ThemeMode = "dark" | "light" | "system";

export interface Settings {
  schemaVersion: number;
  language: Language;
  theme: ThemeMode;
  offlineMode: boolean;
  modelsDir: string | null;
}

export interface SettingsPatch {
  language?: Language;
  theme?: ThemeMode;
  offlineMode?: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  stage: string;
  platform: string;
  arch: string;
}

export interface InstalledModelSummary {
  id: string;
  repoId: string;
  revision: string;
  quantization: string | null;
  sizeBytes: number;
}

export type Confidence = "high" | "medium" | "low";
export type GpuVendor = "nvidia" | "amd" | "intel" | "apple" | "unknown";
export type AccelerationBackend = "metal" | "cuda" | "vulkan" | "rocm" | "cpu";

export interface OsInfo {
  name: string;
  version: string | null;
  arch: string;
}

export interface CpuInfo {
  name: string | null;
  physicalCores: number | null;
  logicalCores: number | null;
  instructionSets: string[];
}

export interface MemoryInfo {
  totalBytes: number | null;
  availableBytes: number | null;
  isUnifiedMemory: boolean;
  source: string;
}

export interface GpuInfo {
  name: string | null;
  vendor: GpuVendor;
  driverVersion: string | null;
  backend: AccelerationBackend;
  totalVramBytes: number | null;
  availableVramBytes: number | null;
  unifiedMemory: boolean;
  source: string;
  confidence: Confidence;
}

export interface DiskInfo {
  targetPath: string;
  mountPoint: string | null;
  totalBytes: number | null;
  availableBytes: number | null;
  source: string;
}

export interface HardwareCapabilities {
  recommendedBackend: AccelerationBackend;
  cpuFallbackAvailable: boolean;
  detectedBackends: AccelerationBackend[];
  notes: string[];
}

export interface HardwareSnapshot {
  id: string;
  capturedAt: string;
  os: OsInfo;
  cpu: CpuInfo;
  memory: MemoryInfo;
  gpus: GpuInfo[];
  targetDisk: DiskInfo;
  capabilities: HardwareCapabilities;
  confidence: Confidence;
}
