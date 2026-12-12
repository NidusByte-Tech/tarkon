import { ArrowRight, Box, Cpu, Download, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NavRouteId } from "@/app/navigation";
import { formatBytes } from "@/lib/format/bytes";
import type { HardwareSnapshot, RuntimeStatusSnapshot } from "@/lib/ipc/types";

interface OverviewPageProps {
  installedCount: number;
  activeDownloadsCount: number;
  runtimeStatus: RuntimeStatusSnapshot;
  hardwareSnapshot: HardwareSnapshot | null;
  onNavigate: (route: NavRouteId) => void;
}

export function OverviewPage({
  installedCount,
  activeDownloadsCount,
  runtimeStatus,
  hardwareSnapshot,
  onNavigate,
}: OverviewPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.hardwareCardTitle")}
              </span>
              <Cpu
                className="h-4 w-4 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
            </div>

            {hardwareSnapshot ? (
              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">RAM</dt>
                  <dd className="font-mono text-[var(--text-primary)]">
                    {formatBytes(hardwareSnapshot.memory.totalBytes, unknown)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Backend</dt>
                  <dd className="font-mono uppercase text-[var(--accent-primary)]">
                    {hardwareSnapshot.capabilities.recommendedBackend}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">
                    {t("pages.hardware.freeSpace")}
                  </dt>
                  <dd className="font-mono text-[var(--text-primary)]">
                    {formatBytes(
                      hardwareSnapshot.targetDisk.availableBytes,
                      unknown,
                    )}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm text-[var(--text-secondary)]">
                {t("pages.overview.hardwareCardEmpty")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate("hardware")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:underline"
          >
            <span>{t("actions.openHardware")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.modelsCardTitle")}
              </span>
              <Box
                className="h-4 w-4 text-[var(--accent-secondary)]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-[var(--text-primary)]">
              {installedCount}
            </p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {runtimeStatus.state === "running" && runtimeStatus.activeModelId
                ? t("pages.overview.runningModelNotice", {
                    model: runtimeStatus.activeModelId,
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
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:underline"
          >
            <span>
              {runtimeStatus.state === "running"
                ? t("actions.openPlayground")
                : t("actions.openModels")}
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>

        <article className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {t("pages.overview.downloadsCardTitle")}
              </span>
              <Download
                className="h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-[var(--text-primary)]">
              {activeDownloadsCount}
            </p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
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
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:underline"
          >
            <span>{t("actions.openDownloads")}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </article>
      </div>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-start gap-3">
          <div
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
            aria-hidden="true"
          >
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("pages.overview.nextStepTitle")}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t("pages.overview.nextStepBody")}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigate("settings")}
                className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
              >
                {t("actions.openSettings")}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
