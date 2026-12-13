import {
  Cpu,
  HardDrive,
  Info,
  MemoryStick,
  Monitor,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import type {
  AppError,
  Confidence,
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

export function HardwarePage({
  snapshot,
  backends = [],
  isScanning,
  error,
  onScan,
}: HardwarePageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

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
              className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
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

  const memPercent =
    snapshot.memory.totalBytes && snapshot.memory.availableBytes !== null
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((snapshot.memory.totalBytes - snapshot.memory.availableBytes) /
                snapshot.memory.totalBytes) *
                100,
            ),
          ),
        )
      : null;

  return (
    <div className="space-y-6">
      {/* Top Action & Meta Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono font-medium ${confidenceBadgeClass(snapshot.confidence)}`}
          >
            {t("pages.hardware.confidenceLabel")}:{" "}
            {t(`pages.hardware.confidence.${snapshot.confidence}`)}
          </span>
          <span className="font-mono text-[var(--text-muted)]">
            {t("pages.hardware.backendLabel")}:{" "}
            <strong className="uppercase text-[var(--text-primary)]">
              {snapshot.capabilities.recommendedBackend}
            </strong>
          </span>
          <span className="font-mono text-[var(--text-muted)]">
            {t("pages.hardware.capturedAtLabel")}: {snapshot.capturedAt}
          </span>
        </div>

        <button
          type="button"
          disabled={isScanning}
          onClick={() => void onScan(true)}
          className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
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
      </div>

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

      {/* CPU + Memory Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("pages.hardware.cpuSection")}
            </h2>
            <Cpu
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>

          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.cpuModel")}
              </dt>
              <dd className="text-right font-mono text-[var(--text-primary)]">
                {snapshot.cpu.name ?? unknown}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.cores")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {snapshot.cpu.physicalCores ?? unknown} /{" "}
                {snapshot.cpu.logicalCores ?? unknown}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.osLabel")}
              </dt>
              <dd className="text-right font-mono text-[var(--text-primary)]">
                {snapshot.os.name} {snapshot.os.version ?? ""} ({snapshot.os.arch})
              </dd>
            </div>
          </dl>

          <div className="mt-4">
            <p className="text-xs text-[var(--text-muted)]">
              {t("pages.hardware.instructionSets")}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {snapshot.cpu.instructionSets.length > 0 ? (
                snapshot.cpu.instructionSets.map((set) => (
                  <span
                    key={set}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                  >
                    {set}
                  </span>
                ))
              ) : (
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  {unknown}
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("pages.hardware.memorySection")}
            </h2>
            <MemoryStick
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
          </div>

          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.totalRam")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {formatBytes(snapshot.memory.totalBytes, unknown)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.availableRam")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {formatBytes(snapshot.memory.availableBytes, unknown)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.memoryArchitecture")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {snapshot.memory.isUnifiedMemory
                  ? t("pages.hardware.unifiedMemory")
                  : t("pages.hardware.discreteMemory")}
              </dd>
            </div>
          </dl>

          {memPercent !== null ? (
            <div className="mt-4">
              <div className="flex justify-between text-xs text-[var(--text-muted)]">
                <span>{t("pages.hardware.memoryUsage")}</span>
                <span className="font-mono">{memPercent}%</span>
              </div>
              <div
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]"
                role="progressbar"
                aria-valuenow={memPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t("pages.hardware.memoryUsage")}
              >
                <div
                  className="h-full rounded-full bg-[var(--accent-primary)] transition-all"
                  style={{ width: `${memPercent}%` }}
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {/* GPUs Section */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            {t("pages.hardware.gpuSection")}
          </h2>
          <Monitor
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
        </div>

        {snapshot.gpus.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            {t("pages.hardware.noGpuDetected")}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {snapshot.gpus.map((gpu, idx) => (
              <article
                key={`${gpu.name ?? "gpu"}-${idx}`}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      {gpu.name ?? unknown}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] uppercase text-[var(--text-muted)]">
                      {gpu.vendor} • {gpu.backend} • {gpu.source}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${confidenceBadgeClass(gpu.confidence)}`}
                  >
                    {t(`pages.hardware.confidence.${gpu.confidence}`)}
                  </span>
                </div>

                <dl className="mt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--text-muted)]">
                      {t("pages.hardware.totalVram")}
                    </dt>
                    <dd className="font-mono text-[var(--text-primary)]">
                      {gpu.unifiedMemory
                        ? t("pages.hardware.sharedWithRam")
                        : formatBytes(gpu.totalVramBytes, unknown)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--text-muted)]">
                      {t("pages.hardware.availableVram")}
                    </dt>
                    <dd className="font-mono text-[var(--text-primary)]">
                      {gpu.unifiedMemory
                        ? t("pages.hardware.sharedWithRam")
                        : formatBytes(gpu.availableVramBytes, unknown)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--text-muted)]">
                      {t("pages.hardware.driverVersion")}
                    </dt>
                    <dd className="font-mono text-[var(--text-primary)]">
                      {gpu.driverVersion ?? unknown}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Target Disk & Capability Notes */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("pages.hardware.diskSection")}
            </h2>
            <HardDrive
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.targetPath")}
              </dt>
              <dd className="truncate font-mono text-xs text-[var(--text-primary)]">
                {snapshot.targetDisk.targetPath}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.freeSpace")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {formatBytes(snapshot.targetDisk.availableBytes, unknown)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--text-muted)]">
                {t("pages.hardware.totalSpace")}
              </dt>
              <dd className="font-mono text-[var(--text-primary)]">
                {formatBytes(snapshot.targetDisk.totalBytes, unknown)}
              </dd>
            </div>
          </dl>
          {snapshot.targetDisk.totalBytes &&
          snapshot.targetDisk.availableBytes !== null ? (
            <div className="mt-4">
              <div className="flex justify-between text-xs text-[var(--text-muted)]">
                <span>{t("pages.hardware.freeSpace")}</span>
                <span className="font-mono">
                  {Math.round(
                    (snapshot.targetDisk.availableBytes /
                      snapshot.targetDisk.totalBytes) *
                      100,
                  )}
                  %
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
                <div
                  className="h-full rounded-full bg-[var(--accent-secondary)] transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        0,
                        Math.round(
                          ((snapshot.targetDisk.totalBytes -
                            snapshot.targetDisk.availableBytes) /
                            snapshot.targetDisk.totalBytes) *
                            100,
                        ),
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("pages.hardware.notesSection")}
            </h2>
            <Info
              className="h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {snapshot.capabilities.notes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {backends.length > 0 ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            {t("pages.hardware.backendsSection")}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t("pages.hardware.backendsHint")}
          </p>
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
