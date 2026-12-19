import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Bell,
  Globe,
  Home,
  Info,
  Play,
  Plus,
  Search,
  Server,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { NAV_ITEMS, type NavRouteId } from "@/app/navigation";
import { CommandPalette } from "@/components/CommandPalette";
import { WindowControls } from "@/components/WindowControls";
import { AboutPage } from "@/features/about/AboutPage";
import { AiEnginePage } from "@/features/ai-engine/AiEnginePage";
import { ApiServerPage } from "@/features/api-server/ApiServerPage";
import { BenchmarkPage } from "@/features/benchmark/BenchmarkPage";
import { DiscoverPage } from "@/features/discover/DiscoverPage";
import { DownloadsPage } from "@/features/downloads/DownloadsPage";
import { HardwarePage } from "@/features/hardware/HardwarePage";
import { MyModelsPage } from "@/features/models/MyModelsPage";
import { OnboardingModal } from "@/features/onboarding/OnboardingModal";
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
  AppUpdateInfo,
  BenchmarkResult,
  ChatMessage,
  ChatSession,
  CustomAssistantProfile,
  DownloadJob,
  GgufMetadataReport,
  HardwareSnapshot,
  InferenceDeltaEvent,
  InferenceDoneEvent,
  InferenceOptions,
  InstallationPlan,
  InstalledModelManifest,
  LanWebStatus,
  ModelPreferences,
  ModelUpdateCheckResult,
  OfflineExportResult,
  RuntimeBackendInfo,
  RuntimeProfile,
  RuntimeStatusSnapshot,
  Settings,
  SettingsPatch,
  ThemeMode,
  TrainingDatasetStatus,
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
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [discoverInitialQuery, setDiscoverInitialQuery] = useState<string>("");
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    if (import.meta.env.MODE === "test") return false;
    try {
      return (
        window.localStorage.getItem("tarkon.onboardingDone") !== "1" &&
        window.localStorage.getItem("nidusbyte.onboardingDone") !== "1"
      );
    } catch {
      return false;
    }
  });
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
  const [isInstallingRuntime, setIsInstallingRuntime] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => `chat-${Date.now()}`,
  );
  const [activeSystemPrompt, setActiveSystemPrompt] = useState<string>("");
  const [modelPrefs, setModelPrefs] = useState<Record<string, ModelPreferences>>(
    {},
  );
  const [trainingDataset, setTrainingDataset] = useState<TrainingDatasetStatus>({
    count: 0,
    path: "",
  });
  const [assistants, setAssistants] = useState<CustomAssistantProfile[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const lastInferenceSeqRef = useRef<number>(0);
  const latestChatRef = useRef<{
    sessionId: string;
    messages: ChatMessage[];
    systemPrompt: string;
    modelId: string | null;
  }>({
    sessionId: "",
    messages: [],
    systemPrompt: "",
    modelId: null,
  });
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
  const [lanWebStatus, setLanWebStatus] = useState<LanWebStatus>({
    running: false,
    bindIp: "127.0.0.1",
    port: 11436,
    url: "http://127.0.0.1:11436",
    pin: "000000",
    activeClients: [],
  });
  const [hardwareSnapshot, setHardwareSnapshot] =
    useState<HardwareSnapshot | null>(null);
  const [runtimeBackends, setRuntimeBackends] = useState<RuntimeBackendInfo[]>(
    [],
  );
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
    minimizeToTray: false,
    launchAtLogin: false,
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
          sessions,
          loadedPrefs,
          datasetStatus,
          detectedBackends,
          savedAssistants,
          lanStatus,
        ] = await Promise.all([
          ipcClient.appInfo(),
          ipcClient.settingsGet(),
          ipcClient.modelsList(),
          ipcClient.downloadsList(),
          ipcClient.runtimeStatus(),
          ipcClient.benchmarkList(),
          ipcClient.apiServerStatus(),
          ipcClient.hfTokenStatus(),
          ipcClient.chatSessionsList(),
          ipcClient.modelPrefsGetAll(),
          ipcClient.trainingDatasetStatus(),
          ipcClient.runtimeBackends(),
          ipcClient.assistantsList(),
          ipcClient.lanWebStatus(),
        ]);

        if (!active) return;

        setAppInfo(info);
        setInstalledModels(models);
        setDownloadJobs(jobs);
        setRuntimeStatus(rtStatus);
        setBenchmarks(savedBenchmarks);
        setApiServerStatus(apiStatus);
        setHfTokenConfigured(tokenStatus.configured);
        setChatSessions(sessions);
        setModelPrefs(loadedPrefs);
        setTrainingDataset(datasetStatus);
        setRuntimeBackends(detectedBackends);
        setAssistants(savedAssistants);
        setLanWebStatus(lanStatus);

        if (!userModifiedSettingsRef.current) {
          const initialLanguage = isTauriRuntime()
            ? loadedSettings.language
            : detectDefaultLanguage();
          setSettings({ ...loadedSettings, language: initialLanguage });
          void i18n.changeLanguage(initialLanguage);
        }

        if (isTauriRuntime()) {
          try {
            const pendingGguf = await ipcClient.systemTakePendingGguf();
            if (pendingGguf && active) {
              const imported = await ipcClient.modelsImportLocal(pendingGguf);
              if (active) {
                setInstalledModels((prev) => [
                  imported,
                  ...prev.filter((m) => m.id !== imported.id),
                ]);
                setActiveRoute("models");
              }
            }
          } catch (importErr) {
            if (active) {
              setIpcError(normalizeIpcError(importErr));
            }
          }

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

    if (!isTauriRuntime()) return;
    let cancelled = false;
    const size = 64;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Crisp rounded badge matching active Ink/Paper theme with inverted goat mark
      const r = 14;
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(size - r, 0);
      ctx.quadraticCurveTo(size, 0, size, r);
      ctx.lineTo(size, size - r);
      ctx.quadraticCurveTo(size, size, size - r, size);
      ctx.lineTo(r, size);
      ctx.quadraticCurveTo(0, size, 0, size - r);
      ctx.lineTo(0, r);
      ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.closePath();
      ctx.fillStyle = resolved === "dark" ? "#1F2426" : "#EAE8E3";
      ctx.fill();

      // Draw aspect-preserved SVG mark (1000x700 -> 52x36.4 centered)
      const drawW = 52;
      const drawH = Math.round(drawW * 0.7);
      const dx = Math.round((size - drawW) / 2);
      const dy = Math.round((size - drawH) / 2);
      ctx.drawImage(img, dx, dy, drawW, drawH);

      const pixels = ctx.getImageData(0, 0, size, size).data;
      void ipcClient
        .windowSetIconRgba(Array.from(pixels), size, size)
        .catch(() => {});
    };
    img.src =
      resolved === "dark" ? "/brand/mark-dark.svg" : "/brand/mark-light.svg";

    return () => {
      cancelled = true;
    };
  }, [settings.theme]);

  useEffect(() => {
    latestChatRef.current = {
      sessionId: activeSessionId,
      messages: chatMessages,
      systemPrompt: activeSystemPrompt,
      modelId: runtimeStatus.activeModelId,
    };
  }, [
    activeSessionId,
    chatMessages,
    activeSystemPrompt,
    runtimeStatus.activeModelId,
  ]);

  const persistCurrentChat = useCallback(async () => {
    const { sessionId, messages, systemPrompt, modelId } =
      latestChatRef.current;
    if (!sessionId || messages.length === 0) return;
    const firstUser = messages.find((m) => m.role === "user")?.content ?? "";
    const title =
      firstUser
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48) || "New Chat";
    try {
      const saved = await ipcClient.chatSessionSave({
        id: sessionId,
        title,
        modelId,
        systemPrompt: systemPrompt.trim() || null,
        messages,
        createdAt: "",
        updatedAt: "",
      });
      setChatSessions((prev) => [
        saved,
        ...prev.filter((s) => s.id !== saved.id),
      ]);
    } catch {
      // ignore persistence errors during streaming teardown
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (disposed || event.payload.type !== "drop") return;
        const modelPath = event.payload.paths.find((p) => {
          const lower = p.toLowerCase();
          return (
            lower.endsWith(".gguf") ||
            lower.endsWith(".safetensors") ||
            lower.endsWith(".onnx")
          );
        });
        if (!modelPath) return;
        setIpcError(null);
        void ipcClient
          .modelsImportLocal(modelPath)
          .then((imported) => {
            setInstalledModels((prev) => [
              imported,
              ...prev.filter((m) => m.id !== imported.id),
            ]);
            setActiveRoute("models");
          })
          .catch((err) => {
            setIpcError(normalizeIpcError(err));
          });
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const finishOnboarding = useCallback((initialQuery?: string) => {
    try {
      window.localStorage.setItem("tarkon.onboardingDone", "1");
    } catch {
      // ignore storage errors
    }
    setShowOnboarding(false);
    if (initialQuery) {
      setDiscoverInitialQuery(initialQuery);
      setActiveRoute("discover");
    }
  }, []);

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
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    function register<T>(
      eventName: string,
      handler: (event: { payload: T }) => void,
    ) {
      void listen<T>(eventName, handler).then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlisteners.push(unlisten);
        }
      });
    }

    register<{ seq: number; job: DownloadJob }>(
      "download:progress",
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
    );

    register<RuntimeStatusSnapshot>("runtime:state", (event) => {
      setRuntimeStatus(event.payload);
    });

    register<InferenceDeltaEvent>("inference:delta", (event) => {
      const { requestId, seq, delta } = event.payload;
      // Ignore deltas from requests initiated by the floating widget window
      const currentReq = activeRequestIdRef.current;
      if (!currentReq || (currentReq !== "pending" && currentReq !== requestId)) {
        return;
      }
      if (seq <= lastInferenceSeqRef.current) return;
      lastInferenceSeqRef.current = seq;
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
    });

    register<InferenceDoneEvent>("inference:done", (event) => {
      const currentReq = activeRequestIdRef.current;
      if (
        !currentReq ||
        (currentReq !== "pending" && currentReq !== event.payload.requestId)
      ) {
        return;
      }
      activeRequestIdRef.current = null;
      setActiveRequestId(null);
      if (event.payload.error) {
        setIpcError({
          code: "INTERNAL_ERROR",
          message: event.payload.error,
          retryable: false,
        });
      } else {
        window.setTimeout(() => {
          void persistCurrentChat();
        }, 50);
      }
    });

    register<boolean>("widget:restored", () => {
      void ipcClient
        .chatSessionsList()
        .then((sessions) => {
          setChatSessions(sessions);
          const newest = sessions[0];
          if (
            newest &&
            newest.id.startsWith("widget-") &&
            newest.messages.length > 0 &&
            newest.id !== latestChatRef.current.sessionId
          ) {
            setActiveSessionId(newest.id);
            setChatMessages(newest.messages);
            setActiveSystemPrompt(newest.systemPrompt ?? "");
          }
        })
        .catch(() => {});
      void ipcClient.runtimeStatus().then(setRuntimeStatus).catch(() => {});
    });

    return () => {
      disposed = true;
      for (const fn of unlisteners) {
        fn();
      }
    };
  }, [persistCurrentChat]);

  const hasActiveDownloads = downloadJobs.some(
    (j) =>
      j.state === "queued" ||
      j.state === "resolving" ||
      j.state === "downloading" ||
      j.state === "verifying" ||
      j.state === "installing",
  );

  useEffect(() => {
    if (!isTauriRuntime() || !hasActiveDownloads) return;
    const timer = window.setInterval(() => {
      void ipcClient
        .downloadsList()
        .then((jobs) => {
          setDownloadJobs(jobs);
          if (jobs.some((j) => j.state === "completed")) {
            void ipcClient.modelsList().then(setInstalledModels);
          }
        })
        .catch(() => {
          // ignore transient poll errors; live events continue updating
        });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveDownloads]);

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
    async (
      modelId: string,
      profile: RuntimeProfile,
      forceCpu: boolean,
      loraPath?: string | null,
    ) => {
      setIsStartingRuntime(true);
      setIpcError(null);
      try {
        const status = await ipcClient.runtimeStart(
          modelId,
          profile,
          forceCpu,
          loraPath,
        );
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

  const handleInspectGguf = useCallback(
    async (modelId: string): Promise<GgufMetadataReport | null> => {
      setIpcError(null);
      try {
        return await ipcClient.modelsInspectGguf(modelId);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        return null;
      }
    },
    [],
  );

  const handleSaveAssistant = useCallback(
    async (profile: CustomAssistantProfile) => {
      setIpcError(null);
      try {
        const saved = await ipcClient.assistantSave(profile);
        setAssistants((prev) => [
          saved,
          ...prev.filter((a) => a.id !== saved.id),
        ]);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [],
  );

  const handleDeleteAssistant = useCallback(async (id: string) => {
    setIpcError(null);
    try {
      await ipcClient.assistantDelete(id);
      setAssistants((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleLaunchAssistant = useCallback(
    async (profile: CustomAssistantProfile) => {
      setActiveSystemPrompt(profile.systemPrompt);
      setActiveRoute("playground");
      await handleStartModel(
        profile.baseModelId,
        profile.profile,
        false,
        profile.loraPath,
      );
    },
    [handleStartModel],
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

  const handleInstallRuntime = useCallback(async () => {
    setIpcError(null);
    setIsInstallingRuntime(true);
    try {
      const status = await ipcClient.runtimeInstallLlamaCpp();
      setRuntimeStatus(status);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    } finally {
      setIsInstallingRuntime(false);
    }
  }, []);

  const handleRescanRuntime = useCallback(async () => {
    setIpcError(null);
    try {
      const status = await ipcClient.runtimeRescan();
      setRuntimeStatus(status);
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleSendMessage = useCallback(
    async (
      content: string,
      options: InferenceOptions,
      systemPrompt?: string,
      images?: string[],
    ) => {
      setIpcError(null);
      const effectiveSystem = (systemPrompt ?? activeSystemPrompt).trim();
      if (systemPrompt !== undefined) {
        setActiveSystemPrompt(systemPrompt);
      }
      const userMessage: ChatMessage =
        images && images.length > 0
          ? { role: "user", content, images }
          : { role: "user", content };
      const nextHistory: ChatMessage[] = [...chatMessages, userMessage];
      // Strip <think>...</think> reasoning blocks from prior assistant turns before sending
      // history to llama-server so multi-turn chats don't pollute or overflow the context window.
      const cleanedTurns: ChatMessage[] = nextHistory
        .map((msg) =>
          msg.role === "assistant"
            ? {
                ...msg,
                content: msg.content
                  .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "")
                  .trim(),
              }
            : msg,
        )
        .filter(
          (msg) =>
            msg.content.length > 0 || (msg.images && msg.images.length > 0),
        );

      const payloadHistory: ChatMessage[] = effectiveSystem
        ? [{ role: "system", content: effectiveSystem }, ...cleanedTurns]
        : cleanedTurns;

      setChatMessages([...nextHistory, { role: "assistant", content: "" }]);
      activeRequestIdRef.current = "pending";
      setActiveRequestId("pending");
      try {
        const { requestId } = await ipcClient.inferenceGenerate(
          payloadHistory,
          options,
        );
        activeRequestIdRef.current = requestId;
        setActiveRequestId(requestId);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
        activeRequestIdRef.current = null;
        setActiveRequestId(null);
      }
    },
    [chatMessages, activeSystemPrompt],
  );

  const handleNewChatSession = useCallback(() => {
    setActiveSessionId(`chat-${Date.now()}`);
    setChatMessages([]);
  }, []);

  const handleSelectChatSession = useCallback((session: ChatSession) => {
    setActiveSessionId(session.id);
    setChatMessages(session.messages);
    setActiveSystemPrompt(session.systemPrompt ?? "");
  }, []);

  const handleDeleteChatSession = useCallback(
    async (sessionId: string) => {
      try {
        await ipcClient.chatSessionDelete(sessionId);
        setChatSessions((prev) => prev.filter((s) => s.id !== sessionId));
        if (activeSessionId === sessionId) {
          setActiveSessionId(`chat-${Date.now()}`);
          setChatMessages([]);
        }
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [activeSessionId],
  );

  const handleSaveModelPrefs = useCallback(async (prefs: ModelPreferences) => {
    try {
      const saved = await ipcClient.modelPrefsSave(prefs);
      setModelPrefs((prev) => ({ ...prev, [saved.modelId]: saved }));
    } catch (err) {
      setIpcError(normalizeIpcError(err));
    }
  }, []);

  const handleSaveTrainingExample = useCallback(
    async (params: {
      systemPrompt?: string | null;
      userContent: string;
      assistantContent: string;
      modelId?: string | null;
    }) => {
      try {
        const status = await ipcClient.trainingExampleSave(params);
        setTrainingDataset(status);
      } catch (err) {
        setIpcError(normalizeIpcError(err));
      }
    },
    [],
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

  const handleCheckAppUpdate = useCallback(async (): Promise<AppUpdateInfo | null> => {
    setIpcError(null);
    try {
      return await ipcClient.appCheckUpdate();
    } catch (err) {
      setIpcError(normalizeIpcError(err));
      return null;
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
  const mainNavOrder: readonly NavRouteId[] = [
    "models",
    "discover",
    "downloads",
    "benchmark",
    "hardware",
  ];
  const mainNavItems = mainNavOrder
    .map((id) => NAV_ITEMS.find((item) => item.id === id))
    .filter((item): item is (typeof NAV_ITEMS)[number] => Boolean(item));

  // Real hardware resource telemetry for sidebar donut card (never fake)
  const primaryGpu = hardwareSnapshot?.gpus[0] ?? null;
  const sidebarResource = (() => {
    if (!hardwareSnapshot) {
      return {
        label: t("sidebar.resourceScan"),
        percent: null as number | null,
      };
    }
    const vramTotal = primaryGpu?.totalVramBytes ?? null;
    const vramAvail = primaryGpu?.availableVramBytes ?? null;
    if (
      !hardwareSnapshot.memory.isUnifiedMemory &&
      vramTotal &&
      vramTotal > 0 &&
      vramAvail !== null &&
      vramAvail !== undefined
    ) {
      const pct = Math.min(
        100,
        Math.max(0, Math.round(((vramTotal - vramAvail) / vramTotal) * 100)),
      );
      const shortGpu = primaryGpu?.name
        ? primaryGpu.name
            .replace(/^NVIDIA\s+GeForce\s+/i, "")
            .replace(/^AMD\s+Radeon\s+/i, "")
            .trim()
        : "";
      return {
        label: shortGpu
          ? `${t("sidebar.resourceVram")} · ${shortGpu}`
          : t("sidebar.resourceVram"),
        percent: pct,
      };
    }
    const memTotal = hardwareSnapshot.memory.totalBytes;
    const memAvail = hardwareSnapshot.memory.availableBytes;
    if (memTotal && memTotal > 0 && memAvail !== null && memAvail !== undefined) {
      const pct = Math.min(
        100,
        Math.max(0, Math.round(((memTotal - memAvail) / memTotal) * 100)),
      );
      return {
        label: t("sidebar.resourceRam"),
        percent: pct,
      };
    }
    return {
      label: t("sidebar.resourceScan"),
      percent: null as number | null,
    };
  })();

  const activeModelManifest = installedModels.find(
    (m) => m.id === runtimeStatus.activeModelId,
  );
  const resourceRingRadius = 11;
  const resourceRingCircumference = 2 * Math.PI * resourceRingRadius;
  const resourceRingOffset =
    sidebarResource.percent !== null
      ? resourceRingCircumference -
        (sidebarResource.percent / 100) * resourceRingCircumference
      : resourceRingCircumference;

  const renderPage = () => {
    switch (activeRoute) {
      case "overview":
        return (
          <OverviewPage
            installedCount={installedModels.length}
            installedModels={installedModels}
            activeDownloadsCount={activeDownloadsCount}
            runtimeStatus={runtimeStatus}
            apiServerStatus={apiServerStatus}
            lanWebStatus={lanWebStatus}
            hardwareSnapshot={hardwareSnapshot}
            onNavigate={setActiveRoute}
            onOpenOnboarding={() => setShowOnboarding(true)}
          />
        );
      case "discover":
        return (
          <DiscoverPage
            key={discoverInitialQuery}
            offlineMode={settings.offlineMode}
            initialQuery={discoverInitialQuery}
            hardwareSnapshot={hardwareSnapshot}
            onOpenSettings={() => setActiveRoute("settings")}
            onStartDownload={handleStartDownload}
          />
        );
      case "models":
        return (
          <MyModelsPage
            models={installedModels}
            backends={runtimeBackends}
            assistants={assistants}
            trainingDataset={trainingDataset}
            offlineMode={settings.offlineMode}
            onImportLocal={handleImportLocal}
            onImportOfflineBundle={handleImportOfflineBundle}
            onExportOfflineBundle={handleExportOfflineBundle}
            onCheckUpdate={handleCheckModelUpdate}
            onInstallUpdate={handleInstallRevisionUpdate}
            onInspectGguf={handleInspectGguf}
            onSaveAssistant={handleSaveAssistant}
            onDeleteAssistant={handleDeleteAssistant}
            onLaunchAssistant={handleLaunchAssistant}
            onDeleteModel={handleDeleteModel}
          />
        );
      case "downloads":
        return (
          <DownloadsPage
            jobs={downloadJobs}
            installedModels={installedModels}
            onNavigate={setActiveRoute}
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
            backends={runtimeBackends}
            runtimeStatus={runtimeStatus}
            messages={chatMessages}
            chatSessions={chatSessions}
            activeSessionId={activeSessionId}
            modelPrefs={modelPrefs}
            trainingDataset={trainingDataset}
            isStarting={isStartingRuntime}
            isInstallingRuntime={isInstallingRuntime}
            offlineMode={settings.offlineMode}
            isGenerating={activeRequestId !== null}
            onStartModel={handleStartModel}
            onStopModel={handleStopModel}
            onInstallRuntime={handleInstallRuntime}
            onRescanRuntime={handleRescanRuntime}
            onSendMessage={handleSendMessage}
            onCancelGeneration={handleCancelGeneration}
            onClearChat={handleNewChatSession}
            onSelectSession={handleSelectChatSession}
            onDeleteSession={handleDeleteChatSession}
            onSaveModelPrefs={handleSaveModelPrefs}
            onSaveTrainingExample={handleSaveTrainingExample}
            chatWidgetEnabled={Boolean(settings.chatWidgetEnabled)}
            onOpenWidget={() => {
              void ipcClient.widgetOpen().catch((err) => {
                setIpcError(normalizeIpcError(err));
              });
            }}
            onGoToModels={() => setActiveRoute("models")}
          />
        );
      case "hardware":
        return (
          <HardwarePage
            snapshot={hardwareSnapshot}
            backends={runtimeBackends}
            isScanning={isScanningHardware}
            error={hardwareError}
            onScan={handleHardwareScan}
            onOpenDiscover={(query) => {
              setDiscoverInitialQuery(query);
              setActiveRoute("discover");
            }}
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
      case "aiEngine":
        return (
          <AiEnginePage
            runtimeStatus={runtimeStatus}
            backends={runtimeBackends}
            hardwareSnapshot={hardwareSnapshot}
            offlineMode={settings.offlineMode}
            isInstalling={isInstallingRuntime}
            onInstallRuntime={handleInstallRuntime}
            onRescanRuntime={handleRescanRuntime}
            onGoToHardware={() => setActiveRoute("hardware")}
          />
        );
      case "apiServer":
        return (
          <ApiServerPage
            section="api"
            status={apiServerStatus}
            lanWebStatus={lanWebStatus}
            onStart={handleStartApiServer}
            onStop={handleStopApiServer}
            onRotateKey={handleRotateApiKey}
          />
        );
      case "lanWeb":
        return (
          <ApiServerPage
            section="lan"
            status={apiServerStatus}
            lanWebStatus={lanWebStatus}
            onStart={handleStartApiServer}
            onStop={handleStopApiServer}
            onRotateKey={handleRotateApiKey}
            onStartLanWeb={async (port) => {
              try {
                setLanWebStatus(await ipcClient.lanWebStart(port));
              } catch (err) {
                setIpcError(normalizeIpcError(err));
              }
            }}
            onStopLanWeb={async () => {
              try {
                setLanWebStatus(await ipcClient.lanWebStop());
              } catch (err) {
                setIpcError(normalizeIpcError(err));
              }
            }}
            onRotateLanPin={async () => {
              try {
                setLanWebStatus(await ipcClient.lanWebRotatePin());
              } catch (err) {
                setIpcError(normalizeIpcError(err));
              }
            }}
          />
        );
      case "settings":
        return (
          <SettingsPage
            settings={settings}
            hfTokenConfigured={hfTokenConfigured}
            onUpdateSettings={handleUpdateSettings}
            onSaveHfToken={handleSaveHfToken}
            onRemoveHfToken={handleRemoveHfToken}
            onClearCatalogCache={handleClearCatalogCache}
            onExportBackup={async () => {
              try {
                return await ipcClient.workspaceBackupExport();
              } catch (err) {
                setIpcError(normalizeIpcError(err));
                return null;
              }
            }}
            onImportBackup={async (backupDir) => {
              try {
                const res = await ipcClient.workspaceBackupImport(backupDir);
                const [reloadedSettings, reloadedChats, reloadedAssts] =
                  await Promise.all([
                    ipcClient.settingsGet(),
                    ipcClient.chatSessionsList(),
                    ipcClient.assistantsList(),
                  ]);
                setSettings(reloadedSettings);
                setChatSessions(reloadedChats);
                setAssistants(reloadedAssts);
                void i18n.changeLanguage(reloadedSettings.language);
                return res;
              } catch (err) {
                setIpcError(normalizeIpcError(err));
                return null;
              }
            }}
          />
        );
      case "about":
        return (
          <AboutPage
            appInfo={appInfo}
            offlineMode={settings.offlineMode}
            resolvedTheme={resolvedTheme}
            onCheckAppUpdate={handleCheckAppUpdate}
          />
        );
    }
  };

  return (
    <div className="flex h-full w-full gap-2.5 overflow-hidden bg-[var(--bg-canvas)] p-2.5 text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[var(--accent-primary)] focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-[var(--accent-primary-fg)]"
      >
        {t("actions.skipToContent")}
      </a>

      {/* Floating Rounded Sidebar */}
      <aside className="nb-glass-sidebar flex w-[264px] shrink-0 flex-col justify-between overflow-hidden rounded-[20px] select-none">
        <div className="flex min-h-0 flex-1 flex-col px-3 pt-3">
          {/* Brand Header Row */}
          <div
            data-tauri-drag-region
            className="mb-6 flex shrink-0 items-center justify-between gap-2 px-1"
          >
            <button
              type="button"
              onClick={() => setActiveRoute("overview")}
              title={t("brand.name")}
              className="flex min-w-0 items-center gap-2.5 text-left"
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] shadow-xs ${
                  resolvedTheme === "dark"
                    ? "bg-[#133930]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <img
                  src={
                    resolvedTheme === "dark"
                      ? "/brand/mark-dark.svg"
                      : "/brand/mark-light.svg"
                  }
                  alt={t("brand.name")}
                  className="h-5 w-5 object-contain"
                />
              </span>
              <span className="flex min-w-0 flex-col leading-none">
                <span className="font-display truncate text-[15px] font-bold tracking-[0.06em] text-[var(--text-primary)]">
                  TARKON
                </span>
                <span className="mt-0.5 truncate text-[10px] font-medium tracking-wide text-[var(--text-muted)]">
                  by NidusByte
                </span>
              </span>
            </button>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label={t("nav.downloads")}
                title={t("nav.downloads")}
                onClick={() => setActiveRoute("downloads")}
                className="relative flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {activeDownloadsCount > 0 ? (
                  <span
                    className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-rose-500"
                    aria-hidden="true"
                  />
                ) : null}
              </button>

              <button
                type="button"
                aria-label={t("commandPalette.triggerLabel")}
                title={`${t("commandPalette.triggerLabel")} (Ctrl+K)`}
                onClick={() => setCommandPaletteOpen(true)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Primary Top Actions: Full-Width Overview & Quick Chat */}
          <div className="mb-3 shrink-0 space-y-0.5">
            <button
              type="button"
              aria-label={t("nav.overview")}
              aria-current={activeRoute === "overview" ? "page" : undefined}
              onClick={() => setActiveRoute("overview")}
              className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-left text-[13.5px] font-medium transition-colors ${
                activeRoute === "overview"
                  ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Home className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
              <span className="truncate">{t("nav.overview")}</span>
            </button>

            <button
              type="button"
              aria-label={t("nav.playground")}
              aria-current={activeRoute === "playground" ? "page" : undefined}
              onClick={() => setActiveRoute("playground")}
              className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-left text-[13.5px] font-medium transition-colors ${
                activeRoute === "playground"
                  ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Sparkles className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
              <span className="truncate">{t("sidebar.quickAsk")}</span>
            </button>
          </div>

          {/* Scrollable Navigation + Spaces */}
          <nav
            aria-label={t("nav.ariaLabel")}
            className="flex-1 space-y-4 overflow-y-auto pr-0.5"
          >
            {/* Primary Nav List */}
            <ul className="space-y-0.5">
              {mainNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                const badgeCount =
                  item.id === "models" && installedModels.length > 0
                    ? installedModels.length
                    : item.id === "downloads" && activeDownloadsCount > 0
                      ? activeDownloadsCount
                      : null;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-label={t(item.labelKey)}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setActiveRoute(item.id)}
                      className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-left text-[13.5px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className="h-4 w-4 shrink-0 opacity-80"
                          aria-hidden="true"
                        />
                        <span className="truncate">{t(item.labelKey)}</span>
                      </span>

                      {badgeCount !== null ? (
                        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                          {badgeCount}
                        </span>
                      ) : item.id === "discover" ? (
                        <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                          HF
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Spaces & Live Services (Opens Dedicated Pages) */}
            <div>
              <p className="mb-1.5 px-3 text-xs font-medium text-[var(--text-muted)]">
                {t("sidebar.sectionSpaces")}
              </p>
              <ul className="space-y-0.5" aria-label={t("sidebar.sectionSpaces")}>
                <li>
                  <button
                    type="button"
                    aria-label={t("nav.aiEngine")}
                    aria-current={
                      activeRoute === "aiEngine" ? "page" : undefined
                    }
                    onClick={() => setActiveRoute("aiEngine")}
                    className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                      activeRoute === "aiEngine"
                        ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                        <Play className="ml-0.5 h-2.5 w-2.5 fill-current" aria-hidden="true" />
                      </span>
                      <span className="truncate">
                        {t("sidebar.runtimeEngine")}
                      </span>
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        runtimeStatus.state === "running"
                          ? "font-semibold text-[var(--status-live-fg)]"
                          : runtimeStatus.state === "not_installed"
                            ? "text-[var(--status-warn-fg)]"
                            : "text-[var(--accent-primary)]"
                      }`}
                    >
                      {runtimeStatus.state === "running"
                        ? t("sidebar.liveTag")
                        : runtimeStatus.state === "not_installed"
                          ? t("sidebar.setupTag")
                          : t("sidebar.readyTag")}
                    </span>
                  </button>
                </li>

                <li>
                  <button
                    type="button"
                    aria-label={t("nav.apiServer")}
                    aria-current={
                      activeRoute === "apiServer" ? "page" : undefined
                    }
                    onClick={() => setActiveRoute("apiServer")}
                    className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                      activeRoute === "apiServer"
                        ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-xs">
                        <Server className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span className="truncate">
                        {t("sidebar.localApi")} · {apiServerStatus.port}
                      </span>
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        apiServerStatus.running
                          ? "font-semibold text-[var(--status-live-fg)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {apiServerStatus.running
                        ? t("sidebar.liveTag")
                        : t("sidebar.offTag")}
                    </span>
                  </button>
                </li>

                <li>
                  <button
                    type="button"
                    aria-label={t("nav.lanWeb")}
                    aria-current={activeRoute === "lanWeb" ? "page" : undefined}
                    onClick={() => setActiveRoute("lanWeb")}
                    className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                      activeRoute === "lanWeb"
                        ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-lime-600 to-emerald-700 text-white shadow-xs">
                        <Globe className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span className="truncate">
                        {t("sidebar.lanWeb")} · {lanWebStatus.port}
                      </span>
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        lanWebStatus.running
                          ? "font-semibold text-[var(--status-live-fg)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {lanWebStatus.running
                        ? t("sidebar.liveTag")
                        : t("sidebar.offTag")}
                    </span>
                  </button>
                </li>

                <li>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.offlineMode}
                    onClick={() =>
                      void handleUpdateSettings({
                        offlineMode: !settings.offlineMode,
                      })
                    }
                    className="flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white shadow-xs ${
                          settings.offlineMode
                            ? "bg-gradient-to-br from-amber-500 to-orange-600"
                            : "bg-gradient-to-br from-purple-500 to-violet-600"
                        }`}
                      >
                        <Shield className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span className="truncate">{t("status.offlineOn")}</span>
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        settings.offlineMode
                          ? "text-[var(--status-warn-fg)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {settings.offlineMode
                        ? t("sidebar.onTag")
                        : t("sidebar.offTag")}
                    </span>
                  </button>
                </li>
              </ul>
            </div>
          </nav>
        </div>

        {/* Bottom Block: Real Hardware Donut Card + Utility Links */}
        <div className="shrink-0 space-y-2 px-3 pt-2 pb-2.5">
          <button
            type="button"
            onClick={() => setActiveRoute("hardware")}
            className="flex w-full items-center justify-between gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)]"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg
                className="h-6 w-6 shrink-0 -rotate-90"
                viewBox="0 0 28 28"
                aria-hidden="true"
              >
                <circle
                  cx="14"
                  cy="14"
                  r={resourceRingRadius}
                  fill="none"
                  stroke="var(--ring-track)"
                  strokeWidth="3.2"
                />
                {sidebarResource.percent !== null ? (
                  <circle
                    cx="14"
                    cy="14"
                    r={resourceRingRadius}
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={resourceRingCircumference}
                    strokeDashoffset={resourceRingOffset}
                    className="transition-all duration-300"
                  />
                ) : null}
              </svg>
              <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                {sidebarResource.label}
              </span>
            </span>
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {sidebarResource.percent !== null
                ? `${sidebarResource.percent}%`
                : "—"}
            </span>
          </button>

          {/* Compact Utility Links (Oval Pill Style) */}
          <div className="space-y-0.5">
            <button
              type="button"
              aria-label={t("nav.settings")}
              aria-current={activeRoute === "settings" ? "page" : undefined}
              onClick={() => setActiveRoute("settings")}
              className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
                activeRoute === "settings"
                  ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <SettingsIcon className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
              <span className="truncate">{t("nav.settings")}</span>
            </button>

            <button
              type="button"
              aria-label={t("nav.about")}
              aria-current={activeRoute === "about" ? "page" : undefined}
              onClick={() => setActiveRoute("about")}
              className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
                activeRoute === "about"
                  ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Info className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
              <span className="truncate">{t("nav.about")}</span>
            </button>
          </div>
        </div>

        {/* Flush Bottom Version Footer (Aligned pixel-for-pixel with workspace footer) */}
        <div className="flex h-10 shrink-0 items-center justify-center border-t border-[var(--border-subtle)] px-3">
          <span
            title={t("brand.stageBadge")}
            className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)]"
          >
            v{appInfo?.version ?? "1.1.1"}
          </span>
        </div>
      </aside>

      {/* Floating Right Workspace Panel */}
      <div className="nb-shell-workspace flex min-w-0 flex-1 flex-col overflow-hidden rounded-[20px]">
        <header
          data-tauri-drag-region
          className="flex h-14 shrink-0 select-none items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {t(`pages.${activeRoute}.title`)}
            </span>

            {runtimeStatus.state === "running" ? (
              <button
                type="button"
                onClick={() => setActiveRoute("playground")}
                className="hidden items-center gap-1.5 rounded-full bg-[var(--status-live-bg)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-live-fg)] transition-opacity hover:opacity-85 sm:inline-flex"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-current animate-pulse"
                  aria-hidden="true"
                />
                <span className="max-w-[200px] truncate">
                  {activeModelManifest?.repoId ??
                    runtimeStatus.activeModelId ??
                    t("sidebar.runtimeEngine")}
                </span>
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="nb-glass-pill inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Search
                className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <span className="hidden md:inline">
                {t("commandPalette.triggerLabel")}
              </span>
              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute("discover")}
              className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("actions.addModel")}</span>
            </button>

            <WindowControls />
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-5xl space-y-6">
            <div className="min-h-[54px]">
              <h1 className="font-display text-2xl leading-tight font-bold text-[var(--text-primary)]">
                {t(`pages.${activeRoute}.title`)}
              </h1>
              <p className="mt-1 text-sm leading-snug text-[var(--text-secondary)]">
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

            <div key={activeRoute} className="nb-page-enter">
              {renderPage()}
            </div>
          </div>
        </main>

        <footer className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-6 text-[11px] text-[var(--text-muted)]">
          <span className="min-w-0 truncate">{t("status.privacyNote")}</span>
          <span className="hidden shrink-0 font-mono sm:inline">
            {t("brand.motto")}
          </span>
        </footer>
      </div>

      <CommandPalette
        open={commandPaletteOpen}
        models={installedModels}
        resolvedTheme={resolvedTheme}
        offlineMode={settings.offlineMode}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={(route) => setActiveRoute(route)}
        onToggleTheme={() =>
          void handleUpdateSettings({
            theme: resolvedTheme === "dark" ? "light" : "dark",
          })
        }
        onToggleOffline={() =>
          void handleUpdateSettings({
            offlineMode: !settings.offlineMode,
          })
        }
      />

      {showOnboarding ? (
        <OnboardingModal
          settings={settings}
          resolvedTheme={resolvedTheme}
          hardwareSnapshot={hardwareSnapshot}
          isScanningHardware={isScanningHardware}
          onUpdateSettings={handleUpdateSettings}
          onScanHardware={handleHardwareScan}
          onComplete={finishOnboarding}
          onSkip={() => finishOnboarding(undefined)}
        />
      ) : null}
    </div>
  );
}

export default App;
