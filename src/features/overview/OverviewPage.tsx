import {
  ArrowRight,
  Box,
  Compass,
  Cpu,
  Download,
  Play,
  Rocket,
  Server,
  Terminal,
  Wifi,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NavRouteId } from "@/app/navigation";
import { formatBytes } from "@/lib/format/bytes";
import type {
  ApiServerStatus,
  HardwareSnapshot,
  InstalledModelManifest,
  LanWebStatus,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface OverviewPageProps {
  installedCount: number;
  installedModels?: InstalledModelManifest[];
  activeDownloadsCount: number;
  runtimeStatus: RuntimeStatusSnapshot;
  apiServerStatus: ApiServerStatus;
  lanWebStatus?: LanWebStatus;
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
  return Math.min(
    100,
    Math.max(0, Math.round(((total - available) / total) * 100)),
  );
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
  const radius = 25;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent ?? 0;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-left">
      <div className="relative h-16 w-16 shrink-0">
        <svg
          viewBox="0 0 64 64"
          className="h-16 w-16 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="var(--ring-track)"
            strokeWidth="5.5"
          />
          {percent !== null ? (
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              stroke={accentColor}
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          ) : null}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
          {percent !== null ? `${percent}%` : "—"}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </p>
        <p
          title={detail}
          className="mt-1 truncate font-mono text-xs font-medium text-[var(--text-primary)]"
        >
          {detail}
        </p>
      </div>
    </div>
  );
}

