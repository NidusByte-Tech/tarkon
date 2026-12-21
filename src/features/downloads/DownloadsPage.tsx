import { useMemo, useState } from "react";
import {
  ArrowUpToLine,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  FileBox,
  Gauge,
  HardDrive,
  History,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  BUTTON_DANGER_SM,
  BUTTON_PRIMARY,
  BUTTON_PRIMARY_SM,
  BUTTON_SECONDARY_SM,
} from "@/components/controlStyles";
import type { NavRouteId } from "@/app/navigation";
import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/SegmentedControl";
import { formatBytes } from "@/lib/format/bytes";
import type {
  DownloadJob,
  DownloadState,
  InstalledModelManifest,
} from "@/lib/ipc/types";

type DownloadsTab = "all" | "active" | "history";

interface DownloadsPageProps {
  jobs: DownloadJob[];
  installedModels?: InstalledModelManifest[];
  onNavigate?: (route: NavRouteId) => void;
  onRefresh: () => Promise<void>;
  onPause: (jobId: string) => Promise<void>;
  onResume: (jobId: string) => Promise<void>;
  onCancel: (jobId: string) => Promise<void>;
  /** Moves a queued download to the front of the queue. */
  onPrioritize?: (jobId: string) => Promise<void>;
}

const ACTIVE_STATES: ReadonlySet<DownloadState> = new Set([
  "queued",
  "resolving",
  "downloading",
  "verifying",
  "installing",
  "paused",
  "waiting_for_auth",
  "waiting_for_space",
]);

function isActiveState(state: DownloadState): boolean {
  return ACTIVE_STATES.has(state);
}

function stateBadgeClass(state: DownloadState): string {
  switch (state) {
    case "completed":
      return "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "downloading":
    case "verifying":
    case "installing":
    case "resolving":
    case "queued":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "paused":
    case "waiting_for_auth":
    case "waiting_for_space":
      return "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]";
    case "failed":
    case "cancelled":
      return "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]";
  }
}

