import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Download,
  FileCode2,
  HardDrive,
  Heart,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/SegmentedControl";
import { formatBytes } from "@/lib/format/bytes";
import { ipcClient, normalizeIpcError } from "@/lib/ipc/client";
import type {
  AppError,
  ArtifactFormat,
  CatalogArtifactFile,
  CatalogModelDetails,
  CatalogModelSummary,
  CatalogSearchRequest,
  CatalogSearchResponse,
  CatalogSort,
  CompatibilityReport,
  CompatibilityStatus,
  HardwareSnapshot,
  InstallationPlan,
  RuntimeProfile,
} from "@/lib/ipc/types";

type ModelCategory = "all" | "recommended" | "compatible" | "incompatible";
type ClassifiedCategory = Exclude<ModelCategory, "all">;
type FormatFilter = "gguf" | "safetensors" | "onnx" | "mlx" | "all";

const FORMAT_FILTERS: readonly FormatFilter[] = [
  "gguf",
  "safetensors",
  "onnx",
  "mlx",
  "all",
];

const CATEGORY_TABS: readonly ModelCategory[] = [
  "all",
  "recommended",
  "compatible",
  "incompatible",
];

function extractParamBillions(repoId: string, modelName: string): number | null {
  const haystack = `${repoId} ${modelName}`;
  const match = haystack.match(/(?:^|[-_\s/])(\d+(?:\.\d+)?)\s*[bB](?:$|[-_\s/.])/);
  if (!match?.[1]) return null;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function classifyModel(
  model: CatalogModelSummary,
  hardwareSnapshot?: HardwareSnapshot | null,
): ClassifiedCategory {
  const tagsLower = model.tags.map((t) => t.toLowerCase());
  const isSupportedFormat =
    model.hasGguf ||
    tagsLower.includes("safetensors") ||
    tagsLower.includes("onnx") ||
    tagsLower.includes("mlx");
  if (!isSupportedFormat) {
    return "incompatible";
  }
  if (
    tagsLower.includes("mlx") &&
    !model.hasGguf &&
    hardwareSnapshot &&
    !hardwareSnapshot.memory.isUnifiedMemory
  ) {
    return "incompatible";
  }

  const totalRamBytes = hardwareSnapshot?.memory.totalBytes ?? null;
  const maxVramBytes =
    hardwareSnapshot?.gpus.reduce(
      (max, gpu) => Math.max(max, gpu.totalVramBytes ?? 0),
      0,
    ) ?? 0;

  const ramGb = totalRamBytes ? totalRamBytes / 1024 ** 3 : 16;
  const vramGb = maxVramBytes > 0 ? maxVramBytes / 1024 ** 3 : 0;
  const effectiveBudgetGb = Math.max(vramGb, ramGb * 0.78);

  const paramsB = extractParamBillions(model.repoId, model.modelName);
  if (paramsB !== null) {
    // Approximate Q4_K_M working set (weights + KV cache overhead)
    const estimatedGb = paramsB * 0.72 + 1.2;
    if (estimatedGb > effectiveBudgetGb) {
      return "incompatible";
    }
    if (estimatedGb <= effectiveBudgetGb * 0.65 && !model.gated) {
      return "recommended";
    }
    return "compatible";
  }

  if (!model.gated && (model.downloads ?? 0) >= 10_000) {
    return "recommended";
  }
  return "compatible";
}

function categoryBadgeClass(category: ClassifiedCategory): string {
  switch (category) {
    case "recommended":
      return "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "compatible":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "incompatible":
      return "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]";
  }
}

interface DiscoverPageProps {
  offlineMode: boolean;
  initialQuery?: string;
  hardwareSnapshot?: HardwareSnapshot | null;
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

const QUICK_TOPICS = [
  "Qwen2.5",
  "Llama",
  "Mistral",
  "Gemma",
  "DeepSeek",
  "Coder",
] as const;

export function DiscoverPage({
  offlineMode,
  initialQuery = "",
  hardwareSnapshot = null,
  onOpenSettings,
  onStartDownload,
  searchFn = ipcClient.catalogSearch,
  detailsFn = ipcClient.catalogDetails,
  evaluateFn = ipcClient.compatibilityEvaluate,
  planFn = ipcClient.installationPlan,
}: DiscoverPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const [query, setQuery] = useState(initialQuery);
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("gguf");
  const [sort, setSort] = useState<CatalogSort>("downloads");
  const [categoryFilter, setCategoryFilter] = useState<ModelCategory>("all");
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
            ggufOnly: formatFilter === "gguf",
            format:
              formatFilter === "all"
                ? undefined
                : (formatFilter as ArtifactFormat),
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
    [formatFilter, query, searchFn, sort],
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

  const closeInstallPlanModal = useCallback(() => {
    setInstallPlan(null);
  }, []);

  const closeDetailsModal = useCallback(() => {
    setSelectedRepoId(null);
    setDetails(null);
    setDetailsError(null);
    setCompatibility(null);
    setInstallPlan(null);
  }, []);

  useEffect(() => {
    if (!selectedRepoId && !installPlan) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (installPlan) {
          closeInstallPlanModal();
        } else {
          closeDetailsModal();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRepoId, installPlan, closeInstallPlanModal, closeDetailsModal]);

  const classifiedItems = useMemo(() => {
    if (!result) return [];
    return result.items.map((item) => ({
      item,
      category: classifyModel(item, hardwareSnapshot),
    }));
  }, [result, hardwareSnapshot]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ModelCategory, number> = {
      all: classifiedItems.length,
      recommended: 0,
      compatible: 0,
      incompatible: 0,
    };
    for (const entry of classifiedItems) {
      counts[entry.category] += 1;
    }
    return counts;
  }, [classifiedItems]);

  const filteredItems = useMemo(() => {
    if (categoryFilter === "all") return classifiedItems;
    return classifiedItems.filter((entry) => entry.category === categoryFilter);
  }, [classifiedItems, categoryFilter]);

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

        {/* Quick Search Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-[var(--text-muted)]">
            {t("pages.discover.quickTopics")}:
          </span>
          {QUICK_TOPICS.map((topic) => {
            const active = query.trim().toLowerCase() === topic.toLowerCase();
            return (
              <button
                key={topic}
                type="button"
                onClick={() => setQuery(topic)}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {topic}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label={t("pages.discover.formatFilterLabel")}
            >
              {FORMAT_FILTERS.map((fmt) => {
                const active = formatFilter === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFormatFilter(fmt)}
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] uppercase transition-colors ${
                      active
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {fmt === "all" ? t("pages.discover.categories.all") : fmt}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.sortLabel")}:
              </span>
              <SegmentedControl
                ariaLabel={t("pages.discover.sortLabel")}
                value={sort}
                onChange={setSort}
                size="xs"
                className="w-[216px]"
                options={SORT_OPTIONS.map((opt) => ({
                  value: opt,
                  label: t(`pages.discover.sort.${opt}`),
                }))}
              />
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
        <div className="space-y-4">
          {/* Category Filter Tabs */}
          <div
            role="tablist"
            aria-label={t("pages.discover.categories.ariaLabel")}
            className="flex flex-wrap items-center gap-2"
          >
            {CATEGORY_TABS.map((cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategoryFilter(cat)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>{t(`pages.discover.categories.${cat}`)}</span>
                  <span className="rounded-full bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                    {categoryCounts[cat]}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-8 text-center text-xs text-[var(--text-muted)]">
              {t("pages.discover.categories.emptyCategory")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredItems.map(({ item, category }) => {
                const isSelected = selectedRepoId === item.repoId;
                return (
                  <article
                    key={item.repoId}
                    className={`rounded-[var(--radius-lg)] border p-4 transition-colors ${
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                    }`}
                    style={{ boxShadow: "var(--shadow-card)" }}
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
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${categoryBadgeClass(category)}`}
                        >
                          {t(`pages.discover.categories.${category}`)}
                        </span>
                        {item.hasGguf ? (
                          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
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
            </div>
          )}

          {result.nextCursor ? (
            <div className="pt-1">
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
      )}

      {/* Model Detail Modal */}
      {selectedRepoId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeDetailsModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedRepoId}
            className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-primary)]">
                  {t("pages.discover.detailsTitle")}
                </p>
                <h3 className="truncate font-display text-lg font-bold text-[var(--text-primary)]">
                  {selectedRepoId}
                </h3>
              </div>
              <button
                type="button"
                aria-label={t("pages.discover.closeDetails")}
                onClick={closeDetailsModal}
                className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {isLoadingDetails ? (
                <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                  {t("pages.discover.loadingDetails")}
                </p>
              ) : detailsError ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] p-3 text-xs text-[var(--status-error-fg)]"
                >
                  <p className="font-mono">
                    [{detailsError.code}] {detailsError.message}
                  </p>
                </div>
              ) : details ? (
                <>
                  <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.revisionLabel")}
                      </dt>
                      <dd className="mt-0.5 truncate font-mono text-[var(--text-primary)]">
                        {details.commitSha
                          ? details.commitSha.slice(0, 12)
                          : unknown}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseLabel")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-[var(--text-primary)]">
                        {details.summary.license ?? unknown}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.filesLabel")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-[var(--text-primary)]">
                        {details.files.length}
                      </dd>
                    </div>
                  </dl>

                  {details.sanitizedCardExcerpt ? (
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--text-muted)]">
                        {t("pages.discover.modelCardLabel")}
                      </h4>
                      <pre className="mt-1.5 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                        {details.sanitizedCardExcerpt}
                      </pre>
                    </div>
                  ) : null}

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.discover.compatibilityTitle")}</span>
                      </h4>
                      <SegmentedControl
                        ariaLabel={t("pages.discover.profileLabel")}
                        value={profile}
                        onChange={(p) => void handleProfileChange(p)}
                        size="xs"
                        className="w-[228px]"
                        options={PROFILE_OPTIONS.map((p) => ({
                          value: p,
                          label: t(`pages.discover.profiles.${p}`),
                        }))}
                      />
                    </div>

                    {compatibility && compatibility.artifacts.length > 0 ? (
                      <ul className="mt-2.5 space-y-2">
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

                            {artifact.score ? (
                              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                                <div
                                  className="h-full rounded-full bg-[var(--accent-primary)] transition-all"
                                  style={{ width: `${artifact.score.total}%` }}
                                />
                              </div>
                            ) : null}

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
                      <ul className="mt-2.5 space-y-1.5">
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
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Separate Installation Roadmap Modal */}
      {installPlan ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeInstallPlanModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("pages.discover.installPlanTitle")}
            className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--accent-primary)] bg-[var(--bg-surface)]"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <FileCode2
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                    {t("pages.discover.installPlanTitle")}
                  </h3>
                  <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                    {installPlan.runtimeName}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {installPlan.repoId}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("pages.discover.closeDetails")}
                onClick={closeInstallPlanModal}
                className="rounded-[var(--radius-sm)] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body — 5-Step Installation Roadmap */}
            <div className="flex-1 overflow-y-auto px-5 py-4 text-xs">
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("pages.discover.roadmap.subtitle")}
              </p>

              <ol className="relative mt-4 space-y-4 border-l-2 border-[var(--border-subtle)] pl-5">
                {/* Step 1: Prerequisites & Disk Check */}
                <li className="relative">
                  <span
                    className={`absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border font-mono text-[10px] font-bold ${
                      installPlan.canProceed
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                    }`}
                  >
                    1
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <HardDrive
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>{t("pages.discover.roadmap.step1Title")}</span>
                    </p>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {t("pages.discover.planRequiredDisk")}:{" "}
                      {formatBytes(installPlan.requiredDiskBytes, unknown)} /{" "}
                      {t("pages.discover.planFreeDisk")}:{" "}
                      {formatBytes(installPlan.availableDiskBytes, unknown)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {t("pages.discover.roadmap.step1Desc")}
                  </p>
                </li>

                {/* Step 2: Resumable Download */}
                <li className="relative">
                  <span className="absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    2
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Download
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>{t("pages.discover.roadmap.step2Title")}</span>
                    </p>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {installPlan.files.length}{" "}
                      {t("pages.discover.roadmap.filesUnit")} •{" "}
                      {formatBytes(installPlan.downloadBytes, unknown)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {t("pages.discover.roadmap.step2Desc")}
                  </p>
                </li>

                {/* Step 3: Integrity & GGUF Verification */}
                <li className="relative">
                  <span className="absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    3
                  </span>
                  <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{t("pages.discover.roadmap.step3Title")}</span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {t("pages.discover.roadmap.step3Desc")}
                  </p>
                </li>

                {/* Step 4: Runtime & Profile Setup */}
                <li className="relative">
                  <span className="absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    4
                  </span>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Cpu
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>{t("pages.discover.roadmap.step4Title")}</span>
                    </p>
                    <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                      {installPlan.recommendedBackend} •{" "}
                      {installPlan.recommendedContext} ctx
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {t("pages.discover.roadmap.step4Desc")}
                  </p>
                </li>

                {/* Step 5: Local Health Check & Offline Ready */}
                <li className="relative">
                  <span className="absolute -left-[29px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[10px] font-bold text-[var(--text-primary)]">
                    5
                  </span>
                  <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{t("pages.discover.roadmap.step5Title")}</span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {t("pages.discover.roadmap.step5Desc")}
                  </p>
                </li>
              </ol>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3.5">
              <button
                type="button"
                onClick={closeInstallPlanModal}
                className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {t("actions.dismiss")}
              </button>

              {installPlan.canProceed && onStartDownload ? (
                <button
                  type="button"
                  disabled={offlineMode}
                  onClick={() => {
                    void onStartDownload(installPlan);
                    closeDetailsModal();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.discover.startInstall")}</span>
                </button>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-[var(--status-warn-fg)]">
                  <AlertTriangle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {installPlan.blockingReasons[0] ??
                      t("pages.discover.planStage4Note")}
                  </span>
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
