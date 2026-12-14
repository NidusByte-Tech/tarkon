import { useEffect, useState } from "react";
import {
  Cpu,
  HardDrive,
  Info,
  Layers,
  MemoryStick,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import { ipcClient } from "@/lib/ipc/client";
import type {
  AppError,
  Confidence,
  HardwareIntelligenceSummary,
  HardwareSnapshot,
  RuntimeBackendInfo,
} from "@/lib/ipc/types";

interface HardwarePageProps {
  snapshot: HardwareSnapshot | null;
  backends?: RuntimeBackendInfo[];
  isScanning: boolean;
  error: AppError | null;
  onScan: (force: boolean) => Promise<void>;
}

function confidenceBadgeClass(confidence: Confidence): string {
  switch (confidence) {
    case "high":
      return "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "medium":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "low":
      return "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]";
  }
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

function TelemetryRing({
  percent,
  accentColor,
}: {
  percent: number | null;
  accentColor: string;
}) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent ?? 0;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative h-14 w-14 shrink-0">
      <svg
        viewBox="0 0 56 56"
        className="h-14 w-14 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth="5"
        />
        {percent !== null ? (
          <circle
            cx="28"
            cy="28"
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
  );
}

export function HardwarePage({
  snapshot,
  backends = [],
  isScanning,
  error,
  onScan,
}: HardwarePageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");
  const [intelligence, setIntelligence] =
    useState<HardwareIntelligenceSummary | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    let active = true;
    void ipcClient
      .hardwareIntelligence()
      .then((res) => {
        if (active && res) setIntelligence(res);
      })
      .catch(() => {
        // Ignore in browser preview mode
      });
    return () => {
      active = false;
    };
  }, [snapshot]);

  if (!snapshot) {
    return (
      <div className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-fg)]"
          >
            <p className="font-semibold">{t("errors.ipcTitle")}</p>
            <p className="mt-0.5 font-mono text-xs">
              [{error.code}] {error.message}
            </p>
          </div>
        ) : null}

        <EmptyState
          icon={Cpu}
          title={t("pages.hardware.emptyTitle")}
          description={t("pages.hardware.emptyBody")}
          stageTag={t("pages.hardware.stageTag")}
          action={
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void onScan(true)}
              className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border border-transparent bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>
                {isScanning
                  ? t("pages.hardware.scanning")
                  : t("pages.hardware.scanNow")}
              </span>
            </button>
          }
        />
      </div>
    );
  }

  const memPercent = calcUsedPercent(
    snapshot.memory.totalBytes,
    snapshot.memory.availableBytes,
  );
  const diskPercent = calcUsedPercent(
    snapshot.targetDisk.totalBytes,
    snapshot.targetDisk.availableBytes,
  );
  const primaryGpu = snapshot.gpus[0] ?? null;
  const vramPercent = snapshot.memory.isUnifiedMemory
    ? memPercent
    : calcUsedPercent(
        primaryGpu?.totalVramBytes,
        primaryGpu?.availableVramBytes,
      );

  return (
    <div className="space-y-5">
      {/* Top Executive Telemetry Bar */}
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-3 py-1 font-mono text-[11px] font-semibold uppercase text-[var(--accent-primary)]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{snapshot.capabilities.recommendedBackend}</span>
          </span>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium ${confidenceBadgeClass(snapshot.confidence)}`}
          >
            {t("pages.hardware.confidenceLabel")}:{" "}
            {t(`pages.hardware.confidence.${snapshot.confidence}`)}
          </span>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
            {snapshot.os.name}
            {snapshot.os.version ? ` ${snapshot.os.version}` : ""} •{" "}
            {snapshot.os.arch}
          </span>
          <span className="hidden font-mono text-[11px] text-[var(--text-muted)] xl:inline">
            {t("pages.hardware.capturedAtLabel")}: {snapshot.capturedAt}
          </span>
        </div>

        <button
          type="button"
          disabled={isScanning}
          onClick={() => void onScan(true)}
          className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>
            {isScanning
              ? t("pages.hardware.scanning")
              : t("pages.hardware.rescan")}
          </span>
        </button>
      </section>

      {error ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-fg)]"
        >
          <p className="font-semibold">{t("errors.ipcTitle")}</p>
          <p className="mt-0.5 font-mono text-xs">
            [{error.code}] {error.message}
          </p>
        </div>
      ) : null}

      {/* 4-Column KPI Telemetry Dashboard Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* CPU Telemetry KPI */}
        <article
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.hardware.cpuModel")}
            </span>
            <Cpu
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3">
            <p className="font-mono text-xl font-bold text-[var(--text-primary)]">
              {snapshot.cpu.physicalCores ?? unknown}C /{" "}
              {snapshot.cpu.logicalCores ?? unknown}T
            </p>
            <p
              title={snapshot.cpu.name ?? unknown}
              className="mt-1 truncate text-xs text-[var(--text-secondary)]"
            >
              {snapshot.cpu.name ?? unknown}
            </p>
          </div>
          {snapshot.cpu.instructionSets.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1">
              {snapshot.cpu.instructionSets.slice(0, 4).map((isa) => (
                <span
                  key={isa}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                >
                  {isa}
                </span>
              ))}
            </div>
          ) : null}
        </article>

        {/* System Memory Telemetry KPI */}
        <article
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.hardware.memorySection")}
            </span>
            <MemoryStick
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3 flex items-center gap-3.5">
            <TelemetryRing
              percent={memPercent}
              accentColor="var(--accent-primary)"
            />
            <div className="min-w-0 space-y-0.5 font-mono text-xs">
              <p className="truncate font-semibold text-[var(--text-primary)]">
                {formatBytes(snapshot.memory.totalBytes, unknown)}
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {t("pages.hardware.availableRam")}:{" "}
                {formatBytes(snapshot.memory.availableBytes, unknown)}
              </p>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {snapshot.memory.manufacturer || snapshot.memory.model ? (
              <p
                title={[snapshot.memory.manufacturer, snapshot.memory.model]
                  .filter(Boolean)
                  .join(" • ")}
                className="truncate text-[11px] text-[var(--text-secondary)]"
              >
                {[snapshot.memory.manufacturer, snapshot.memory.model]
                  .filter(Boolean)
                  .join(" • ")}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1">
              {snapshot.memory.memoryType ? (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {snapshot.memory.memoryType}
                </span>
              ) : null}
              {snapshot.memory.speedMhz ? (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {snapshot.memory.speedMhz} MHz
                </span>
              ) : null}
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {snapshot.memory.isUnifiedMemory
                  ? t("pages.hardware.unifiedMemory")
                  : t("pages.hardware.discreteMemory")}
              </span>
              {snapshot.memory.swapTotalBytes &&
              snapshot.memory.swapTotalBytes > 0 ? (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Swap {formatBytes(snapshot.memory.swapUsedBytes ?? 0, unknown)}
                  {" / "}
                  {formatBytes(snapshot.memory.swapTotalBytes, unknown)}
                </span>
              ) : null}
              {snapshot.memory.pressureLevel &&
              snapshot.memory.pressureLevel !== "normal" ? (
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    snapshot.memory.pressureLevel === "critical"
                      ? "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]"
                      : "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                  }`}
                >
                  {snapshot.memory.pressureLevel}
                </span>
              ) : null}
            </div>
          </div>
        </article>

        {/* GPU / VRAM Telemetry KPI */}
        <article
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              GPU VRAM
            </span>
            <Monitor
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3 flex items-center gap-3.5">
            <TelemetryRing
              percent={vramPercent}
              accentColor="var(--accent-secondary)"
            />
            <div className="min-w-0 space-y-0.5 font-mono text-xs">
              <p className="truncate font-semibold text-[var(--text-primary)]">
                {snapshot.memory.isUnifiedMemory
                  ? t("pages.hardware.unifiedMemory")
                  : formatBytes(primaryGpu?.totalVramBytes ?? null, unknown)}
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {primaryGpu
                  ? `${t("pages.hardware.availableVram")}: ${formatBytes(primaryGpu.availableVramBytes, unknown)}`
                  : "CPU"}
              </p>
            </div>
          </div>
          <p className="mt-3 truncate font-mono text-[10px] text-[var(--text-muted)]">
            {primaryGpu
              ? `${primaryGpu.vendor.toUpperCase()} • ${primaryGpu.driverVersion ?? unknown}`
              : "CPU Fallback"}
          </p>
        </article>

        {/* Target Storage Telemetry KPI */}
        <article
          className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.hardware.diskSection")}
            </span>
            <HardDrive
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-3 flex items-center gap-3.5">
            <TelemetryRing
              percent={diskPercent}
              accentColor="var(--accent-primary)"
            />
            <div className="min-w-0 space-y-0.5 font-mono text-xs">
              <p className="truncate font-semibold text-[var(--text-primary)]">
                {formatBytes(snapshot.targetDisk.availableBytes, unknown)}
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {t("pages.hardware.totalSpace")}:{" "}
                {formatBytes(snapshot.targetDisk.totalBytes, unknown)}
              </p>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {snapshot.targetDisk.model ? (
              <p
                title={snapshot.targetDisk.model}
                className="truncate text-[11px] text-[var(--text-secondary)]"
              >
                {snapshot.targetDisk.model}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1">
              {snapshot.targetDisk.mediaType ? (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {snapshot.targetDisk.mediaType}
                </span>
              ) : null}
              <span
                title={snapshot.targetDisk.targetPath}
                className="max-w-full truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
              >
                {snapshot.targetDisk.mountPoint ??
                  snapshot.targetDisk.targetPath}
              </span>
            </div>
          </div>
        </article>
      </div>

      {/* Deep-Dive 2-Column Bento: GPUs + Storage Path & Probe Notes */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-7"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {t("pages.hardware.gpuSection")}
            </h2>
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {snapshot.gpus.length}
            </span>
          </div>

          {snapshot.gpus.length === 0 ? (
            <p className="mt-3 rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-4 text-xs text-[var(--text-secondary)]">
              {t("pages.hardware.noGpuDetected")}
            </p>
          ) : (
            <div className="mt-3.5 space-y-3">
              {snapshot.gpus.map((gpu, idx) => (
                <div
                  key={`${gpu.name ?? "gpu"}-${idx}`}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
                        {gpu.name ?? unknown}
                      </p>
                      <p className="font-mono text-[11px] uppercase text-[var(--text-muted)]">
                        {gpu.vendor} • {gpu.backend} • {gpu.source}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${confidenceBadgeClass(gpu.confidence)}`}
                    >
                      {t(`pages.hardware.confidence.${gpu.confidence}`)}
                    </span>
                  </div>

                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
                    <div>
                      <dt className="text-[10px] text-[var(--text-muted)]">
                        {t("pages.hardware.totalVram")}
                      </dt>
                      <dd className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">
                        {gpu.unifiedMemory
                          ? t("pages.hardware.sharedWithRam")
                          : formatBytes(gpu.totalVramBytes, unknown)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[var(--text-muted)]">
                        {t("pages.hardware.availableVram")}
                      </dt>
                      <dd className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">
                        {gpu.unifiedMemory
                          ? t("pages.hardware.sharedWithRam")
                          : formatBytes(gpu.availableVramBytes, unknown)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[var(--text-muted)]">
                        {t("pages.hardware.driverVersion")}
                      </dt>
                      <dd className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">
                        {gpu.driverVersion ?? unknown}
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          )}
        </section>

        <section
          className="flex flex-col justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.hardware.targetPath")}
            </p>
            <p className="mt-1.5 break-all rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
              {snapshot.targetDisk.targetPath}
            </p>
          </div>

          <div>
            <div className="flex items-center gap-1.5">
              <Info
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.hardware.notesSection")}
              </p>
            </div>
            <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {snapshot.capabilities.notes.map((note, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Hardware Intelligence Summary (v1.1.0) */}
      {intelligence ? (
        <section
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {t("pages.hardware.intelligenceTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t("pages.hardware.intelligenceSubtitle")}
              </p>
            </div>
            <Sparkles
              className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("pages.hardware.tierLabel")}
              </p>
              <p className="mt-1 font-display text-sm font-semibold text-[var(--accent-primary)]">
                {t(`pages.hardware.tier.${intelligence.tier}`)}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("pages.hardware.maxParamsLabel")}
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {intelligence.maxRecommendedQ4Params}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("pages.hardware.multiGpuLabel")}
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {intelligence.multiGpuDetected
                  ? t("pages.hardware.multiGpuYes", {
                      count: intelligence.discreteGpuCount,
                    })
                  : t("pages.hardware.multiGpuNo")}
              </p>
            </div>
          </div>

          {intelligence.strengths.length > 0 ||
          intelligence.bottlenecks.length > 0 ? (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {intelligence.strengths.length > 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
                    {t("pages.hardware.strengthsLabel")}
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-[var(--text-secondary)]">
                    {intelligence.strengths.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {intelligence.bottlenecks.length > 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--status-warn-fg)]">
                    {t("pages.hardware.bottlenecksLabel")}
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-[var(--text-secondary)]">
                    {intelligence.bottlenecks.map((item) => (
                      <li key={item}>• {item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Detected Inference Backends (Original 3-Column Layout) */}
      {backends.length > 0 ? (
        <section
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {t("pages.hardware.backendsSection")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t("pages.hardware.backendsHint")}
              </p>
            </div>
            <Layers
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {backends.map((backend) => (
              <div
                key={backend.id}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-display text-xs font-semibold text-[var(--text-primary)]">
                    {backend.name}
                  </p>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                      backend.available
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                    }`}
                  >
                    {backend.available
                      ? t("pages.hardware.backendReady")
                      : backend.platformSupported
                        ? t("pages.hardware.backendMissing")
                        : t("pages.hardware.backendUnsupported")}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {backend.supportedFormats.map((fmt) => (
                    <span
                      key={fmt}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]"
                    >
                      {fmt}
                    </span>
                  ))}
                </div>
                <p className="mt-2 break-all font-mono text-[10px] text-[var(--text-muted)]">
                  {backend.binaryPath ?? backend.installHint}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