function formatEta(
  bytesDone: number,
  bytesTotal: number | null,
  speedBytesPerSec: number | null,
): string | null {
  if (
    !bytesTotal ||
    bytesTotal <= bytesDone ||
    !speedBytesPerSec ||
    speedBytesPerSec <= 0
  ) {
    return null;
  }
  const secs = Math.ceil((bytesTotal - bytesDone) / speedBytesPerSec);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins < 60) return `${mins}m ${remSecs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function formatTimestamp(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DownloadsPage({
  jobs,
  installedModels = [],
  onNavigate,
  onRefresh,
  onPause,
  onResume,
  onCancel,
  onPrioritize,
}: DownloadsPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");
  const [tab, setTab] = useState<DownloadsTab>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeJobs = useMemo(
    () => jobs.filter((j) => isActiveState(j.state)),
    [jobs],
  );
  const historyJobs = useMemo(
    () => jobs.filter((j) => !isActiveState(j.state)),
    [jobs],
  );

  // Include installed models not already represented in completed download jobs
  const installedHistory = useMemo(() => {
    const existingRepos = new Set(
      historyJobs
        .filter((j) => j.state === "completed")
        .map((j) => `${j.repoId}::${j.groupId}`),
    );
    return installedModels.filter((m) => {
      const primaryFile = m.files[0]?.relativePath ?? m.quantization ?? m.id;
      return !existingRepos.has(`${m.repoId}::${primaryFile}`);
    });
  }, [historyJobs, installedModels]);

  const totalLiveSpeed = useMemo(
    () =>
      activeJobs.reduce(
        (sum, j) =>
          j.state === "downloading" && j.speedBytesPerSec
            ? sum + j.speedBytesPerSec
            : sum,
        0,
      ),
    [activeJobs],
  );

  const completedCount = useMemo(
    () =>
      historyJobs.filter((j) => j.state === "completed").length +
      installedHistory.length,
    [historyJobs, installedHistory],
  );

  const totalVolumeBytes = useMemo(() => {
    const jobsBytes = jobs.reduce((sum, j) => sum + (j.bytesDone || 0), 0);
    const installedBytes = installedHistory.reduce(
      (sum, m) => sum + (m.totalSizeBytes || 0),
      0,
    );
    return jobsBytes + installedBytes;
  }, [jobs, installedHistory]);

  const totalRecords = jobs.length + installedHistory.length;

  const cancelledJobs = useMemo(
    () => jobs.filter((j) => j.state === "cancelled"),
    [jobs],
  );
  const nonCancelledJobs = useMemo(
    () => jobs.filter((j) => j.state !== "cancelled"),
    [jobs],
  );
  const nonCancelledHistoryJobs = useMemo(
    () => historyJobs.filter((j) => j.state !== "cancelled"),
    [historyJobs],
  );

  const visibleJobs =
    tab === "active"
      ? activeJobs
      : tab === "history"
        ? nonCancelledHistoryJobs
        : nonCancelledJobs;
  const showInstalledHistory = tab === "all" || tab === "history";
  const showCancelledHistory = tab === "all" || tab === "history";

  if (totalRecords === 0) {
    return (
      <EmptyState
        icon={Download}
        title={t("pages.downloads.emptyTitle")}
        description={t("pages.downloads.emptyBody")}
        stageTag={t("pages.downloads.stageTag")}
        action={
          onNavigate ? (
            <button
              type="button"
              onClick={() => onNavigate("discover")}
              className={BUTTON_PRIMARY}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("actions.openDiscover")}</span>
            </button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* 4-Column Downloads KPI Telemetry Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <article
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.kpiActive")}
            </span>
            <Download
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[var(--text-primary)]">
            {activeJobs.length}
          </p>
        </article>

        <article
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.kpiSpeed")}
            </span>
            <Gauge
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[var(--text-primary)]">
            {totalLiveSpeed > 0
              ? `${formatBytes(totalLiveSpeed, unknown)}/s`
              : "—"}
          </p>
        </article>

        <article
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.kpiCompleted")}
            </span>
            <CheckCircle2
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[var(--text-primary)]">
            {completedCount}
          </p>
        </article>

        <article
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.kpiTotalBytes")}
            </span>
            <HardDrive
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[var(--text-primary)]">
            {totalVolumeBytes > 0
              ? formatBytes(totalVolumeBytes, unknown)
              : "—"}
          </p>
        </article>
      </div>

      {/* Filter Tabs & Refresh Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel={t("pages.downloads.title")}
          value={tab}
          onChange={setTab}
          className="w-full max-w-[340px]"
          options={[
            {
              value: "all",
              label: `${t("pages.downloads.tabAll")} (${totalRecords})`,
            },
            {
              value: "active",
              label: `${t("pages.downloads.tabActive")} (${activeJobs.length})`,
            },
            {
              value: "history",
              label: `${t("pages.downloads.tabHistory")} (${historyJobs.length + installedHistory.length})`,
            },
          ]}
        />

        <button
          type="button"
          disabled={isRefreshing}
          title={t("pages.downloads.refresh")}
          aria-label={t("pages.downloads.refresh")}
          onClick={() => {
            setIsRefreshing(true);
            void onRefresh().finally(() => setIsRefreshing(false));
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-transparent bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Empty Tab State */}
      {visibleJobs.length === 0 &&
      (!showInstalledHistory || installedHistory.length === 0) ? (
        <div
          className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-10 text-center text-xs text-[var(--text-secondary)]"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          {tab === "active"
            ? t("pages.downloads.emptyTabActive")
            : t("pages.downloads.emptyTabHistory")}
        </div>
      ) : null}

      {/* Download Jobs List */}
      {visibleJobs.length > 0 ? (
        <ul className="space-y-3">
          {visibleJobs.map((job) => {
            const percent =
              job.bytesTotal && job.bytesTotal > 0
                ? Math.min(
                    100,
                    Math.round((job.bytesDone / job.bytesTotal) * 100),
                  )
                : job.state === "completed"
                  ? 100
                  : 0;
            const eta =
              job.state === "downloading"
                ? formatEta(job.bytesDone, job.bytesTotal, job.speedBytesPerSec)
                : null;
            const canPause =
              job.state === "downloading" ||
              job.state === "queued" ||
              job.state === "resolving";
            const canResume =
              job.state === "paused" ||
              job.state === "failed" ||
              job.state === "waiting_for_auth" ||
              job.state === "waiting_for_space";
            const canCancel =
              job.state !== "completed" && job.state !== "cancelled";

            return (
              <li
                key={job.id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                      <span>{job.repoId}</span>
                      <span>•</span>
                      <span>{job.commitSha.slice(0, 12)}</span>
                      {job.updatedAt ? (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatTimestamp(job.updatedAt)}
                          </span>
                        </>
                      ) : null}
                    </div>
                    <h2 className="mt-1 truncate font-display text-sm font-semibold text-[var(--text-primary)]">
                      {job.groupId}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    {job.state === "completed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        <ShieldCheck
                          className="h-3 w-3 text-[var(--accent-primary)]"
                          aria-hidden="true"
                        />
                        {t("pages.downloads.verifiedBadge")}
                      </span>
                    ) : null}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${stateBadgeClass(job.state)}`}
                    >
                      {job.state === "downloading" ||
                      job.state === "verifying" ||
                      job.state === "installing" ? (
                        <Loader2
                          className="h-3 w-3 animate-spin"
                          aria-hidden="true"
                        />
                      ) : job.state === "completed" ? (
                        <CheckCircle2
                          className="h-3 w-3"
                          aria-hidden="true"
                        />
                      ) : job.state === "failed" ? (
                        <AlertTriangle
                          className="h-3 w-3"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{t(`pages.downloads.states.${job.state}`)}</span>
                    </span>
                  </div>
                </div>

                {/* Progress Bar & Live Transfer Telemetry */}
                <div className="mt-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[var(--text-secondary)]">
                    <span>
                      {formatBytes(job.bytesDone, unknown)} /{" "}
                      {formatBytes(job.bytesTotal, unknown)} ({percent}%)
                    </span>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                      {job.speedBytesPerSec ? (
                        <span className="font-semibold text-[var(--accent-primary)]">
                          {formatBytes(job.speedBytesPerSec, unknown)}/s
                        </span>
                      ) : null}
                      {eta ? (
                        <span>
                          {t("pages.downloads.etaLabel")}: {eta}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]"
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={job.groupId}
                  >
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>

                {/* File Shards List (shown for multi-shard or distinct filenames) */}
                {job.filePaths.length > 1 ||
                (job.filePaths.length === 1 &&
                  job.filePaths[0] !== job.groupId) ? (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {t("pages.downloads.filesLabel")} ({job.filePaths.length}):
                    </span>
                    {job.filePaths.slice(0, 4).map((fp) => (
                      <span
                        key={fp}
                        className="max-w-[260px] truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                      >
                        {fp}
                      </span>
                    ))}
                  </div>
                ) : null}

                {job.errorMessage ? (
                  <p
                    role="alert"
                    className="mt-3 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-3 py-2 font-mono text-xs text-[var(--status-error-fg)]"
                  >
                    {job.errorCode ? `[${job.errorCode}] ` : ""}
                    {job.errorMessage}
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {canPause ? (
                      <button
                        type="button"
                        onClick={() => void onPause(job.id)}
                        className={BUTTON_SECONDARY_SM}
                      >
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.downloads.pause")}</span>
                      </button>
                    ) : null}
                    {job.state === "queued" && onPrioritize ? (
                      <button
                        type="button"
                        onClick={() => void onPrioritize(job.id)}
                        className={BUTTON_SECONDARY_SM}
                      >
                        <ArrowUpToLine
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>{t("pages.downloads.prioritize")}</span>
                      </button>
                    ) : null}
                    {canResume ? (
                      <button
                        type="button"
                        onClick={() => void onResume(job.id)}
                        className={BUTTON_PRIMARY_SM}
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.downloads.resume")}</span>
                      </button>
                    ) : null}
                    {canCancel ? (
                      <button
                        type="button"
                        onClick={() => void onCancel(job.id)}
                        className={BUTTON_DANGER_SM}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.downloads.cancel")}</span>
                      </button>
                    ) : null}
                  </div>

                  {job.state === "completed" && onNavigate ? (
                    <button
                      type="button"
                      onClick={() => onNavigate("playground")}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      <span>{t("pages.downloads.openInPlayground")}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* Installed Models Download History Section */}
      {showInstalledHistory && installedHistory.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center gap-2 pt-1">
            <History
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.installedFromHistory")} (
              {installedHistory.length})
            </h3>
          </div>

          <ul className="space-y-2.5">
            {installedHistory.map((model) => (
              <li
                key={model.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    aria-hidden="true"
                  >
                    <FileBox className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
                      {model.repoId}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 uppercase">
                        {(model.format ?? "gguf").toUpperCase()}
                      </span>
                      {model.quantization ? (
                        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5">
                          {model.quantization}
                        </span>
                      ) : null}
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5">
                        {formatBytes(model.totalSizeBytes, unknown)}
                      </span>
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5">
                        {model.provenance === "local"
                          ? t("pages.downloads.sourceLocal")
                          : t("pages.downloads.sourceHf")}
                      </span>
                      {model.installedAt ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatTimestamp(model.installedAt)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)]">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>{t("pages.downloads.states.completed")}</span>
                  </span>
                  {onNavigate ? (
                    <button
                      type="button"
                      onClick={() => onNavigate("playground")}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      <span>{t("pages.downloads.openInPlayground")}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Cancelled Downloads History Section (Bottom, matching Installed History style with red X icon) */}
      {showCancelledHistory && cancelledJobs.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center gap-2 pt-1">
            <XCircle
              className="h-4 w-4 text-[var(--status-error-fg)]"
              aria-hidden="true"
            />
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.downloads.cancelledHistory")} ({cancelledJobs.length})
            </h3>
          </div>

          <ul className="space-y-2.5">
            {cancelledJobs.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-error-bg)] text-[var(--status-error-fg)]"
                    aria-hidden="true"
                  >
                    <XCircle className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
                      {job.repoId}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5">
                        {job.groupId}
                      </span>
                      {job.bytesTotal ? (
                        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5">
                          {formatBytes(job.bytesTotal, unknown)}
                        </span>
                      ) : null}
                      {job.updatedAt ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatTimestamp(job.updatedAt)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-error-fg)]/40 bg-[var(--status-error-bg)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--status-error-fg)]">
                  <XCircle className="h-3 w-3" aria-hidden="true" />
                  <span>{t("pages.downloads.states.cancelled")}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
