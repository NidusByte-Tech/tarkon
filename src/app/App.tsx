import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Globe, Moon, Sun, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { NAV_ITEMS, type NavRouteId } from "@/app/navigation";
import { ApiServerPage } from "@/features/api-server/ApiServerPage";
import { BenchmarkPage } from "@/features/benchmark/BenchmarkPage";
import { DiscoverPage } from "@/features/discover/DiscoverPage";
import { DownloadsPage } from "@/features/downloads/DownloadsPage";
import { HardwarePage } from "@/features/hardware/HardwarePage";
import { MyModelsPage } from "@/features/models/MyModelsPage";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { PlaygroundPage } from "@/features/playground/PlaygroundPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { detectDefaultLanguage } from "@/lib/i18n";
import { ipcClient, isTauriRuntime, normalizeIpcError } from "@/lib/ipc/client";
import type {
  ApiServerStartConfig,
  ApiServerStatus,
  AppError,
  AppInfo,
  BenchmarkResult,
  ChatMessage,
  DownloadJob,
  HardwareSnapshot,
  InferenceDeltaEvent,
  InferenceDoneEvent,
  InferenceOptions,
  InstallationPlan,
  InstalledModelManifest,
  ModelUpdateCheckResult,
  OfflineExportResult,
  RuntimeProfile,
  RuntimeStatusSnapshot,
  Settings,
  SettingsPatch,
  ThemeMode,
} from "@/lib/ipc/types";

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "dark" || mode === "light") {
    return mode;
  }
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    return window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }
  return "dark";
}

