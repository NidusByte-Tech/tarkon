import { useState } from "react";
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
  Loader2,
  RefreshCw,
  Wrench,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { ipcClient } from "@/lib/ipc/client";
import type {
  HardwareSnapshot,
  RuntimeBackendInfo,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface AiEnginePageProps {
  runtimeStatus: RuntimeStatusSnapshot;
  backends: RuntimeBackendInfo[];
  hardwareSnapshot: HardwareSnapshot | null;
  offlineMode: boolean;
  isInstalling: boolean;
  onInstallRuntime: () => Promise<void>;
  onRescanRuntime: () => Promise<void>;
  onGoToHardware: () => void;
}

const LLAMA_RELEASES_URL = "https://github.com/ggml-org/llama.cpp/releases";

export function AiEnginePage({
  runtimeStatus,
  backends,
  hardwareSnapshot,
  offlineMode,
  isInstalling,
  onInstallRuntime,
  onRescanRuntime,
  onGoToHardware,
}: AiEnginePageProps) {
  const { t } = useTranslation();
  const [isRescanning, setIsRescanning] = useState(false);
  const [copiedDir, setCopiedDir] = useState(false);

  const isInstalled = runtimeStatus.state !== "not_installed";
  const isRunning = runtimeStatus.state === "running";
  const runtimeDir = runtimeStatus.managedRuntimeDir ?? null;

  const statusBadge = (() => {
    switch (runtimeStatus.state) {
      case "running":
        return {
          label: t("pages.aiEngine.stateRunning"),
          cls: "border-[var(--border-accent-soft)] bg-[var(--status-live-bg)] text-[var(--status-live-fg)]",
        };
      case "stopped":
        return {
          label: t("pages.aiEngine.stateReady"),
          cls: "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
        };
      case "starting":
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

  return (
    <div className="space-y-5">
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
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                {isInstalling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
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
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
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
            <p className="mt-1 font-mono text-xs font-semibold uppercase text-[var(--text-primary)]">
              {runtimeStatus.backend}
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
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("pages.aiEngine.offlineNotice")}</span>
          </div>
        ) : null}

        {runtimeStatus.lastError ? (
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
            {backends.map((backend) => (
              <li
                key={backend.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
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
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {backend.installHint}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      backend.available
                        ? "bg-[var(--status-live-bg)] text-[var(--status-live-fg)]"
                        : "bg-[var(--status-muted-bg)] text-[var(--text-muted)]"
                    }`}
                  >
                    {backend.available
                      ? t("pages.aiEngine.backendAvailable")
                      : t("pages.aiEngine.backendMissing")}
                  </span>
                </div>

                {backend.binaryPath ? (
                  <p
                    title={backend.binaryPath}
                    className="truncate font-mono text-[10px] text-[var(--text-muted)]"
                  >
                    {backend.binaryPath}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-xs text-[var(--text-secondary)]">
            {t("pages.aiEngine.dependenciesEmpty")}
          </p>
        )}
      </section>

      {/* Manual Installation Steps */}
      <section
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex items-center gap-2">
          <Wrench
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            {t("pages.aiEngine.manualTitle")}
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {t("pages.aiEngine.manualSubtitle")}
        </p>

        <ol className="mt-4 space-y-3 text-xs text-[var(--text-secondary)]">
          <li className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] font-mono text-[11px] font-bold text-[var(--accent-primary)]">
              1
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-[var(--text-primary)]">
                {t("pages.aiEngine.manualStep1Title")}
              </p>
              <p className="mt-0.5 leading-relaxed">
                {t("pages.aiEngine.manualStep1Body")}
              </p>
              <button
                type="button"
                onClick={() => void ipcClient.openExternalUrl(LLAMA_RELEASES_URL)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span>github.com/ggml-org/llama.cpp/releases</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </li>

          <li className="flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] font-mono text-[11px] font-bold text-[var(--accent-primary)]">
              2
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-[var(--text-primary)]">
                {t("pages.aiEngine.manualStep2Title")}
              </p>
              <p className="mt-0.5 leading-relaxed">
                {t("pages.aiEngine.manualStep2Body")}
              </p>
              {runtimeDir ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <FolderOpen
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--text-primary)]">
                    {runtimeDir}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(runtimeDir);
                      setCopiedDir(true);
                      window.setTimeout(() => setCopiedDir(false), 1600);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {copiedDir ? (
                      <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedDir ? t("actions.copied") : t("actions.copy")}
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
                {t("pages.aiEngine.manualStep3Title")}
              </p>
              <p className="mt-0.5 leading-relaxed">
                {t("pages.aiEngine.manualStep3Body")}
              </p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
