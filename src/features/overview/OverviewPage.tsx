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
  InstalledModelManifest,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface OverviewPageProps {
  installedCount: number;
  installedModels?: InstalledModelManifest[];
  activeDownloadsCount: number;
  runtimeStatus: RuntimeStatusSnapshot;
  apiServerStatus: ApiServerStatus;
  hardwareSnapshot: HardwareSnapshot | null;
  onNavigate: (route: NavRouteId) => void;
  onOpenOnboarding?: () => void;
}

function calcUsedPercent(
  total: number | null | undefined,
  available: number | null | undefined,
): number | null {
  if (!total || total <= 0 || available === null || available === undefined) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round(((total - available) / total) * 100)));
}

function UsageDonut({
  label,
  percent,
  detail,
  accentColor,
}: {
  label: string;
  percent: number | null;
  detail: string;
  accentColor: string;
}) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent ?? 0;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2.5 text-center">
      <div className="relative h-14 w-14">
        <svg
          viewBox="0 0 60 60"
          className="h-14 w-14 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="30"
            cy="30"
            r={radius}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="5"
          />
          {percent !== null ? (
            <circle
              cx="30"
              cy="30"
              r={radius}
              fill="none"
              stroke={accentColor}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          ) : null}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[11px] font-semibold text-[var(--text-primary)]">
          {percent !== null ? `${percent}%` : "—"}
        </span>
      </div>
      <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </p>
      <p
        title={detail}
        className="mt-0.5 max-w-full truncate font-mono text-[10px] text-[var(--text-secondary)]"
      >
        {detail}
      </p>
    </div>
  );
}

export function OverviewPage({
  installedCount,
  installedModels = [],
  activeDownloadsCount,
  runtimeStatus,
  apiServerStatus,
  hardwareSnapshot,
  onNavigate,
  onOpenOnboarding,
}: OverviewPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const memPercent = calcUsedPercent(
    hardwareSnapshot?.memory.totalBytes,
    hardwareSnapshot?.memory.availableBytes,
  );
  const diskPercent = calcUsedPercent(
    hardwareSnapshot?.targetDisk.totalBytes,
    hardwareSnapshot?.targetDisk.availableBytes,
  );

  const primaryGpu = hardwareSnapshot?.gpus[0] ?? null;
  const vramTotal = primaryGpu?.totalVramBytes ?? null;
  const vramAvail = primaryGpu?.availableVramBytes ?? null;
  const vramPercent = hardwareSnapshot?.memory.isUnifiedMemory
    ? memPercent
    : calcUsedPercent(vramTotal, vramAvail);

  const topModels = installedModels.slice(0, 3);

  return (
    <div className="space-y-4">
      {/* Compact Quick Start Strip */}
      <section
        className="flex min-h-[72px] flex-col justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 md:flex-row md:items-center"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              {t("pages.overview.quickActionsTitle")}
            </span>
          </div>
          <p className="max-w-xl text-xs leading-snug text-[var(--text-secondary)]">
            {t("pages.overview.quickActionsBody")}
          </p>
        </div>

        <div className="grid w-full shrink-0 grid-cols-3 gap-2 md:w-auto">
          <button
            type="button"
            onClick={() => onNavigate("discover")}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-transparent bg-[var(--accent-primary)] bg-clip-padding px-3 text-[11px] leading-none font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] md:w-[138px]"
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("actions.openDiscover")}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("playground")}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[11px] leading-none font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] md:w-[138px]"
          >
            <Terminal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("actions.openPlayground")}</span>
          </button>

          {onOpenOnboarding ? (
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-[11px] leading-none font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:w-[138px]"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t("actions.openOnboarding")}</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* Row 1: Detailed Hardware Profile (Donut Charts) + Installed Models (Top 3) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <article
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("pages.overview.hardwareCardTitle")}
                </span>
              </div>
              {hardwareSnapshot ? (
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-semibold uppercase text-[var(--accent-primary)]">
                    {hardwareSnapshot.capabilities.recommendedBackend}
                  </span>
                  {primaryGpu?.name ? (
                    <span
                      title={primaryGpu.name}
                      className="max-w-[200px] truncate text-[var(--text-muted)]"
                    >
                      {primaryGpu.name}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {hardwareSnapshot ? (
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <UsageDonut
                  label="RAM"
                  percent={memPercent}
                  detail={`${formatBytes(hardwareSnapshot.memory.availableBytes, unknown)} / ${formatBytes(hardwareSnapshot.memory.totalBytes, unknown)}`}
                  accentColor="var(--accent-primary)"
                />
                <UsageDonut
                  label="GPU VRAM"
                  percent={vramPercent}
                  detail={
                    hardwareSnapshot.memory.isUnifiedMemory
                      ? t("pages.hardware.unifiedMemory")
                      : vramTotal !== null
                        ? vramAvail !== null
                          ? `${formatBytes(vramAvail, unknown)} / ${formatBytes(vramTotal, unknown)}`
                          : formatBytes(vramTotal, unknown)
                        : unknown
                  }
                  accentColor="var(--accent-secondary)"
                />
                <UsageDonut
                  label={t("pages.overview.diskShortLabel")}
                  percent={diskPercent}
                  detail={`${formatBytes(hardwareSnapshot.targetDisk.availableBytes, unknown)} / ${formatBytes(hardwareSnapshot.targetDisk.totalBytes, unknown)}`}
                  accentColor="var(--accent-primary)"
                />
              </div>
            ) : (
              <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">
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
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Box
                  className="h-4 w-4 text-[var(--accent-secondary)]"
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("pages.overview.modelsCardTitle")}
                </span>
              </div>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                {installedCount}
              </span>
            </div>

            {topModels.length > 0 ? (
              <ul className="mt-3.5 space-y-2">
                {topModels.map((model) => {
                  const isActive =
                    runtimeStatus.state === "running" &&
                    runtimeStatus.activeModelId === model.id;
                  return (
                    <li
                      key={model.id}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p
                          title={model.repoId}
                          className="truncate text-xs font-medium text-[var(--text-primary)]"
                        >
                          {model.repoId}
                        </p>
                        <p className="font-mono text-[10px] text-[var(--text-muted)]">
                          {(model.format ?? "gguf").toUpperCase()}
                          {model.quantization ? ` • ${model.quantization}` : ""}
                          {" • "}
                          {formatBytes(model.totalSizeBytes, unknown)}
                        </p>
                      </div>
                      {isActive ? (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {installedCount > 0
                  ? t("pages.overview.modelsCardReady", {
                      count: installedCount,
                    })
                  : t("pages.overview.modelsCardEmpty")}
              </p>
            )}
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
      </div>

      {/* Row 2: Narrower Compact Cards for Download Queue & Local API */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <article
          className="flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Download
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.downloadsCardTitle")}
              </span>
              <span className="rounded-full bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                {activeDownloadsCount}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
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
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("actions.openDownloads")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article
          className="flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Server
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.apiCardTitle")}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  apiServerStatus.running
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                }`}
              >
                {apiServerStatus.running
                  ? t("pages.apiServer.running")
                  : t("pages.apiServer.stopped")}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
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
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("nav.apiServer")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>
      </div>
    </div>
  );
}