export function OverviewPage({
  installedCount,
  installedModels = [],
  activeDownloadsCount,
  runtimeStatus,
  apiServerStatus,
  lanWebStatus,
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
  const isRuntimeRunning = runtimeStatus.state === "running";
  const activeModel = installedModels.find(
    (m) => m.id === runtimeStatus.activeModelId,
  );

  const hwBadges: string[] = [];
  if (hardwareSnapshot?.cpu.physicalCores) {
    hwBadges.push(
      `${hardwareSnapshot.cpu.physicalCores}C / ${hardwareSnapshot.cpu.logicalCores ?? hardwareSnapshot.cpu.physicalCores}T`,
    );
  }
  if (hardwareSnapshot?.memory.memoryType) {
    hwBadges.push(
      hardwareSnapshot.memory.speedMhz
        ? `${hardwareSnapshot.memory.memoryType} • ${hardwareSnapshot.memory.speedMhz} MHz`
        : hardwareSnapshot.memory.memoryType,
    );
  }
  if (hardwareSnapshot?.targetDisk.mediaType) {
    hwBadges.push(hardwareSnapshot.targetDisk.mediaType);
  }

  return (
    <div className="space-y-4">
      {/* Showcase Hero Command Strip */}
      <section
        className="relative overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
        style={{
          boxShadow: "var(--shadow-card)",
          backgroundImage:
            "linear-gradient(125deg, var(--accent-primary-soft) 0%, transparent 52%)",
        }}
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="min-w-0 flex-1 space-y-1 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-2 w-2 rounded-full bg-[var(--accent-primary)] ${
                  isRuntimeRunning ? "animate-pulse" : ""
                }`}
                aria-hidden="true"
              />
              <span className="font-mono text-[11px] font-semibold text-[var(--accent-primary)]">
                {isRuntimeRunning
                  ? `${activeModel?.repoId ?? runtimeStatus.activeModelId ?? t("pages.apiServer.running")}${
                      runtimeStatus.backend
                        ? ` • ${runtimeStatus.backend.toUpperCase()}`
                        : ""
                    }`
                  : t("pages.overview.heroReadyStatus")}
              </span>
            </div>
            <p className="max-w-md text-left text-xs leading-snug text-[var(--text-secondary)]">
              {t("pages.overview.quickActionsBody")}
            </p>
          </div>

          <div className="flex shrink-0 flex-nowrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onNavigate("discover")}
              className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent bg-[var(--accent-primary)] px-3.5 text-[11px] leading-none font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
            >
              <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("actions.openDiscover")}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate("playground")}
              className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-[11px] leading-none font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <Terminal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("actions.openPlayground")}</span>
            </button>

            {onOpenOnboarding ? (
              <button
                type="button"
                onClick={onOpenOnboarding}
                title={t("actions.openOnboarding")}
                aria-label={t("actions.openOnboarding")}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Row 1: Full-Width Hardware Profile Card */}
      <article
        className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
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
                <span className="rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-semibold uppercase text-[var(--accent-primary)]">
                  {hardwareSnapshot.capabilities.recommendedBackend}
                </span>
                {primaryGpu?.name ? (
                  <span
                    title={primaryGpu.name}
                    className="max-w-[260px] truncate text-[var(--text-muted)]"
                  >
                    {primaryGpu.name}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {hardwareSnapshot ? (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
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
            <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("pages.overview.hardwareCardEmpty")}
            </p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {hwBadges.map((badge) => (
              <span
                key={badge}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
              >
                {badge}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onNavigate("hardware")}
            className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            <span>{t("actions.openHardware")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>

      {/* Row 2: Installed Models (col-span-7, compact 3-row fit + Downloads link) + Stacked Local API & LAN Web (col-span-5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <article
          className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-7"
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
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                {installedCount}
              </span>
            </div>

            {topModels.length > 0 ? (
              <ul className="mt-2.5 space-y-1.5">
                {topModels.map((model) => {
                  const isActive =
                    isRuntimeRunning && runtimeStatus.activeModelId === model.id;
                  return (
                    <li key={model.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate("playground")}
                        title={t("pages.overview.openInPlayground")}
                        className={`group flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors ${
                          isActive
                            ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            title={model.repoId}
                            className="truncate text-xs font-medium leading-tight text-[var(--text-primary)]"
                          >
                            {model.repoId}
                          </p>
                          <p className="mt-0.5 font-mono text-[10px] leading-tight text-[var(--text-muted)]">
                            {(model.format ?? "gguf").toUpperCase()}
                            {model.quantization
                              ? ` • ${model.quantization}`
                              : ""}
                            {" • "}
                            {formatBytes(model.totalSizeBytes, unknown)}
                          </p>
                        </div>
                        {isActive ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)] animate-pulse" />
                        ) : (
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors group-hover:border-[var(--accent-primary)] group-hover:text-[var(--accent-primary)]">
                            <Play
                              className="ml-0.5 h-3 w-3"
                              aria-hidden="true"
                            />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                {installedCount > 0
                  ? t("pages.overview.modelsCardReady", {
                      count: installedCount,
                    })
                  : t("pages.overview.modelsCardEmpty")}
              </p>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2.5">
            <button
              type="button"
              onClick={() =>
                onNavigate(isRuntimeRunning ? "playground" : "models")
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              <span>
                {isRuntimeRunning
                  ? t("actions.openPlayground")
                  : t("actions.openModels")}
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("downloads")}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-primary)] hover:underline"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("actions.openDownloads")}</span>
              {activeDownloadsCount > 0 ? (
                <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                  {activeDownloadsCount}
                </span>
              ) : null}
            </button>
          </div>
        </article>

        <div className="flex flex-col gap-4 lg:col-span-5">
          <article
            className="flex flex-1 flex-col justify-between gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Server
                    className="h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t("pages.overview.apiCardTitle")}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    apiServerStatus.running
                      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]"
                  }`}
                >
                  {apiServerStatus.running
                    ? t("pages.apiServer.running")
                    : t("pages.apiServer.stopped")}
                </span>
              </div>
              <p className="mt-2 truncate text-xs text-[var(--text-secondary)]">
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
              className="inline-flex items-center gap-1 self-start text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              <span>{t("nav.apiServer")}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </article>

          <article
            className="flex flex-1 flex-col justify-between gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Wifi
                    className="h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t("pages.overview.lanCardTitle")}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    lanWebStatus?.running
                      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]"
                  }`}
                >
                  {lanWebStatus?.running
                    ? t("pages.apiServer.running")
                    : t("pages.apiServer.stopped")}
                </span>
              </div>
              <p className="mt-2 truncate text-xs text-[var(--text-secondary)]">
                {lanWebStatus?.running
                  ? t("pages.overview.lanRunningNotice", {
                      url: lanWebStatus.url,
                      clients: lanWebStatus.activeClients.length,
                    })
                  : t("pages.overview.lanStoppedNotice")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("lanWeb")}
              className="inline-flex items-center gap-1 self-start text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              <span>{t("nav.lanWeb")}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </article>
        </div>
      </div>
    </div>
  );
}
