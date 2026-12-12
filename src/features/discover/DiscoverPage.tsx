import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Compass,
  Download,
  FileCode2,
  Heart,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import { ipcClient, normalizeIpcError } from "@/lib/ipc/client";
import type {
  AppError,
  CatalogArtifactFile,
  CatalogModelDetails,
  CatalogModelSummary,
  CatalogSearchRequest,
  CatalogSearchResponse,
  CatalogSort,
  CompatibilityReport,
  CompatibilityStatus,
  InstallationPlan,
  RuntimeProfile,
} from "@/lib/ipc/types";

interface DiscoverPageProps {
  offlineMode: boolean;
  onOpenSettings: () => void;
  onStartDownload?: (plan: InstallationPlan) => Promise<void>;
  searchFn?: (request: CatalogSearchRequest) => Promise<CatalogSearchResponse>;
  detailsFn?: (
    repoId: string,
    revision?: string,
    forceRefresh?: boolean,
  ) => Promise<CatalogModelDetails>;
  evaluateFn?: (
    repoId: string,
    files: CatalogArtifactFile[],
    profile?: RuntimeProfile,
    task?: string,
  ) => Promise<CompatibilityReport>;
  planFn?: (
    repoId: string,
    groupId: string,
    files: CatalogArtifactFile[],
    commitSha?: string | null,
    profile?: RuntimeProfile,
  ) => Promise<InstallationPlan>;
}

const SORT_OPTIONS: readonly CatalogSort[] = [
  "downloads",
  "likes",
  "lastmodified",
];
const PROFILE_OPTIONS: readonly RuntimeProfile[] = [
  "eco",
  "balanced",
  "performance",
];

function compatibilityBadgeClass(status: CompatibilityStatus): string {
  switch (status) {
    case "optimal":
      return "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "compatible":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "limited":
      return "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]";
    case "incompatible":
      return "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]";
    case "unverified":
      return "border-[var(--border-subtle)] bg-[var(--status-muted-bg)] text-[var(--text-muted)]";
  }
}

