export type ErrorCode =
  | "NOT_IMPLEMENTED"
  | "INVALID_INPUT"
  | "STATE_LOCK_FAILED"
  | "OFFLINE_BLOCKED"
  | "AUTH_REQUIRED"
  | "GATED_ACCESS_REQUIRED"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "NOT_FOUND"
  | "KEYCHAIN_ERROR"
  | "INSUFFICIENT_MEMORY"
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
  minimizeToTray?: boolean;
  launchAtLogin?: boolean;
  chatWidgetEnabled?: boolean;
  /** System-wide shortcut that toggles the widget; "" turns it off. */
  widgetShortcut?: string;
  /** Downloads that run at the same time (1-4); the rest wait in the queue. */
  maxConcurrentDownloads?: number;
  /** Total download speed limit in kB/s; 0 means unlimited. */
  downloadSpeedLimitKbps?: number;
}

export interface SettingsPatch {
  language?: Language;
  theme?: ThemeMode;
  offlineMode?: boolean;
  modelsDir?: string;
  minimizeToTray?: boolean;
  launchAtLogin?: boolean;
  chatWidgetEnabled?: boolean;
  /** System-wide shortcut that toggles the widget; "" turns it off. */
  widgetShortcut?: string;
  /** Downloads that run at the same time (1-4); the rest wait in the queue. */
  maxConcurrentDownloads?: number;
  /** Total download speed limit in kB/s; 0 means unlimited. */
  downloadSpeedLimitKbps?: number;
}

export interface AppInfo {
  name: string;
  version: string;
  stage: string;
  platform: string;
  arch: string;
}

/** Running work that quitting would interrupt (payload of `app:quit-requested`). */
export interface RunningModel {
  slot: ModelSlot;
  modelId: string | null;
}

