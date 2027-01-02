import { invoke } from "@tauri-apps/api/core";

import type {
  KnowledgeAddResult,
  KnowledgeHit,
  KnowledgeSource,
  ToolSpec,
  ChatExportLabels,
  ExportedChat,
  ApiServerStartConfig,
  ApiServerStatus,
  AppError,
  AppInfo,
  AppUpdateInfo,
  BenchmarkResult,
  CatalogArtifactFile,
  CatalogModelDetails,
  CatalogSearchRequest,
  CatalogSearchResponse,
  ChatMessage,
  ChatSession,
  CompatibilityReport,
  CustomAssistantProfile,
  DownloadedUpdateInfo,
  DownloadJob,
  GgufMetadataReport,
  HardwareIntelligenceSummary,
  HardwareSnapshot,
  InstalledModelHardwarePlan,
  HfTokenStatus,
  InferenceOptions,
  InferenceStartResult,
  InstallationPlan,
  InstalledModelManifest,
  LanWebStatus,
  LicenseAcceptanceRecord,
  MemoryPool,
  ModelPreferences,
  ModelSlot,
  ModelUpdateCheckResult,
  OfflineExportResult,
  RecordLicenseAcceptanceInput,
  RuntimeBackendInfo,
  RuntimeProfile,
  RuntimeStatusSnapshot,
  Settings,
  SettingsPatch,
  TrainingDatasetStatus,
  WorkspaceBackupRestoreResult,
  WorkspaceBackupResult,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function normalizeIpcError(error: unknown): AppError {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    "retryable" in error
  ) {
    return error as AppError;
  }

  return {
    code: "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error),
    retryable: false,
  };
}

let previewSettings: Settings = {
  schemaVersion: 1,
  language: "en",
  theme: "dark",
  offlineMode: false,
  modelsDir: null,
  minimizeToTray: false,
  launchAtLogin: false,
};

async function invokeTyped<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw normalizeIpcError(error);
  }
}

function desktopRuntimeRequiredError(feature: string): AppError {
  return {
    code: "NOT_IMPLEMENTED",
    message: `${feature} requires the native Tarkon desktop runtime (Tauri).`,
    retryable: false,
  };
}