function formatCompactNumber(
  value: number | null,
  unknownLabel: string,
): string {
  if (value === null || value === undefined) {
    return unknownLabel;
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}k`;
  }
  return String(value);
}

export function DiscoverPage({
  offlineMode,
  onOpenSettings,
  onStartDownload,
  searchFn = ipcClient.catalogSearch,
  detailsFn = ipcClient.catalogDetails,
  evaluateFn = ipcClient.compatibilityEvaluate,
  planFn = ipcClient.installationPlan,
}: DiscoverPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const [query, setQuery] = useState("");
  const [ggufOnly, setGgufOnly] = useState(true);
  const [sort, setSort] = useState<CatalogSort>("downloads");
  const [profile, setProfile] = useState<RuntimeProfile>("balanced");
  const [result, setResult] = useState<CatalogSearchResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [details, setDetails] = useState<CatalogModelDetails | null>(null);
  const [compatibility, setCompatibility] =
    useState<CompatibilityReport | null>(null);
  const [installPlan, setInstallPlan] = useState<InstallationPlan | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<AppError | null>(null);

  const runSearch = useCallback(
    async (opts?: { cursor?: string | null; forceRefresh?: boolean }) => {
      setIsLoading(true);
      setError(null);
      try {
        const resp = await searchFn({
          query: query.trim() || undefined,
          filters: {
            ggufOnly,
            sort,
            limit: 20,
          },
          cursor: opts?.cursor ?? undefined,
          forceRefresh: opts?.forceRefresh ?? false,
        });
        setResult(resp);
      } catch (err) {
        setError(normalizeIpcError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [ggufOnly, query, searchFn, sort],
  );

  const openDetails = useCallback(
    async (model: CatalogModelSummary, forceRefresh = false) => {
      setSelectedRepoId(model.repoId);
      setIsLoadingDetails(true);
      setDetailsError(null);
      setCompatibility(null);
      setInstallPlan(null);
      try {
        const resp = await detailsFn(model.repoId, undefined, forceRefresh);
        setDetails(resp);
        try {
          const report = await evaluateFn(
            resp.summary.repoId,
            resp.files,
            profile,
            "general-chat",
          );
          setCompatibility(report);
        } catch {
          setCompatibility(null);
        }
      } catch (err) {
        setDetails(null);
        setDetailsError(normalizeIpcError(err));
      } finally {
        setIsLoadingDetails(false);
      }
    },
    [detailsFn, evaluateFn, profile],
  );

  const handleProfileChange = useCallback(
    async (nextProfile: RuntimeProfile) => {
      setProfile(nextProfile);
      setInstallPlan(null);
      if (!details) return;
      try {
        const report = await evaluateFn(
          details.summary.repoId,
          details.files,
          nextProfile,
          "general-chat",
        );
        setCompatibility(report);
      } catch {
        setCompatibility(null);
      }
    },
    [details, evaluateFn],
  );

  const handleBuildPlan = useCallback(
    async (groupId: string) => {
      if (!details) return;
      try {
        const plan = await planFn(
          details.summary.repoId,
          groupId,
          details.files,
          details.commitSha,
          profile,
        );
        setInstallPlan(plan);
      } catch (err) {
        setDetailsError(normalizeIpcError(err));
      }
    },
    [details, planFn, profile],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (query.trim().length >= 2) {
        void runSearch();
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  return (
    <div className="space-y-5">
      {/* Search & Filter Controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch({ forceRefresh: false });
        }}
        className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("pages.discover.searchPlaceholder")}
              aria-label={t("pages.discover.searchPlaceholder")}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isLoading
                ? t("pages.discover.searching")
                : t("pages.discover.searchAction")}
            </span>
          </button>

          <button
            type="button"
            disabled={isLoading || offlineMode}
            onClick={() => void runSearch({ forceRefresh: true })}
            className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{t("pages.discover.refresh")}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={ggufOnly}
                onChange={(e) => setGgufOnly(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
              />
              <span>{t("pages.discover.ggufOnly")}</span>
            </label>

            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.sortLabel")}:
              </span>
              <div
                role="group"
                aria-label={t("pages.discover.sortLabel")}
                className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
              >
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={sort === opt}
                    onClick={() => setSort(opt)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      sort === opt
                        ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {t(`pages.discover.sort.${opt}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {result ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>
                {result.fromCache
                  ? t("pages.discover.cachedNotice", { date: result.cachedAt })
                  : t("pages.discover.liveNotice", { date: result.cachedAt })}
              </span>
            </span>
          ) : null}
        </div>
      </form>

      {/* Offline Banner */}
      {offlineMode ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-xs text-[var(--status-warn-fg)]"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("pages.discover.offlineBanner")}</span>
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 font-semibold underline"
          >
            {t("actions.openSettings")}
          </button>
        </div>
      ) : null}

      {/* Error Banner */}
      {error ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-fg)] sm:flex-row sm:items-center"
        >
          <div>
            <p className="font-semibold">{t("errors.ipcTitle")}</p>
            <p className="mt-0.5 font-mono text-xs">
              [{error.code}] {error.message}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {error.code === "AUTH_REQUIRED" ||
            error.code === "GATED_ACCESS_REQUIRED" ||
            error.code === "OFFLINE_BLOCKED" ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="rounded-[var(--radius-sm)] border border-current px-3 py-1 text-xs font-medium"
              >
                {t("actions.openSettings")}
              </button>
            ) : null}
            {error.retryable ? (
              <button
                type="button"
                onClick={() => void runSearch({ forceRefresh: true })}
                className="rounded-[var(--radius-sm)] border border-current px-3 py-1 text-xs font-medium"
              >
                {t("actions.retry")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Results & Detail Split */}
      {!result ? (
        <EmptyState
          icon={Compass}
          title={t("pages.discover.emptyTitle")}
          description={t("pages.discover.emptyBody")}
          stageTag={t("pages.discover.stageTag")}
          action={
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void runSearch({ forceRefresh: false })}
              className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.discover.loadPopular")}</span>
            </button>
          }
        />
      ) : result.items.length === 0 ? (
        <EmptyState
          icon={Compass}
          title={t("pages.discover.noResultsTitle")}
          description={t("pages.discover.noResultsBody")}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div
            className={
              selectedRepoId ? "space-y-3 lg:col-span-7" : "space-y-3 lg:col-span-12"
            }
          >
            {result.items.map((item) => {
              const isSelected = selectedRepoId === item.repoId;
              return (
                <article
                  key={item.repoId}
                  className={`rounded-[var(--radius-lg)] border p-4 transition-colors ${
                    isSelected
                      ? "border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">
                        {item.author ?? unknown}
                      </p>
                      <h2 className="truncate font-display text-base font-semibold text-[var(--text-primary)]">
                        {item.modelName}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.hasGguf ? (
                        <span className="rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
                          GGUF
                        </span>
                      ) : null}
                      {item.gated ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--status-warn-fg)]">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>{t("pages.discover.gatedBadge")}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                    <div className="flex flex-wrap items-center gap-3 font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {formatCompactNumber(item.downloads, unknown)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {formatCompactNumber(item.likes, unknown)}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {item.license ?? unknown}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void openDetails(item)}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
                    >
                      {t("pages.discover.inspectModel")}
                    </button>
                  </div>
                </article>
              );
            })}

            {result.nextCursor ? (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void runSearch({ cursor: result.nextCursor })}
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
                >
                  {t("pages.discover.nextPage")}
                </button>
              </div>
            ) : null}
          </div>

          {/* Model Details Side Panel */}
          {selectedRepoId ? (
            <aside
              aria-label={selectedRepoId}
              className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {t("pages.discover.detailsTitle")}
                  </p>
                  <h3 className="truncate font-display text-base font-semibold text-[var(--text-primary)]">
                    {selectedRepoId}
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label={t("pages.discover.closeDetails")}
                  onClick={() => {
                    setSelectedRepoId(null);
                    setDetails(null);
                    setDetailsError(null);
                  }}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {isLoadingDetails ? (
                <p className="mt-4 text-xs text-[var(--text-muted)]">
                  {t("pages.discover.loadingDetails")}
                </p>
              ) : detailsError ? (
                <div
                  role="alert"
                  className="mt-4 rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--status-error-fg)]"
                >
                  <p className="font-mono">
                    [{detailsError.code}] {detailsError.message}
                  </p>
                </div>
              ) : details ? (
                <div className="mt-4 space-y-4">
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.revisionLabel")}
                      </dt>
                      <dd className="truncate font-mono text-[var(--text-primary)]">
                        {details.commitSha
                          ? details.commitSha.slice(0, 12)
                          : unknown}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseLabel")}
                      </dt>
                      <dd className="font-mono text-[var(--text-primary)]">
                        {details.summary.license ?? unknown}
                      </dd>
                    </div>
                  </dl>

                  {details.sanitizedCardExcerpt ? (
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--text-muted)]">
                        {t("pages.discover.modelCardLabel")}
                      </h4>
                      <pre className="mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                        {details.sanitizedCardExcerpt}
                      </pre>
                    </div>
                  ) : null}

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.discover.compatibilityTitle")}</span>
                      </h4>
                      <div
                        role="group"
                        aria-label={t("pages.discover.profileLabel")}
                        className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
                      >
                        {PROFILE_OPTIONS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            aria-pressed={profile === p}
                            onClick={() => void handleProfileChange(p)}
                            className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                              profile === p
                                ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {t(`pages.discover.profiles.${p}`)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {compatibility && compatibility.artifacts.length > 0 ? (
                      <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                        {compatibility.artifacts.map((artifact) => (
                          <li
                            key={artifact.group.groupId}
                            className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[var(--text-primary)]">
                                {artifact.group.displayName}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${compatibilityBadgeClass(artifact.status)}`}
                                >
                                  {t(
                                    `pages.discover.compatStatus.${artifact.status}`,
                                  )}
                                </span>
                                {artifact.score ? (
                                  <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                                    {artifact.score.total}/100
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--text-muted)]">
                              <span>
                                {formatBytes(
                                  artifact.group.totalBytes,
                                  unknown,
                                )}
                              </span>
                              <span>
                                {t("pages.discover.workingSetLabel")}:{" "}
                                {formatBytes(
                                  artifact.memoryEstimate
                                    .estimatedWorkingSetBytes,
                                  unknown,
                                )}
                              </span>
                              <span className="uppercase">
                                {artifact.recommendedBackend} •{" "}
                                {artifact.recommendedContext} ctx
                              </span>
                            </div>

                            {artifact.reasons.length > 0 ? (
                              <ul className="mt-2 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                                {artifact.reasons.slice(0, 3).map((r, i) => (
                                  <li key={i}>• {r}</li>
                                ))}
                              </ul>
                            ) : null}

                            {artifact.limitations.length > 0 ? (
                              <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--status-warn-fg)]">
                                {artifact.limitations
                                  .slice(0, 2)
                                  .map((l, i) => (
                                    <li key={i}>! {l}</li>
                                  ))}
                              </ul>
                            ) : null}

                            {artifact.status !== "incompatible" ? (
                              <div className="mt-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleBuildPlan(artifact.group.groupId)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)]"
                                >
                                  <CheckCircle2
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  <span>{t("pages.discover.viewPlan")}</span>
                                </button>
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
                        {details.files.map((file) => (
                          <li
                            key={file.path}
                            className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-[var(--text-primary)]">
                                {file.path}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                                <span className="uppercase">{file.format}</span>
                                {file.quantization ? (
                                  <span className="text-[var(--accent-primary)]">
                                    {file.quantization}
                                  </span>
                                ) : null}
                                {!file.installableInMvp ? (
                                  <span>
                                    • {t("pages.discover.notInstallableMvp")}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                              {formatBytes(file.sizeBytes, unknown)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {installPlan ? (
                    <section
                      aria-label={t("pages.discover.installPlanTitle")}
                      className="rounded-[var(--radius-md)] border border-[var(--accent-primary)] bg-[var(--bg-canvas)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 font-display text-xs font-semibold text-[var(--accent-primary)]">
                          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t("pages.discover.installPlanTitle")}</span>
                        </h4>
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {installPlan.runtimeName}
                        </span>
                      </div>
                      <dl className="mt-2.5 space-y-1 font-mono text-[11px]">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">
                            {t("pages.discover.planDownloadSize")}
                          </dt>
                          <dd className="text-[var(--text-primary)]">
                            {formatBytes(installPlan.downloadBytes, unknown)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">
                            {t("pages.discover.planRequiredDisk")}
                          </dt>
                          <dd className="text-[var(--text-primary)]">
                            {formatBytes(
                              installPlan.requiredDiskBytes,
                              unknown,
                            )}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">
                            {t("pages.discover.planFreeDisk")}
                          </dt>
                          <dd className="text-[var(--text-primary)]">
                            {formatBytes(
                              installPlan.availableDiskBytes,
                              unknown,
                            )}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-muted)]">
                            {t("pages.discover.planBackendContext")}
                          </dt>
                          <dd className="uppercase text-[var(--text-primary)]">
                            {installPlan.recommendedBackend} •{" "}
                            {installPlan.recommendedContext} ctx
                          </dd>
                        </div>
                      </dl>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        {installPlan.canProceed && onStartDownload ? (
                          <button
                            type="button"
                            disabled={offlineMode}
                            onClick={() => void onStartDownload(installPlan)}
                            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t("pages.discover.startInstall")}</span>
                          </button>
                        ) : (
                          <p className="text-[11px] text-[var(--status-warn-fg)]">
                            {installPlan.blockingReasons[0] ??
                              t("pages.discover.planStage4Note")}
                          </p>
                        )}
                      </div>
                    </section>
                  ) : null}
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      )}
    </div>
  );
}