export interface QuitBlockers {
  runningModels: RunningModel[];
  apiServerRunning: boolean;
  lanWebRunning: boolean;
  activeDownloads: number;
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
  memoryType?: string | null;
  speedMhz?: number | null;
  manufacturer?: string | null;
  model?: string | null;
  swapTotalBytes?: number | null;
  swapUsedBytes?: number | null;
  pressureLevel?: "normal" | "warn" | "critical" | string | null;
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
  mediaType?: string | null;
  model?: string | null;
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

export type CatalogSort = "downloads" | "likes" | "lastmodified";
export type ArtifactFormat = "gguf" | "safetensors" | "onnx" | "mlx" | "other";

export interface CatalogSearchFilters {
  ggufOnly?: boolean;
  format?: ArtifactFormat | null;
  task?: string | null;
  sort?: CatalogSort;
  limit?: number;
}

export interface CatalogSearchRequest {
  query?: string;
  filters?: CatalogSearchFilters;
  cursor?: string | null;
  forceRefresh?: boolean;
}

export interface CatalogModelSummary {
  repoId: string;
  author: string | null;
  modelName: string;
  pipelineTag: string | null;
  license: string | null;
  downloads: number | null;
  likes: number | null;
  gated: boolean;
  private: boolean;
  lastModified: string | null;
  tags: string[];
  hasGguf: boolean;
}

export interface CatalogSearchResponse {
  items: CatalogModelSummary[];
  nextCursor: string | null;
  cachedAt: string;
  fromCache: boolean;
}

export interface CatalogArtifactFile {
  path: string;
  sizeBytes: number | null;
  sha256: string | null;
  format: ArtifactFormat;
  quantization: string | null;
  shardIndex: number | null;
  shardTotal: number | null;
  installableInMvp: boolean;
}

export interface CatalogModelDetails {
  summary: CatalogModelSummary;
  commitSha: string | null;
  files: CatalogArtifactFile[];
  sanitizedCardExcerpt: string | null;
  hubUrl: string;
  cachedAt: string;
  fromCache: boolean;
}

export interface HfTokenStatus {
  configured: boolean;
}

export type RuntimeProfile = "eco" | "balanced" | "performance";

export type CompatibilityStatus =
  | "optimal"
  | "compatible"
  | "limited"
  | "unverified"
  | "incompatible";

export type ExecutionMode =
  | "gpuOffload"
  | "hybrid"
  | "cpuOnly"
  | "insufficient";

export interface ArtifactGroup {
  groupId: string;
  displayName: string;
  format: ArtifactFormat;
  quantization: string | null;
  files: CatalogArtifactFile[];
  totalBytes: number | null;
  expectedShards: number | null;
  isComplete: boolean;
  installableInMvp: boolean;
}

export interface MemoryEstimate {
  weightBytes: number | null;
  kvCacheBytes: number;
  computeBufferBytes: number;
  runtimeOverheadBytes: number;
  estimatedWorkingSetBytes: number | null;
  systemRamBytes?: number | null;
  osAvailableRamBytes?: number | null;
  availableRamBudgetBytes: number | null;
  availableVramBudgetBytes: number | null;
  estimatedVramWorkingSetBytes?: number | null;
  estimatedRamWorkingSetBytes?: number | null;
  remainingVramMarginBytes?: number | null;
  remainingRamMarginBytes?: number | null;
  remainingMarginBytes?: number | null;
  unifiedMemory: boolean;
  contextTokens: number;
}

export interface ScoreBreakdown {
  resourceFit: number;
  taskFit: number;
  estimatedQuality: number;
  performance: number;
  metadataConfidence: number;
  total: number;
}

export interface ArtifactCompatibility {
  group: ArtifactGroup;
  status: CompatibilityStatus;
  executionMode: ExecutionMode;
  recommendedBackend: AccelerationBackend;
  recommendedProfile: RuntimeProfile;
  recommendedContext: number;
  estimatedGpuOffloadPct?: number | null;
  maxSafeContextTokens?: number | null;
  multiGpuTensorSplit?: boolean;
  score: ScoreBreakdown | null;
  memoryEstimate: MemoryEstimate;
  requiredDiskBytes: number | null;
  diskSufficient: boolean | null;
  reasons: string[];
  limitations: string[];
  confidence: Confidence;
}

export interface CompatibilityReport {
  repoId: string;
  snapshotId: string;
  profile: RuntimeProfile;
  task: string;
  artifacts: ArtifactCompatibility[];
  bestGroupId: string | null;
  memoryFallbackUsed?: boolean;
  memoryWarnings?: string[];
}

export interface InstallationPlan {
  planId: string;
  repoId: string;
  commitSha: string | null;
  groupId: string;
  files: CatalogArtifactFile[];
  downloadBytes: number | null;
  requiredDiskBytes: number | null;
  availableDiskBytes: number | null;
  targetPath: string;
  runtimeName: string;
  recommendedBackend: AccelerationBackend;
  recommendedProfile: RuntimeProfile;
  recommendedContext: number;
  compatibilityStatus: CompatibilityStatus;
  canProceed: boolean;
  blockingReasons: string[];
}

export type DownloadState =
  | "queued"
  | "resolving"
  | "downloading"
  | "verifying"
  | "installing"
  | "completed"
  | "paused"
  | "failed"
  | "cancelled"
  | "waiting_for_space"
  | "waiting_for_auth";

export interface DownloadJob {
  id: string;
  repoId: string;
  commitSha: string;
  groupId: string;
  filePaths: string[];
  state: DownloadState;
  bytesDone: number;
  bytesTotal: number | null;
  speedBytesPerSec: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

export type ModelProvenance = "huggingface" | "local";

export interface InstalledFileRecord {
  relativePath: string;
  localPath: string;
  sizeBytes: number;
  sha256: string;
  sourceHashVerified: boolean;
}

export interface InstalledModelManifest {
  schemaVersion: number;
  id: string;
  repoId: string;
  commitSha: string;
  groupId: string;
  format?: ArtifactFormat;
  quantization: string | null;
  provenance: ModelProvenance;
  installDir: string;
  files: InstalledFileRecord[];
  totalSizeBytes: number;
  installedAt: string;
  status: string;
}

export type RuntimeState =
  | "not_installed"
  | "ready"
  | "starting"
  | "loading"
  | "running"
  | "stopping"
  | "stopped"
  | "error";

export interface RuntimeConfig {
  profile: RuntimeProfile;
  contextSize: number;
  threads: number;
  gpuLayers: number;
  batchSize: number;
  mmprojPath?: string | null;
  loraPath?: string | null;
}

/** One place for a running model. `chat` is the main model. */
export type ModelSlot = "chat" | "second" | "embedding";

export interface MemoryNeed {
  gpuBytes: number;
  ramBytes: number;
}

export type MemoryPlace = "gpu" | "ram";

/** A memory that all models share, and what is left of it for a further one. */
export interface MemoryPool {
  place: MemoryPlace;
  totalBytes: number;
  usableBytes: number;
  estimated: boolean;
}

export interface MemoryShortage {
  place: MemoryPlace;
  needBytes: number;
  usableBytes: number | null;
  estimated: boolean;
  fitsOnProcessor: boolean;
}

export interface LoadedModel {
  slot: ModelSlot;
  modelId: string;
  needBytes: number;
}

/** In `AppError.details` as JSON when the code is `INSUFFICIENT_MEMORY`. */
export interface InsufficientMemoryDetails {
  shortage: MemoryShortage;
  loadedModels: LoadedModel[];
}

export interface SlotStatus {
  slot: ModelSlot;
  state: RuntimeState;
  activeModelId: string | null;
  activeEngineId: string | null;
  activeEngineName: string | null;
  port: number | null;
  backend: AccelerationBackend;
  config: RuntimeConfig | null;
  need: MemoryNeed | null;
  lastError: string | null;
  oomDetected: boolean;
  suggestedFallback: string | null;
  preflightMemoryWarning: string | null;
}

/** The engine, and the main model. `slots` describes every model. */
export interface RuntimeStatusSnapshot {
  state: RuntimeState;
  activeModelId: string | null;
  activeEngineId?: string | null;
  activeEngineName?: string | null;
  port: number | null;
  backend: AccelerationBackend;
  binaryPath: string | null;
  binaryVersion?: string | null;
  managedRuntimeDir?: string | null;
  config: RuntimeConfig | null;
  lastError: string | null;
  oomDetected: boolean;
  suggestedFallback: string | null;
  preflightMemoryWarning?: string | null;
  slots?: SlotStatus[];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
}

export interface InferenceOptions {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  enableThinking?: boolean;
}

export interface InferenceStartResult {
  requestId: string;
}

export interface InferenceDeltaEvent {
  seq: number;
  requestId: string;
  delta: string;
}

export interface InferenceDoneEvent {
  seq: number;
  requestId: string;
  cancelled: boolean;
  error: string | null;
}

export interface BenchmarkRunSample {
  runIndex: number;
  isWarmup: boolean;
  ttftMs: number;
  totalDurationMs: number;
  generatedTokens: number;
  tokensPerSec: number;
}

export interface BenchmarkResult {
  id: string;
  timestamp: string;
  modelId: string;
  backend: AccelerationBackend;
  contextSize: number;
  gpuLayers: number;
  hardwareSnapshotId: string | null;
  warmupRuns: number;
  measuredRuns: number;
  maxTokens: number;
  medianTtftMs: number;
  medianTokensPerSec: number;
  tokenCountEstimated: boolean;
  samples: BenchmarkRunSample[];
}

export interface ApiServerStatus {
  running: boolean;
  host: string;
  port: number;
  apiKey: string;
  allowedOrigins: string[];
  rateLimitPerMin: number;
}

export interface ApiServerStartConfig {
  port?: number;
  allowedOrigins?: string[];
  rateLimitPerMin?: number;
}

export interface LanClientSession {
  ip: string;
  lastSeen: string;
  requestCount: number;
}

export interface LanWebStatus {
  running: boolean;
  bindIp: string;
  port: number;
  url: string;
  pin: string;
  activeClients: LanClientSession[];
}

export interface OfflineExportResult {
  bundleId: string;
  bundleDir: string;
  totalBytes: number;
  fileCount: number;
  redistributionNotice: string;
}

export interface ModelUpdateCheckResult {
  modelId: string;
  repoId: string;
  currentCommitSha: string;
  latestCommitSha: string | null;
  hasUpdate: boolean;
  matchingFiles: CatalogArtifactFile[];
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseName: string | null;
  releaseNotes: string | null;
  releaseUrl: string;
  publishedAt: string | null;
  assetDownloadUrl: string | null;
}

export interface DownloadedUpdateInfo {
  filePath: string;
  bytesDownloaded: number;
  launched: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  modelId: string | null;
  systemPrompt: string | null;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  /** Pinned sessions stay at the top of the history list. */
  pinned?: boolean;
}

export interface ToolParameter {
  name: string;
  description: string;
}

/** A local tool the assistant may ask to use; each call needs the user's approval. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: ToolParameter[];
}

/** A local file indexed for "chat with your documents". */
export interface KnowledgeSource {
  id: string;
  name: string;
  path: string;
  sizeBytes: number;
  chunkCount: number;
  addedAt: string;
}

/** One passage found in the knowledge sources for a question. */
export interface KnowledgeHit {
  sourceId: string;
  sourceName: string;
  /** Position of the passage within its source, starting at 1. */
  ordinal: number;
  text: string;
  score: number;
}

export interface KnowledgeAddResult {
  sources: KnowledgeSource[];
  added: number;
  /** Files not indexed: unsupported type, too large, empty or unreadable. */
  skipped: number;
}

export interface ExportedChat {
  path: string;
}

/** Role headings for an exported chat, taken from the current UI language. */
export interface ChatExportLabels {
  user: string;
  assistant: string;
  system: string;
}

export interface ModelPreferences {
  modelId: string;
  profile: RuntimeProfile;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  enableThinking: boolean;
}

export interface RuntimeBackendInfo {
  id: string;
  name: string;
  supportedFormats: ArtifactFormat[];
  available: boolean;
  platformSupported: boolean;
  binaryPath: string | null;
  version?: string | null;
  managedDir?: string | null;
  installHint: string;
}

export interface GgufMetadataEntry {
  key: string;
  value: string;
}

export interface GgufMetadataReport {
  filePath: string;
  fileSizeBytes: number;
  version: number;
  tensorCount: number;
  kvCount: number;
  architecture: string | null;
  modelName: string | null;
  contextLength: number | null;
  embeddingLength: number | null;
  blockCount: number | null;
  headCount: number | null;
  headCountKv: number | null;
  keyLength: number | null;
  valueLength: number | null;
  poolingType?: number | null;
  quantizationVersion: number | null;
  fileType: number | null;
  chatTemplatePresent: boolean;
  entries: GgufMetadataEntry[];
}

export interface CustomAssistantProfile {
  id: string;
  name: string;
  description: string;
  baseModelId: string;
  loraPath: string | null;
  systemPrompt: string;
  profile: RuntimeProfile;
  temperature: number;
  maxTokens: number;
  enableThinking: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingDatasetStatus {
  count: number;
  path: string;
}

export interface WorkspaceBackupResult {
  backupDir: string;
  fileCount: number;
  totalBytes: number;
  createdAt: string;
}

export interface WorkspaceBackupRestoreResult {
  restoredFiles: number;
  totalBytes: number;
  settingsRestored: boolean;
  chatsRestored: number;
  assistantsRestored: number;
}

export interface LicenseAcceptanceRecord {
  modelId: string;
  provider: string;
  publisher: string | null;
  modelRevision: string;
  licenseType: string;
  licenseUrl: string;
  licenseTextSha256?: string | null;
  gated?: boolean;
  licenseHash: string;
  acceptedAt: string;
  accepted: boolean;
  acceptanceTextVersion: string;
}

export type LicensePermission =
  | "allowed"
  | "conditional"
  | "prohibited"
  | "unknown";

export interface ModelLicensePolicy {
  commercialUse: LicensePermission;
  personalUse: LicensePermission;
  redistribution: LicensePermission;
  modification: LicensePermission;
  fineTuning: LicensePermission;
  attributionRequired: boolean;
  shareAlikeRequired: boolean;
  acceptableUsePolicyRequired: boolean;
  gatedAccess: boolean;
  licenseId: string;
  licenseUrl: string;
  modelRevision: string;
  licenseTextSha256: string | null;
}

export type HardwareTier = "entry" | "standard" | "workstation" | "enthusiast";

export interface HardwareIntelligenceSummary {
  tier: HardwareTier;
  effectiveVramBytes: number | null;
  totalRamBytes: number | null;
  discreteGpuCount: number;
  multiGpuDetected: boolean;
  unifiedMemory: boolean;
  maxRecommendedQ4Params: string;
  recommendedBackend: AccelerationBackend;
  strengths: string[];
  bottlenecks: string[];
}

export interface InstalledModelHardwarePlan {
  modelId: string;
  weightBytes: number;
  totalLayers: number;
  recommendedGpuLayers: number;
  gpuOffloadPct: number;
  exactKvCacheBytes: number;
  computeBufferBytes: number;
  estimatedWorkingSetBytes: number;
  requestedContextTokens: number;
  maxSafeContextTokens: number | null;
  executionMode: ExecutionMode;
  recommendedBackend: AccelerationBackend;
  multiGpuTensorSplit: boolean;
  kvCacheQuantized: boolean;
}

export interface RecordLicenseAcceptanceInput {
  modelId: string;
  publisher: string | null;
  modelRevision: string;
  licenseType: string;
  licenseUrl: string;
  licenseText?: string | null;
  gated?: boolean;
}