export const ipcClient = {
  async appInfo(): Promise<AppInfo> {
    if (!isTauriRuntime()) {
      return {
        name: "Tarkon",
        version: "0.1.0",
        stage: "stage-9-release-ready",
        platform: "browser-preview",
        arch: "unknown",
      };
    }
    return invokeTyped<AppInfo>("app_info");
  },

  /** Stops every running model, server and download, then exits the application. */
  async appQuit(): Promise<boolean> {
    if (!isTauriRuntime()) {
      return false;
    }
    return invokeTyped<boolean>("app_quit");
  },

  async appCheckUpdate(): Promise<AppUpdateInfo> {
    if (!isTauriRuntime()) {
      return {
        currentVersion: "1.1.0",
        latestVersion: null,
        updateAvailable: false,
        releaseName: null,
        releaseNotes: null,
        releaseUrl: "https://github.com/NidusByte-Tech/tarkon/releases",
        publishedAt: null,
        assetDownloadUrl: null,
      };
    }
    return invokeTyped<AppUpdateInfo>("app_check_update");
  },

  async appDownloadUpdate(downloadUrl: string): Promise<DownloadedUpdateInfo> {
    if (!isTauriRuntime()) {
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
      return { filePath: downloadUrl, bytesDownloaded: 0, launched: true };
    }
    return invokeTyped<DownloadedUpdateInfo>("app_download_update", {
      downloadUrl,
    });
  },

  async settingsGet(): Promise<Settings> {
    if (!isTauriRuntime()) {
      return { ...previewSettings };
    }
    return invokeTyped<Settings>("settings_get");
  },

  async settingsUpdate(patch: SettingsPatch): Promise<Settings> {
    if (!isTauriRuntime()) {
      previewSettings = {
        ...previewSettings,
        ...(patch.language !== undefined ? { language: patch.language } : {}),
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.offlineMode !== undefined
          ? { offlineMode: patch.offlineMode }
          : {}),
        ...(patch.modelsDir !== undefined
          ? { modelsDir: patch.modelsDir.trim() || null }
          : {}),
        ...(patch.minimizeToTray !== undefined
          ? { minimizeToTray: patch.minimizeToTray }
          : {}),
        ...(patch.launchAtLogin !== undefined
          ? { launchAtLogin: patch.launchAtLogin }
          : {}),
      };
      return { ...previewSettings };
    }
    return invokeTyped<Settings>("settings_update", { patch });
  },

  async hardwareScan(force = false): Promise<HardwareSnapshot> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Live hardware scanning");
    }
    return invokeTyped<HardwareSnapshot>("hardware_scan", { force });
  },

  async catalogSearch(
    request: CatalogSearchRequest,
  ): Promise<CatalogSearchResponse> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Hugging Face catalog search");
    }
    return invokeTyped<CatalogSearchResponse>("catalog_search", { request });
  },

  async catalogDetails(
    repoId: string,
    revision?: string,
    forceRefresh = false,
  ): Promise<CatalogModelDetails> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Hugging Face model details");
    }
    return invokeTyped<CatalogModelDetails>("catalog_details", {
      repoId,
      revision,
      forceRefresh,
    });
  },

  async catalogClearCache(): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("catalog_clear_cache");
  },

  async compatibilityEvaluate(
    repoId: string,
    files: CatalogArtifactFile[],
    profile: RuntimeProfile = "balanced",
    task = "general-chat",
  ): Promise<CompatibilityReport> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Hardware compatibility evaluation");
    }
    return invokeTyped<CompatibilityReport>("compatibility_evaluate", {
      repoId,
      files,
      profile,
      task,
    });
  },

  async installationPlan(
    repoId: string,
    groupId: string,
    files: CatalogArtifactFile[],
    commitSha?: string | null,
    profile: RuntimeProfile = "balanced",
  ): Promise<InstallationPlan> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Installation planning");
    }
    return invokeTyped<InstallationPlan>("installation_plan", {
      repoId,
      commitSha: commitSha ?? null,
      groupId,
      files,
      profile,
    });
  },

  async hfTokenStatus(): Promise<HfTokenStatus> {
    if (!isTauriRuntime()) {
      return { configured: false };
    }
    return invokeTyped<HfTokenStatus>("hf_token_status");
  },

  async hfTokenSet(token: string): Promise<HfTokenStatus> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("OS keychain token storage");
    }
    return invokeTyped<HfTokenStatus>("hf_token_set", { token });
  },

  async hfTokenRemove(): Promise<HfTokenStatus> {
    if (!isTauriRuntime()) {
      return { configured: false };
    }
    return invokeTyped<HfTokenStatus>("hf_token_remove");
  },

  async installationStart(
    repoId: string,
    groupId: string,
    files: CatalogArtifactFile[],
    commitSha?: string | null,
  ): Promise<DownloadJob> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Model downloading and installation");
    }
    return invokeTyped<DownloadJob>("installation_start", {
      repoId,
      commitSha: commitSha ?? null,
      groupId,
      files,
    });
  },

  async downloadsList(): Promise<DownloadJob[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<DownloadJob[]>("downloads_list");
  },

  async downloadPause(jobId: string): Promise<DownloadJob> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Download control");
    }
    return invokeTyped<DownloadJob>("download_pause", { jobId });
  },

  async downloadResume(jobId: string): Promise<DownloadJob> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Download control");
    }
    return invokeTyped<DownloadJob>("download_resume", { jobId });
  },

  async downloadCancel(jobId: string): Promise<DownloadJob> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Download control");
    }
    return invokeTyped<DownloadJob>("download_cancel", { jobId });
  },

  /** Moves a queued download to the front; false if it is not waiting for a slot. */
  async downloadPrioritize(jobId: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Download control");
    }
    return invokeTyped<boolean>("download_prioritize", { jobId });
  },

  async modelsList(): Promise<InstalledModelManifest[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<InstalledModelManifest[]>("models_list");
  },

  async modelsEmbeddingIds(): Promise<string[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<string[]>("models_embedding_ids");
  },

  async modelsImportLocal(sourcePath: string): Promise<InstalledModelManifest> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local GGUF import");
    }
    return invokeTyped<InstalledModelManifest>("models_import_local", {
      sourcePath,
    });
  },

  async modelsDelete(modelId: string, confirm: boolean): Promise<boolean> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Model deletion");
    }
    return invokeTyped<boolean>("models_delete", { modelId, confirm });
  },

  async modelsCheckUpdate(modelId: string): Promise<ModelUpdateCheckResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Model revision update check");
    }
    return invokeTyped<ModelUpdateCheckResult>("models_check_update", {
      modelId,
    });
  },

  async offlineExport(
    modelId: string,
    targetDir?: string,
  ): Promise<OfflineExportResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Offline bundle export");
    }
    return invokeTyped<OfflineExportResult>("offline_export", {
      modelId,
      targetDir: targetDir ?? null,
    });
  },

  async offlineImport(bundleDir: string): Promise<InstalledModelManifest> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Offline bundle import");
    }
    return invokeTyped<InstalledModelManifest>("offline_import", {
      bundleDir,
    });
  },

  async runtimeStatus(): Promise<RuntimeStatusSnapshot> {
    if (!isTauriRuntime()) {
      return {
        state: "not_installed",
        activeModelId: null,
        port: null,
        backend: "cpu",
        binaryPath: null,
        config: null,
        lastError: null,
        oomDetected: false,
        suggestedFallback: null,
      };
    }
    return invokeTyped<RuntimeStatusSnapshot>("runtime_status");
  },

  async runtimeMemory(): Promise<MemoryPool[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<MemoryPool[]>("runtime_memory");
  },

  async runtimeStart(
    modelId: string,
    profile: RuntimeProfile = "balanced",
    forceCpu = false,
    loraPath?: string | null,
    slot: ModelSlot = "chat",
  ): Promise<RuntimeStatusSnapshot> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local llama.cpp runtime execution");
    }
    return invokeTyped<RuntimeStatusSnapshot>("runtime_start", {
      modelId,
      profile,
      forceCpu,
      loraPath: loraPath ?? null,
      slot,
    });
  },

  async runtimeStop(slot: ModelSlot = "chat"): Promise<RuntimeStatusSnapshot> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local llama.cpp runtime control");
    }
    return invokeTyped<RuntimeStatusSnapshot>("runtime_stop", { slot });
  },

  async runtimeRescan(): Promise<RuntimeStatusSnapshot> {
    if (!isTauriRuntime()) {
      return this.runtimeStatus();
    }
    return invokeTyped<RuntimeStatusSnapshot>("runtime_rescan");
  },

  async runtimeBackends(): Promise<RuntimeBackendInfo[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<RuntimeBackendInfo[]>("runtime_backends");
  },

  async runtimeInstallLlamaCpp(): Promise<RuntimeStatusSnapshot> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Automated llama.cpp installation");
    }
    return invokeTyped<RuntimeStatusSnapshot>("runtime_install_llama_cpp");
  },

  async inferenceGenerate(
    messages: ChatMessage[],
    options?: InferenceOptions,
  ): Promise<InferenceStartResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local streaming inference");
    }
    return invokeTyped<InferenceStartResult>("inference_generate", {
      messages,
      options,
    });
  },

  async inferenceCancel(requestId: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      return false;
    }
    return invokeTyped<boolean>("inference_cancel", { requestId });
  },

  async benchmarkRun(
    warmupRuns = 1,
    measuredRuns = 3,
    maxTokens = 64,
  ): Promise<BenchmarkResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local benchmarking");
    }
    return invokeTyped<BenchmarkResult>("benchmark_run", {
      warmupRuns,
      measuredRuns,
      maxTokens,
    });
  },

  async benchmarkList(): Promise<BenchmarkResult[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<BenchmarkResult[]>("benchmark_list");
  },

  async apiServerStatus(): Promise<ApiServerStatus> {
    if (!isTauriRuntime()) {
      return {
        running: false,
        host: "127.0.0.1",
        port: 11435,
        apiKey: "nb-preview-only",
        allowedOrigins: [],
        rateLimitPerMin: 60,
      };
    }
    return invokeTyped<ApiServerStatus>("api_server_status");
  },

  async apiServerStart(
    config?: ApiServerStartConfig,
  ): Promise<ApiServerStatus> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Loopback Local API server");
    }
    return invokeTyped<ApiServerStatus>("api_server_start", { config });
  },

  async apiServerStop(): Promise<ApiServerStatus> {
    if (!isTauriRuntime()) {
      return {
        running: false,
        host: "127.0.0.1",
        port: 11435,
        apiKey: "nb-preview-only",
        allowedOrigins: [],
        rateLimitPerMin: 60,
      };
    }
    return invokeTyped<ApiServerStatus>("api_server_stop");
  },

  async apiServerRotateKey(): Promise<ApiServerStatus> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("API key rotation");
    }
    return invokeTyped<ApiServerStatus>("api_server_rotate_key");
  },

  async lanWebStatus(): Promise<LanWebStatus> {
    if (!isTauriRuntime()) {
      return {
        running: false,
        bindIp: "127.0.0.1",
        port: 11436,
        url: "http://127.0.0.1:11436",
        pin: "000000",
        activeClients: [],
      };
    }
    return invokeTyped<LanWebStatus>("lan_web_status");
  },

  async lanWebStart(port?: number): Promise<LanWebStatus> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("LAN Web UI broadcast");
    }
    return invokeTyped<LanWebStatus>("lan_web_start", { port: port ?? null });
  },

  async lanWebStop(): Promise<LanWebStatus> {
    if (!isTauriRuntime()) {
      return this.lanWebStatus();
    }
    return invokeTyped<LanWebStatus>("lan_web_stop");
  },

  async lanWebRotatePin(): Promise<LanWebStatus> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("LAN PIN rotation");
    }
    return invokeTyped<LanWebStatus>("lan_web_rotate_pin");
  },

  async workspaceBackupExport(
    targetDir?: string,
  ): Promise<WorkspaceBackupResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Workspace backup export");
    }
    return invokeTyped<WorkspaceBackupResult>("workspace_backup_export", {
      targetDir: targetDir ?? null,
    });
  },

  async workspaceBackupImport(
    backupDir: string,
  ): Promise<WorkspaceBackupRestoreResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Workspace backup restore");
    }
    return invokeTyped<WorkspaceBackupRestoreResult>(
      "workspace_backup_import",
      { backupDir },
    );
  },

  async chatSessionsList(): Promise<ChatSession[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<ChatSession[]>("chat_sessions_list");
  },

  async chatSessionSave(session: ChatSession): Promise<ChatSession> {
    if (!isTauriRuntime()) {
      return { ...session, updatedAt: new Date().toISOString() };
    }
    return invokeTyped<ChatSession>("chat_session_save", { session });
  },

  async chatSessionDelete(sessionId: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("chat_session_delete", { sessionId });
  },

  /** Lists the local tools the assistant may ask to use. */
  async toolsList(): Promise<ToolSpec[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<ToolSpec[]>("tools_list");
  },

  /** Runs one tool call. Call only after the user has approved it. */
  async toolExecute(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local assistant tools");
    }
    return invokeTyped<string>("tool_execute", { name, arguments: args });
  },

  async knowledgeSourcesList(): Promise<KnowledgeSource[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<KnowledgeSource[]>("knowledge_sources_list");
  },

  /** Indexes a text file, or every supported text file in a folder. */
  async knowledgeSourceAdd(sourcePath: string): Promise<KnowledgeAddResult> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local knowledge sources");
    }
    return invokeTyped<KnowledgeAddResult>("knowledge_source_add", {
      sourcePath,
    });
  },

  async knowledgeSourceRemove(sourceId: string): Promise<KnowledgeSource[]> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Local knowledge sources");
    }
    return invokeTyped<KnowledgeSource[]>("knowledge_source_remove", {
      sourceId,
    });
  },

  /** Finds the indexed passages that best match a question. */
  async knowledgeSearch(query: string, topK = 4): Promise<KnowledgeHit[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<KnowledgeHit[]>("knowledge_search", { query, topK });
  },

  /** Writes the session as a Markdown file into the Downloads folder. */
  async chatSessionExportMarkdown(
    sessionId: string,
    labels: ChatExportLabels,
  ): Promise<ExportedChat> {
    if (!isTauriRuntime()) {
      throw new Error("Chat export requires the desktop app.");
    }
    return invokeTyped<ExportedChat>("chat_session_export_markdown", {
      sessionId,
      labels,
    });
  },

  async modelPrefsGetAll(): Promise<Record<string, ModelPreferences>> {
    if (!isTauriRuntime()) {
      return {};
    }
    return invokeTyped<Record<string, ModelPreferences>>("model_prefs_get_all");
  },

  async modelPrefsSave(prefs: ModelPreferences): Promise<ModelPreferences> {
    if (!isTauriRuntime()) {
      return prefs;
    }
    return invokeTyped<ModelPreferences>("model_prefs_save", { prefs });
  },

  async trainingDatasetStatus(): Promise<TrainingDatasetStatus> {
    if (!isTauriRuntime()) {
      return { count: 0, path: "" };
    }
    return invokeTyped<TrainingDatasetStatus>("training_dataset_status");
  },

  async modelsInspectGguf(modelId: string): Promise<GgufMetadataReport> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("GGUF binary header inspection");
    }
    return invokeTyped<GgufMetadataReport>("models_inspect_gguf", { modelId });
  },

  async assistantsList(): Promise<CustomAssistantProfile[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<CustomAssistantProfile[]>("assistants_list");
  },

  async assistantSave(
    profile: CustomAssistantProfile,
  ): Promise<CustomAssistantProfile> {
    if (!isTauriRuntime()) {
      return { ...profile, updatedAt: new Date().toISOString() };
    }
    return invokeTyped<CustomAssistantProfile>("assistant_save", { profile });
  },

  async assistantDelete(id: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("assistant_delete", { id });
  },

  async systemTakePendingGguf(): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invokeTyped<string | null>("system_take_pending_gguf");
  },

  async windowSetIconRgba(
    rgba: number[],
    width: number,
    height: number,
  ): Promise<boolean> {
    if (!isTauriRuntime()) {
      return false;
    }
    return invokeTyped<boolean>("window_set_icon_rgba", {
      rgba,
      width,
      height,
    });
  },

  async hardwareIntelligence(): Promise<HardwareIntelligenceSummary | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invokeTyped<HardwareIntelligenceSummary>("hardware_intelligence");
  },

  async compatibilityInspectInstalled(
    modelId: string,
    contextTokens?: number,
    kvCacheQ8?: boolean,
  ): Promise<InstalledModelHardwarePlan | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invokeTyped<InstalledModelHardwarePlan>(
      "compatibility_inspect_installed",
      { modelId, contextTokens, kvCacheQ8 },
    );
  },

  async licenseAcceptancesList(): Promise<LicenseAcceptanceRecord[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<LicenseAcceptanceRecord[]>("license_acceptances_list");
  },

  async licenseAccept(
    input: RecordLicenseAcceptanceInput,
  ): Promise<LicenseAcceptanceRecord> {
    if (!isTauriRuntime()) {
      return {
        modelId: input.modelId,
        provider: "huggingface",
        publisher: input.publisher,
        modelRevision: input.modelRevision,
        licenseType: input.licenseType,
        licenseUrl: input.licenseUrl,
        licenseTextSha256: null,
        gated: input.gated ?? false,
        licenseHash: "preview",
        acceptedAt: new Date().toISOString(),
        accepted: true,
        acceptanceTextVersion: "1.1",
      };
    }
    return invokeTyped<LicenseAcceptanceRecord>("license_accept", { input });
  },

  async openExternalUrl(url: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return true;
    }
    return invokeTyped<boolean>("system_open_url", { url });
  },

  async trainingExampleSave(params: {
    systemPrompt?: string | null;
    userContent: string;
    assistantContent: string;
    modelId?: string | null;
  }): Promise<TrainingDatasetStatus> {
    if (!isTauriRuntime()) {
      return { count: 1, path: "" };
    }
    return invokeTyped<TrainingDatasetStatus>("training_example_save", {
      systemPrompt: params.systemPrompt ?? null,
      userContent: params.userContent,
      assistantContent: params.assistantContent,
      modelId: params.modelId ?? null,
    });
  },

  async widgetOpen(): Promise<boolean> {
    if (!isTauriRuntime()) {
      window.open(`${window.location.origin}/?mode=widget`, "_blank", "width=680,height=420");
      return true;
    }
    return invokeTyped<boolean>("widget_open");
  },

  async widgetClose(restoreMain = true): Promise<boolean> {
    if (!isTauriRuntime()) {
      window.close();
      return true;
    }
    return invokeTyped<boolean>("widget_close", { restoreMain });
  },

  async widgetSetHeight(height: number): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("widget_set_height", {
      height: Math.round(height),
    });
  },

  async widgetScreenshotStart(): Promise<boolean> {
    if (!isTauriRuntime()) {
      throw desktopRuntimeRequiredError("Screen capture");
    }
    return invokeTyped<boolean>("widget_screenshot_start");
  },

  async widgetScreenshotGetPending(): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invokeTyped<string | null>("widget_screenshot_get_pending");
  },

  async widgetScreenshotComplete(dataUrl: string): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("widget_screenshot_complete", { dataUrl });
  },

  async widgetScreenshotCancel(): Promise<boolean> {
    if (!isTauriRuntime()) {
      return true;
    }
    return invokeTyped<boolean>("widget_screenshot_cancel");
  },
};
