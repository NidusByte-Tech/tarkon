import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Loader2,
  RefreshCw,
  Terminal,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
} from "@/components/controlStyles";
import { ModelSlots, type StartingModels } from "@/features/ai-engine/ModelSlots";
import { ipcClient } from "@/lib/ipc/client";
import type {
  HardwareSnapshot,
  InstalledModelManifest,
  ModelSlot,
  RuntimeBackendInfo,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface AiEnginePageProps {
  runtimeStatus: RuntimeStatusSnapshot;
  backends: RuntimeBackendInfo[];
  hardwareSnapshot: HardwareSnapshot | null;
  offlineMode: boolean;
  chatModels: InstalledModelManifest[];
  embeddingModels: InstalledModelManifest[];
  startingModels: StartingModels;
  onStartModel: (slot: ModelSlot, modelId: string) => void;
  onStopModel: (slot: ModelSlot) => void;
  isInstalling: boolean;
  onInstallRuntime: () => Promise<void>;
  onRescanRuntime: () => Promise<void>;
  onGoToHardware: () => void;
}

interface BackendGuideMeta {
  guideKey: "llama_cpp" | "mlx_lm" | "onnxruntime_genai";
  url: string;
  urlLabel: string;
  installCommand?: string;
}

function getBackendGuideMeta(backendId: string): BackendGuideMeta {
  switch (backendId) {
    case "mlx_lm":
      return {
        guideKey: "mlx_lm",
        url: "https://github.com/ml-explore/mlx-lm",
        urlLabel: "github.com/ml-explore/mlx-lm",
        installCommand: "pip install mlx-lm",
      };
    case "onnxruntime_genai":
      return {
        guideKey: "onnxruntime_genai",
        url: "https://github.com/microsoft/onnxruntime-genai",
        urlLabel: "github.com/microsoft/onnxruntime-genai",
        installCommand: "pip install onnxruntime-genai",
      };
    default:
      return {
        guideKey: "llama_cpp",
        url: "https://github.com/ggml-org/llama.cpp/releases",
        urlLabel: "github.com/ggml-org/llama.cpp/releases",
      };
  }
}

export function AiEnginePage({
  runtimeStatus,
  backends,
  hardwareSnapshot,
  offlineMode,
  chatModels,
  embeddingModels,
  startingModels,
  onStartModel,
  onStopModel,
  isInstalling,
  onInstallRuntime,
  onRescanRuntime,
  onGoToHardware,
}: AiEnginePageProps) {
  const { t } = useTranslation();
  const [isRescanning, setIsRescanning] = useState(false);
  const [guideBackend, setGuideBackend] = useState<RuntimeBackendInfo | null>(
    null,
  );
  const [copiedField, setCopiedField] = useState<"dir" | "cmd" | null>(null);

  const isInstalled = runtimeStatus.state !== "not_installed";
  const isRunning = runtimeStatus.state === "running";
  const slots = runtimeStatus.slots ?? [];

  useEffect(() => {
    if (!guideBackend) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setGuideBackend(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [guideBackend]);

  const statusBadge = (() => {
    switch (runtimeStatus.state) {
      case "running":
        return {
          label: t("pages.aiEngine.stateRunning"),
          cls: "border-[var(--border-accent-soft)] bg-[var(--status-live-bg)] text-[var(--status-live-fg)]",
        };
      case "stopped":
      case "ready":
        return {
          label: t("pages.aiEngine.stateReady"),
          cls: "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
        };
      case "starting":
      case "loading":
        return {
          label: t("pages.aiEngine.stateStarting"),
          cls: "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]",
        };
      case "error":
        return {
          label: t("pages.aiEngine.stateError"),
          cls: "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]",
        };
      default:
        return {
          label: t("pages.aiEngine.stateNotInstalled"),
          cls: "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]",
        };
    }
  })();

  async function handleRescanClick() {
    setIsRescanning(true);
    try {
      await onRescanRuntime();
    } finally {
      setIsRescanning(false);
    }
  }

  function copyValue(kind: "dir" | "cmd", value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedField(kind);
    window.setTimeout(() => setCopiedField(null), 1600);
  }

  const activeGuideMeta = guideBackend
    ? getBackendGuideMeta(guideBackend.id)
    : null;
  const activeGuideDir =
    guideBackend?.managedDir ??
    (guideBackend?.id === "llama_cpp"
      ? (runtimeStatus.managedRuntimeDir ?? null)
      : null);

  return (
    <div className="space-y-5">
      {isInstalled && slots.length > 0 ? (
        <ModelSlots
          slots={slots}
          chatModels={chatModels}
          embeddingModels={embeddingModels}
          starting={startingModels}
          onStart={onStartModel}
          onStop={onStopModel}
        />
      ) : null}

      {/* Main Engine Status & Automatic Setup Card */}
      <section
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
              aria-hidden="true"
            >
              <Cpu className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  {t("pages.aiEngine.coreCardTitle")}
                </h2>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.cls}`}
                >
                  {statusBadge.label}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("pages.aiEngine.coreCardBody")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isInstalled ? (
              <button
                type="button"
                disabled={isInstalling || offlineMode}
                onClick={() => void onInstallRuntime()}
                className={BUTTON_PRIMARY}
              >
                {isInstalling ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {isInstalling
                    ? t("pages.aiEngine.installingAction")
                    : t("pages.aiEngine.autoInstallAction")}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={isRescanning}
              onClick={() => void handleRescanClick()}
              className={BUTTON_SECONDARY}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRescanning ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{t("pages.aiEngine.rescanAction")}</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Details Grid */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("pages.aiEngine.activeBackendLabel")}
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-[var(--text-primary)]">
              {runtimeStatus.activeEngineName
                ? `${runtimeStatus.activeEngineName} • `
                : ""}
              <span className="uppercase">{runtimeStatus.backend}</span>
              {hardwareSnapshot?.capabilities.recommendedBackend
                ? ` • ${t("pages.aiEngine.recommendedTag")}: ${hardwareSnapshot.capabilities.recommendedBackend.toUpperCase()}`
                : ""}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("pages.aiEngine.binaryPathLabel")}
            </p>
            <p
              title={runtimeStatus.binaryPath ?? undefined}
              className="mt-1 truncate font-mono text-xs text-[var(--text-primary)]"
            >
              {runtimeStatus.binaryPath ?? t("pages.aiEngine.notDetected")}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("pages.aiEngine.versionLabel")}
            </p>
            <p className="mt-1 truncate font-mono text-xs text-[var(--text-primary)]">
              {runtimeStatus.binaryVersion ??
                (isRunning && runtimeStatus.port
                  ? `127.0.0.1:${runtimeStatus.port}`
                  : "—")}
            </p>
          </div>
        </div>

        {offlineMode && !isInstalled ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn-fg)]">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{t("pages.aiEngine.offlineNotice")}</span>
          </div>
        ) : null}

        {/* A model's own error is on its card. */}
        {runtimeStatus.lastError && !isInstalled ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-3.5 py-2.5 font-mono text-xs text-[var(--status-error-fg)]">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-all">{runtimeStatus.lastError}</span>
          </div>
        ) : null}
      </section>

      {/* Dependency & Acceleration Backends Check */}
      <section
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {t("pages.aiEngine.dependenciesTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {t("pages.aiEngine.dependenciesBody")}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToHardware}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("actions.openHardware")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {backends.length > 0 ? (
          <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {backends.map((backend) => {
              const isActiveEngine = [runtimeStatus, ...slots].some(
                (model) =>
                  model.state === "running" &&
                  model.activeEngineId === backend.id,
              );
              return (
                <li
                  key={backend.id}
                  className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 ${
                    isActiveEngine
                      ? "border-[var(--border-accent-soft)] bg-[var(--bg-surface-elevated)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {backend.available ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-[var(--status-live-fg)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle
                            className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {backend.name}
                        </span>
                        {isActiveEngine ? (
                          <span className="rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2 py-px font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                            {t("pages.aiEngine.backendActive")}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        {backend.installHint}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        backend.available
                          ? "bg-[var(--status-live-bg)] text-[var(--status-live-fg)]"
                          : !backend.platformSupported
                            ? "bg-[var(--status-muted-bg)] text-[var(--text-muted)]"
                            : "bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                      }`}
                    >
                      {backend.available
                        ? t("pages.aiEngine.backendAvailable")
                        : !backend.platformSupported
                          ? t("pages.aiEngine.backendUnsupported")
                          : t("pages.aiEngine.backendMissing")}
                    </span>
                  </div>

                  {/* Supported formats & detected version */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {backend.supportedFormats.map((fmt) => (
                      <span
                        key={fmt}
                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]"
                      >
                        {fmt}
                      </span>
                    ))}
                    {backend.version ? (
                      <span className="ml-auto truncate font-mono text-[10px] text-[var(--text-muted)]">
                        {backend.version}
                      </span>
                    ) : null}
                  </div>

                  {/* Bottom row: path / managed folder on left + Info guide trigger on bottom-right */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="min-w-0 flex-1">
                      {backend.binaryPath ? (
                        <p
                          title={backend.binaryPath}
                          className="truncate font-mono text-[10px] text-[var(--text-muted)]"
                        >
                          {backend.binaryPath}
                        </p>
                      ) : backend.managedDir && backend.platformSupported ? (
                        <p
                          title={backend.managedDir}
                          className="truncate font-mono text-[10px] text-[var(--text-muted)]"
                        >
                          {t("pages.aiEngine.managedDirLabel")}:{" "}
                          {backend.managedDir}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      aria-label={t("pages.aiEngine.installGuideAria", {
                        name: backend.name,
                      })}
                      title={t("pages.aiEngine.installGuideAria", {
                        name: backend.name,
                      })}
                      onClick={() => setGuideBackend(backend)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--accent-primary)]"
                    >
                      <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-4 text-xs text-[var(--text-secondary)]">
            {t("pages.aiEngine.dependenciesEmpty")}
          </p>
        )}
      </section>

      {/* Per-Backend Manual Installation Guide Modal */}
      {guideBackend && activeGuideMeta
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
              onClick={() => setGuideBackend(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={guideBackend.name}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl"
              >
                <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex items-start gap-2.5">
                    <div
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      aria-hidden="true"
                    >
                      <Wrench className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                        {guideBackend.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {t("pages.aiEngine.guideModalSubtitle")}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={t("actions.close")}
                    onClick={() => setGuideBackend(null)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <ol className="mt-4 space-y-3 text-xs text-[var(--text-secondary)]">
                  <li className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                      1
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[var(--text-primary)]">
                        {t(
                          `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step1Title`,
                        )}
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        {t(
                          `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step1Body`,
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          void ipcClient.openExternalUrl(activeGuideMeta.url)
                        }
                        className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        <span>{activeGuideMeta.urlLabel}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>

                  <li className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                      2
                    </span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">
                          {t(
                            `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step2Title`,
                          )}
                        </p>
                        <p className="mt-0.5 leading-relaxed">
                          {t(
                            `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step2Body`,
                          )}
                        </p>
                      </div>

                      {activeGuideMeta.installCommand ? (
                        <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                          <Terminal
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--text-primary)]">
                            {activeGuideMeta.installCommand}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              copyValue("cmd", activeGuideMeta.installCommand!)
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {copiedField === "cmd" ? (
                              <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>
                              {copiedField === "cmd"
                                ? t("actions.copied")
                                : t("actions.copy")}
                            </span>
                          </button>
                        </div>
                      ) : null}

                      {activeGuideDir ? (
                        <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                          <FolderOpen
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--text-primary)]">
                            {activeGuideDir}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyValue("dir", activeGuideDir)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {copiedField === "dir" ? (
                              <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>
                              {copiedField === "dir"
                                ? t("actions.copied")
                                : t("actions.copy")}
                            </span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>

                  <li className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] font-mono text-[11px] font-bold text-[var(--accent-primary)]">
                      3
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[var(--text-primary)]">
                        {t(
                          `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step3Title`,
                        )}
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        {t(
                          `pages.aiEngine.manualGuides.${activeGuideMeta.guideKey}.step3Body`,
                        )}
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
