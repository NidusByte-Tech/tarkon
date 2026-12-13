import {
  ArrowRight,
  Box,
  Compass,
  Cpu,
  Download,
  Server,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NavRouteId } from "@/app/navigation";
import { formatBytes } from "@/lib/format/bytes";
import type {
  ApiServerStatus,
  HardwareSnapshot,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface OverviewPageProps {
  installedCount: number;
  activeDownloadsCount: number;
  runtimeStatus: RuntimeStatusSnapshot;
  apiServerStatus: ApiServerStatus;
  hardwareSnapshot: HardwareSnapshot | null;
  onNavigate: (route: NavRouteId) => void;
  onOpenOnboarding?: () => void;
}

export function OverviewPage({
  installedCount,
  activeDownloadsCount,
  runtimeStatus,
  apiServerStatus,
  hardwareSnapshot,
  onNavigate,
  onOpenOnboarding,
}: OverviewPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const memPercent =
    hardwareSnapshot?.memory.totalBytes &&
    hardwareSnapshot.memory.availableBytes !== null
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((hardwareSnapshot.memory.totalBytes -
                hardwareSnapshot.memory.availableBytes) /
                hardwareSnapshot.memory.totalBytes) *
                100,
            ),
          ),
        )
      : null;

  return (
    <div className="space-y-4">
      {/* Compact Quick Start Strip */}
      <section
        className="flex min-h-[76px] flex-col justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 md:flex-row md:items-center"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              {t("pages.overview.quickActionsTitle")}
            </span>
          </div>
          <p className="min-h-[32px] max-w-xl text-xs leading-snug text-[var(--text-secondary)]">
            {t("pages.overview.quickActionsBody")}
          </p>
        </div>

        <div className="grid w-full shrink-0 grid-cols-3 gap-2 md:w-auto">
          <button
            type="button"
            onClick={() => onNavigate("discover")}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-transparent bg-[var(--accent-primary)] bg-clip-padding px-3 text-[11px] leading-none font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] md:w-[126px]"
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("actions.openDiscover")}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("playground")}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[11px] leading-none font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] md:w-[126px]"
          >
            <Terminal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("actions.openPlayground")}</span>
          </button>

          {onOpenOnboarding ? (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[11px] leading-none font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:w-[126px]"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t("actions.openOnboarding")}</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* 4 Balanced Metric Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <article
          className="flex min-h-[188px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.hardwareCardTitle")}
              </span>
              <Cpu
                className="h-4 w-4 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
            </div>

            {hardwareSnapshot ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-xl font-semibold uppercase text-[var(--text-primary)]">
                    {hardwareSnapshot.capabilities.recommendedBackend}
                  </span>
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    {formatBytes(hardwareSnapshot.memory.totalBytes, unknown)}
                  </span>
                </div>
                {memPercent !== null ? (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)]"
                      style={{ width: `${memPercent}%` }}
                    />
                  </div>
                ) : null}
                <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {t("pages.hardware.freeSpace")}:{" "}
                  {formatBytes(
                    hardwareSnapshot.targetDisk.availableBytes,
                    unknown,
                  )}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("pages.overview.hardwareCardEmpty")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate("hardware")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("actions.openHardware")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article
          className="flex min-h-[188px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.modelsCardTitle")}
              </span>
              <Box
                className="h-4 w-4 text-[var(--accent-secondary)]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2.5 font-mono text-2xl font-semibold text-[var(--text-primary)]">
              {installedCount}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {runtimeStatus.state === "running" && runtimeStatus.activeModelId
                ? t("pages.overview.runningModelNotice", {
                    model: runtimeStatus.activeModelId,
                  })
                : installedCount > 0
                  ? t("pages.overview.modelsCardReady", {
                      count: installedCount,
                    })
                  : t("pages.overview.modelsCardEmpty")}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onNavigate(
                runtimeStatus.state === "running" ? "playground" : "models",
              )
            }
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>
              {runtimeStatus.state === "running"
                ? t("actions.openPlayground")
                : t("actions.openModels")}
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article
          className="flex min-h-[188px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.downloadsCardTitle")}
              </span>
              <Download
                className="h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2.5 font-mono text-2xl font-semibold text-[var(--text-primary)]">
              {activeDownloadsCount}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {activeDownloadsCount > 0
                ? t("pages.overview.downloadsActiveNotice", {
                    count: activeDownloadsCount,
                  })
                : t("pages.overview.downloadsCardEmpty")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("downloads")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("actions.openDownloads")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article
          className="flex min-h-[188px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.apiCardTitle")}
              </span>
              <Server
                className="h-4 w-4 text-[var(--accent-secondary)]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2.5 font-mono text-lg font-semibold text-[var(--text-primary)]">
              {apiServerStatus.running
                ? t("pages.apiServer.running")
                : t("pages.apiServer.stopped")}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {apiServerStatus.running
                ? t("pages.overview.apiRunningNotice", {
                    port: apiServerStatus.port,
                  })
                : t("pages.overview.apiStoppedNotice")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("apiServer")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("nav.apiServer")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>
      </div>
    </div>
  );
}
