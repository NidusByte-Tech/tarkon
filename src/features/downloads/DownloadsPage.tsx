import { Download, Pause, Play, RefreshCw, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import type { DownloadJob, DownloadState } from "@/lib/ipc/types";

interface DownloadsPageProps {
  jobs: DownloadJob[];
  onRefresh: () => Promise<void>;
  onPause: (jobId: string) => Promise<void>;
  onResume: (jobId: string) => Promise<void>;
  onCancel: (jobId: string) => Promise<void>;
}

function stateBadgeClass(state: DownloadState): string {
  switch (state) {
    case "completed":
      return "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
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

export function DownloadsPage({
  jobs,
  onRefresh,
  onPause,
  onResume,
  onCancel,
}: DownloadsPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  if (jobs.length === 0) {
    return (
      <EmptyState
        icon={Download}
        title={t("pages.downloads.emptyTitle")}
        description={t("pages.downloads.emptyBody")}
        stageTag={t("pages.downloads.stageTag")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("pages.downloads.refresh")}</span>
        </button>
      </div>

      <ul className="space-y-3">
        {jobs.map((job) => {
          const percent =
            job.bytesTotal && job.bytesTotal > 0
              ? Math.min(100, Math.round((job.bytesDone / job.bytesTotal) * 100))
              : job.state === "completed"
                ? 100
                : 0;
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
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {job.repoId} • {job.commitSha.slice(0, 12)}
                  </p>
                  <h2 className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
                    {job.groupId}
                  </h2>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${stateBadgeClass(job.state)}`}
                >
                  {t(`pages.downloads.states.${job.state}`)}
                </span>
              </div>

              <div className="mt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[var(--text-secondary)]">
                  <span>
                    {formatBytes(job.bytesDone, unknown)} /{" "}
                    {formatBytes(job.bytesTotal, unknown)} ({percent}%)
                  </span>
                  {job.speedBytesPerSec ? (
                    <span>
                      {formatBytes(job.speedBytesPerSec, unknown)}/s
                    </span>
                  ) : null}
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
                    className="h-full rounded-full bg-[var(--accent-primary)] transition-all"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>

              {job.errorMessage ? (
                <p
                  role="alert"
                  className="mt-2.5 font-mono text-xs text-[var(--status-error-fg)]"
                >
                  {job.errorCode ? `[${job.errorCode}] ` : ""}
                  {job.errorMessage}
                </p>
              ) : null}

              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                {canPause ? (
                  <button
                    type="button"
                    onClick={() => void onPause(job.id)}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.downloads.pause")}</span>
                  </button>
                ) : null}
                {canResume ? (
                  <button
                    type="button"
                    onClick={() => void onResume(job.id)}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.downloads.resume")}</span>
                  </button>
                ) : null}
                {canCancel ? (
                  <button
                    type="button"
                    onClick={() => void onCancel(job.id)}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-3 py-1 text-xs font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.downloads.cancel")}</span>
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