export function App() {
  const { t, i18n } = useTranslation();
  const [activeRoute, setActiveRoute] = useState<NavRouteId>("overview");
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [installedModels, setInstalledModels] = useState<
    InstalledModelManifest[]
  >([]);
  const [downloadJobs, setDownloadJobs] = useState<DownloadJob[]>([]);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusSnapshot>({
    state: "not_installed",
    activeModelId: null,
    port: null,
    backend: "cpu",
    binaryPath: null,
    config: null,
    lastError: null,
    oomDetected: false,
    suggestedFallback: null,
  });
  const [isStartingRuntime, setIsStartingRuntime] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [benchmarks, setBenchmarks] = useState<BenchmarkResult[]>([]);
  const [isRunningBenchmark, setIsRunningBenchmark] = useState(false);
  const [apiServerStatus, setApiServerStatus] = useState<ApiServerStatus>({
    running: false,
    host: "127.0.0.1",
    port: 11435,
    apiKey: "nb-preview-only",
    allowedOrigins: [],
    rateLimitPerMin: 60,
  });
  const [hardwareSnapshot, setHardwareSnapshot] =
    useState<HardwareSnapshot | null>(null);
  const [isScanningHardware, setIsScanningHardware] = useState<boolean>(false);
  const [hardwareError, setHardwareError] = useState<AppError | null>(null);
  const [hfTokenConfigured, setHfTokenConfigured] = useState<boolean>(false);
  const [ipcError, setIpcError] = useState<AppError | null>(null);
  const [settings, setSettings] = useState<Settings>(() => ({
    schemaVersion: 1,
    language: detectDefaultLanguage(),
    theme: "dark",
    offlineMode: false,
    modelsDir: null,
  }));
  const userModifiedSettingsRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const [
          info,
          loadedSettings,
          models,
          jobs,
          rtStatus,
          savedBenchmarks,
          apiStatus,
          tokenStatus,
        ] = await Promise.all([
          ipcClient.appInfo(),
          ipcClient.settingsGet(),
          ipcClient.modelsList(),
          ipcClient.downloadsList(),
          ipcClient.runtimeStatus(),
          ipcClient.benchmarkList(),
          ipcClient.apiServerStatus(),
          ipcClient.hfTokenStatus(),
        ]);

        if (!active) return;

        setAppInfo(info);
        setInstalledModels(models);
        setDownloadJobs(jobs);
        setRuntimeStatus(rtStatus);
        setBenchmarks(savedBenchmarks);
        setApiServerStatus(apiStatus);
        setHfTokenConfigured(tokenStatus.configured);

        if (!userModifiedSettingsRef.current) {
          const initialLanguage = isTauriRuntime()
            ? loadedSettings.language
            : detectDefaultLanguage();
          setSettings({ ...loadedSettings, language: initialLanguage });
          void i18n.changeLanguage(initialLanguage);
        }

        if (isTauriRuntime()) {
          setIsScanningHardware(true);
          try {
            const snapshot = await ipcClient.hardwareScan(false);
            if (active) {
              setHardwareSnapshot(snapshot);
              setHardwareError(null);
            }
          } catch (scanErr) {
            if (active) {
              setHardwareError(normalizeIpcError(scanErr));
            }
          } finally {
            if (active) {
              setIsScanningHardware(false);
            }
          }
        }
      } catch (err) {
        if (!active) return;
        setIpcError(normalizeIpcError(err));
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, [i18n]);

  useEffect(() => {
    const resolved = resolveTheme(settings.theme);
    document.documentElement.dataset.theme = resolved;
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  const handleUpdateSettings = useCallback(
    async (patch: SettingsPatch) => {
      userModifiedSettingsRef.current = true;
      setIpcError(null);
      try {
        const updated = await ipcClient.settingsUpdate(patch);
        setSettings(updated);
        if (patch.language) {
          await i18n.changeLanguage(patch.language);
        }
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [i18n],
  );

  const handleHardwareScan = useCallback(async (force: boolean) => {
    setIsScanningHardware(true);
    setHardwareError(null);
    try {
      const snapshot = await ipcClient.hardwareScan(force);
      setHardwareSnapshot(snapshot);
    } catch (err) {
      setHardwareError(normalizeIpcError(err));
    } finally {
      setIsScanningHardware(false);
    }
  }, []);

  const handleSaveHfToken = useCallback(async (token: string) => {
    setIpcError(null);
    try {
      const status = await ipcClient.hfTokenSet(token);
      setHfTokenConfigured(status.configured);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleRemoveHfToken = useCallback(async () => {
    setIpcError(null);
    try {
      const status = await ipcClient.hfTokenRemove();
      setHfTokenConfigured(status.configured);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: Array<() => void> = [];

    void listen<{ seq: number; job: DownloadJob }>(
      "download.progress",
      (event) => {
        const updated = event.payload.job;
        setDownloadJobs((prev) => {
          const exists = prev.some((j) => j.id === updated.id);
          return exists
            ? prev.map((j) => (j.id === updated.id ? updated : j))
            : [updated, ...prev];
        });
        if (updated.state === "completed") {
          void ipcClient.modelsList().then(setInstalledModels);
        }
      },
    ).then((fn) => unlisteners.push(fn));

    void listen<RuntimeStatusSnapshot>("runtime.state", (event) => {
      setRuntimeStatus(event.payload);
    }).then((fn) => unlisteners.push(fn));

    void listen<InferenceDeltaEvent>("inference.delta", (event) => {
      const { delta } = event.payload;
      setChatMessages((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant") {
          return [
            ...prev.slice(0, -1),
            { ...last, content: last.content + delta },
          ];
        }
        return [...prev, { role: "assistant", content: delta }];
      });
    }).then((fn) => unlisteners.push(fn));

    void listen<InferenceDoneEvent>("inference.done", (event) => {
      setActiveRequestId(null);
      if (event.payload.error) {
        setIpcError({
          code: "INTERNAL_ERROR",
          message: event.payload.error,
          retryable: false,
        });
      }
    }).then((fn) => unlisteners.push(fn));

    return () => {
      for (const fn of unlisteners) {
        fn();
      }
    };
  }, []);

  const handleStartDownload = useCallback(async (plan: InstallationPlan) => {
    setIpcError(null);
    try {
      const job = await ipcClient.installationStart(
        plan.repoId,
        plan.groupId,
        plan.files,
        plan.commitSha,
      );
      setDownloadJobs((prev) => [job, ...prev]);
      setActiveRoute("downloads");
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleRefreshDownloads = useCallback(async () => {
    try {
      const jobs = await ipcClient.downloadsList();
      setDownloadJobs(jobs);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handlePauseDownload = useCallback(async (jobId: string) => {
    try {
      const updated = await ipcClient.downloadPause(jobId);
      setDownloadJobs((prev) =>
        prev.map((j) => (j.id === updated.id ? updated : j)),
      );
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleResumeDownload = useCallback(async (jobId: string) => {
    try {
      const updated = await ipcClient.downloadResume(jobId);
      setDownloadJobs((prev) =>
        prev.map((j) => (j.id === updated.id ? updated : j)),
      );
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleCancelDownload = useCallback(async (jobId: string) => {
    try {
      const updated = await ipcClient.downloadCancel(jobId);
      setDownloadJobs((prev) =>
        prev.map((j) => (j.id === updated.id ? updated : j)),
      );
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleImportLocal = useCallback(async (sourcePath: string) => {
    setIpcError(null);
    try {
      const created = await ipcClient.modelsImportLocal(sourcePath);
      setInstalledModels((prev) => [
        created,
        ...prev.filter((m) => m.id !== created.id),
      ]);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleImportOfflineBundle = useCallback(async (bundleDir: string) => {
    setIpcError(null);
    try {
      const imported = await ipcClient.offlineImport(bundleDir);
      setInstalledModels((prev) => [
        imported,
        ...prev.filter((m) => m.id !== imported.id),
      ]);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleExportOfflineBundle = useCallback(
    async (modelId: string): Promise<OfflineExportResult | null> => {
      setIpcError(null);
      try {
        return await ipcClient.offlineExport(modelId);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        return null;
      }
    },
    [],
  );

  const handleCheckModelUpdate = useCallback(
    async (modelId: string): Promise<ModelUpdateCheckResult | null> => {
      setIpcError(null);
      try {
        return await ipcClient.modelsCheckUpdate(modelId);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        return null;
      }
    },
    [],
  );

  const handleInstallRevisionUpdate = useCallback(
    async (update: ModelUpdateCheckResult) => {
      setIpcError(null);
      try {
        const job = await ipcClient.installationStart(
          update.repoId,
          update.matchingFiles[0]?.path ?? "update",
          update.matchingFiles,
          update.latestCommitSha,
        );
        setDownloadJobs((prev) => [job, ...prev]);
        setActiveRoute("downloads");
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [],
  );

  const handleDeleteModel = useCallback(async (modelId: string) => {
    setIpcError(null);
    try {
      await ipcClient.modelsDelete(modelId, true);
      setInstalledModels((prev) => prev.filter((m) => m.id !== modelId));
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleStartModel = useCallback(
    async (modelId: string, profile: RuntimeProfile, forceCpu: boolean) => {
      setIsStartingRuntime(true);
      setIpcError(null);
      try {
        const status = await ipcClient.runtimeStart(modelId, profile, forceCpu);
        setRuntimeStatus(status);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        const status = await ipcClient.runtimeStatus().catch(() => null);
        if (status) setRuntimeStatus(status);
      } finally {
        setIsStartingRuntime(false);
      }
    },
    [],
  );

  const handleStopModel = useCallback(async () => {
    setIpcError(null);
    try {
      const status = await ipcClient.runtimeStop();
      setRuntimeStatus(status);
      setActiveRequestId(null);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleSendMessage = useCallback(
    async (content: string, options: InferenceOptions) => {
      setIpcError(null);
      const nextHistory: ChatMessage[] = [
        ...chatMessages,
        { role: "user", content },
      ];
      setChatMessages([...nextHistory, { role: "assistant", content: "" }]);
      try {
        const { requestId } = await ipcClient.inferenceGenerate(
          nextHistory,
          options,
        );
        setActiveRequestId(requestId);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        setActiveRequestId(null);
      }
    },
    [chatMessages],
  );

  const handleCancelGeneration = useCallback(async () => {
    if (!activeRequestId) return;
    try {
      await ipcClient.inferenceCancel(activeRequestId);
    } finally {
      setActiveRequestId(null);
    }
  }, [activeRequestId]);

  const handleClearCatalogCache = useCallback(async () => {
    setIpcError(null);
    try {
      await ipcClient.catalogClearCache();
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleRunBenchmark = useCallback(async () => {
    setIsRunningBenchmark(true);
    setIpcError(null);
    try {
      const result = await ipcClient.benchmarkRun(1, 3, 64);
      setBenchmarks((prev) => [result, ...prev]);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    } finally {
      setIsRunningBenchmark(false);
    }
  }, []);

  const handleStartApiServer = useCallback(
    async (config: ApiServerStartConfig) => {
      setIpcError(null);
      try {
        const next = await ipcClient.apiServerStart(config);
        setApiServerStatus(next);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [],
  );

  const handleStopApiServer = useCallback(async () => {
    setIpcError(null);
    try {
      const next = await ipcClient.apiServerStop();
      setApiServerStatus(next);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleRotateApiKey = useCallback(async () => {
    setIpcError(null);
    try {
      const next = await ipcClient.apiServerRotateKey();
      setApiServerStatus(next);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const activeDownloadsCount = downloadJobs.filter(
    (j) =>
      j.state === "queued" ||
      j.state === "resolving" ||
      j.state === "downloading" ||
      j.state === "verifying" ||
      j.state === "installing",
  ).length;

  const resolvedTheme = resolveTheme(settings.theme);
  const coreItems = NAV_ITEMS.filter((item) => item.section === "core");
  const systemItems = NAV_ITEMS.filter((item) => item.section === "system");

  const renderPage = () => {
    switch (activeRoute) {
      case "overview":
        return (
          <OverviewPage
            installedCount={installedModels.length}
            activeDownloadsCount={activeDownloadsCount}
            runtimeStatus={runtimeStatus}
            hardwareSnapshot={hardwareSnapshot}
            onNavigate={setActiveRoute}
          />
        );
      case "discover":
        return (
          <DiscoverPage
            offlineMode={settings.offlineMode}
            onOpenSettings={() => setActiveRoute("settings")}
            onStartDownload={handleStartDownload}
          />
        );
      case "models":
        return (
          <MyModelsPage
            models={installedModels}
            offlineMode={settings.offlineMode}
            onImportLocal={handleImportLocal}
            onImportOfflineBundle={handleImportOfflineBundle}
            onExportOfflineBundle={handleExportOfflineBundle}
            onCheckUpdate={handleCheckModelUpdate}
            onInstallUpdate={handleInstallRevisionUpdate}
            onDeleteModel={handleDeleteModel}
          />
        );
      case "downloads":
        return (
          <DownloadsPage
            jobs={downloadJobs}
            onRefresh={handleRefreshDownloads}
            onPause={handlePauseDownload}
            onResume={handleResumeDownload}
            onCancel={handleCancelDownload}
          />
        );
      case "playground":
        return (
          <PlaygroundPage
            models={installedModels}
            runtimeStatus={runtimeStatus}
            messages={chatMessages}
            isStarting={isStartingRuntime}
            isGenerating={activeRequestId !== null}
            onStartModel={handleStartModel}
            onStopModel={handleStopModel}
            onSendMessage={handleSendMessage}
            onCancelGeneration={handleCancelGeneration}
            onClearChat={() => setChatMessages([])}
            onGoToModels={() => setActiveRoute("models")}
          />
        );
      case "hardware":
        return (
          <HardwarePage
            snapshot={hardwareSnapshot}
            isScanning={isScanningHardware}
            error={hardwareError}
            onScan={handleHardwareScan}
          />
        );
      case "benchmark":
        return (
          <BenchmarkPage
            runtimeStatus={runtimeStatus}
            results={benchmarks}
            isRunning={isRunningBenchmark}
            onRunBenchmark={handleRunBenchmark}
            onGoToPlayground={() => setActiveRoute("playground")}
          />
        );
      case "apiServer":
        return (
          <ApiServerPage
            status={apiServerStatus}
            onStart={handleStartApiServer}
            onStop={handleStopApiServer}
            onRotateKey={handleRotateApiKey}
          />
        );
      case "settings":
        return (
          <SettingsPage
            settings={settings}
            appInfo={appInfo}
            hfTokenConfigured={hfTokenConfigured}
            onUpdateSettings={handleUpdateSettings}
            onSaveHfToken={handleSaveHfToken}
            onRemoveHfToken={handleRemoveHfToken}
            onClearCatalogCache={handleClearCatalogCache}
          />
        );
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[var(--accent-primary)] focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-[var(--accent-primary-fg)]"
      >
        {t("actions.skipToContent")}
      </a>
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
        <div className="border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-3">
            <img
              src="/brand/mark-light.svg"
              alt={t("brand.name")}
              className="h-9 w-9 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="font-display text-base font-bold tracking-tight text-[var(--text-primary)]">
                Nidus
                <span className="text-[var(--accent-primary)]">Byte</span>
              </div>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {t("brand.motto")}
              </p>
            </div>
          </div>
        </div>

        <nav
          aria-label={t("nav.ariaLabel")}
          className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
        >
          <div>
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("nav.sectionCore")}
            </p>
            <ul className="space-y-0.5">
              {coreItems.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => setActiveRoute(item.id)}
                      className={`flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                        active
                          ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t(item.labelKey)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("nav.sectionSystem")}
            </p>
            <ul className="space-y-0.5">
              {systemItems.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => setActiveRoute(item.id)}
                      className={`flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                        active
                          ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t(item.labelKey)}</span>
                      </span>
                      {item.planned ? (
                        <span className="rounded bg-[var(--status-muted-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                          {t("nav.plannedBadge")}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        <div className="border-t border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span className="font-mono">{t("brand.stageBadge")}</span>
            <span className="font-mono">v{appInfo?.version ?? "0.1.0"}</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-6">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                settings.offlineMode
                  ? "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
              }`}
            >
              {settings.offlineMode ? (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : null}
              <span>
                {settings.offlineMode
                  ? t("status.offlineOn")
                  : t("status.offlineOff")}
              </span>
            </span>

            <span className="hidden font-mono text-[11px] text-[var(--text-muted)] md:inline">
              {isTauriRuntime()
                ? t("status.backendConnected")
                : t("status.backendPreview")}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t("actions.switchLanguage")}
              onClick={() =>
                void handleUpdateSettings({
                  language: settings.language === "tr" ? "en" : "tr",
                })
              }
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{settings.language.toUpperCase()}</span>
            </button>

            <button
              type="button"
              aria-label={t("actions.switchTheme")}
              onClick={() =>
                void handleUpdateSettings({
                  theme: resolvedTheme === "dark" ? "light" : "dark",
                })
              }
              className="inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-5xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                {t(`pages.${activeRoute}.title`)}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {t(`pages.${activeRoute}.subtitle`)}
              </p>
            </div>

            {ipcError ? (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-fg)]"
              >
                <div>
                  <p className="font-semibold">{t("errors.ipcTitle")}</p>
                  <p className="mt-0.5 font-mono text-xs">
                    [{ipcError.code}] {ipcError.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIpcError(null)}
                  className="shrink-0 rounded border border-current px-2 py-0.5 text-xs"
                >
                  {t("actions.dismiss")}
                </button>
              </div>
            ) : null}

            {renderPage()}
          </div>
        </main>

        <footer className="border-t border-[var(--border-subtle)] px-6 py-2.5 text-[11px] text-[var(--text-muted)]">
          {t("status.privacyNote")}
        </footer>
      </div>
    </div>
  );
}

export default App;
