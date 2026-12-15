import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  HardDrive,
  Heart,
  Info,
  Lock,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { MemoryCompatibilityTooltip } from "@/components/MemoryCompatibilityTooltip";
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
  // Handle MoE formats like 8x7B, 8x22B, 16x17B first
  const moeMatch = haystack.match(
    /(?:^|[-_\s/])(\d+)\s*[xX]\s*(\d+(?:\.\d+)?)\s*[bB](?:$|[-_\s/.])/,
  );
  if (moeMatch?.[1] && moeMatch?.[2]) {
    const experts = Number.parseFloat(moeMatch[1]);
    const perExpert = Number.parseFloat(moeMatch[2]);
    const total = experts * perExpert;
    if (Number.isFinite(total) && total > 0) return total;
  }
  const match = haystack.match(/(?:^|[-_\s/])(\d+(?:\.\d+)?)\s*[bB](?:$|[-_\s/.])/);
  if (!match?.[1]) return null;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

interface ModelClassification {
  category: ClassifiedCategory;
  estimatedGb: number | null;
  budgetGb: number | null;
  systemRamBytes: number | null;
  osAvailableRamBytes: number | null;
  ramBudgetBytes: number | null;
  vramBudgetBytes: number | null;
  estimatedBytes: number | null;
  unifiedMemory: boolean;
}

function classifyModelWithMemory(
  model: CatalogModelSummary,
  hardwareSnapshot?: HardwareSnapshot | null,
): ModelClassification {
  // Match Rust compatibility.rs safe memory budget (available RAM minus OS reserve, pressure scaling, or GPU VRAM)
  const GIB_BYTES = 1024 ** 3;
  const totalRamBytes = hardwareSnapshot?.memory.totalBytes ?? null;
  const osAvailableRamBytes = hardwareSnapshot?.memory.availableBytes ?? null;
  const availRamBytes = osAvailableRamBytes ?? totalRamBytes;
  const totalRamGb =
    totalRamBytes !== null && totalRamBytes > 0
      ? totalRamBytes / GIB_BYTES
      : 16;
  const availRamGb =
    availRamBytes !== null ? availRamBytes / GIB_BYTES : totalRamGb * 0.7;
  const osReserveGb = Math.max(totalRamGb / 7, 2);
  let ramBudgetGb = Math.max(0, availRamGb - osReserveGb);
  if (hardwareSnapshot?.memory.pressureLevel === "critical") {
    ramBudgetGb *= 0.65;
  } else if (hardwareSnapshot?.memory.pressureLevel === "warn") {
    ramBudgetGb *= 0.85;
  }

  const unifiedMemory = Boolean(hardwareSnapshot?.memory.isUnifiedMemory);
  const maxVramBytes = unifiedMemory
    ? 0
    : (hardwareSnapshot?.gpus.reduce(
        (max, gpu) =>
          Math.max(max, gpu.availableVramBytes ?? gpu.totalVramBytes ?? 0),
        0,
      ) ?? 0);
  const vramBudgetGb = maxVramBytes > 0 ? (maxVramBytes / GIB_BYTES) * 0.9 : 0;
  const effectiveBudgetGb = Math.max(vramBudgetGb, ramBudgetGb);

  const paramsB = extractParamBillions(model.repoId, model.modelName);
  // Conservative working set (weights + KV cache + compute buffer + runtime overhead)
  const estimatedGb = paramsB !== null ? paramsB * 0.85 + 1.5 : null;
  const budgetGb = estimatedGb !== null ? effectiveBudgetGb : null;
  const ramBudgetBytes = Math.round(ramBudgetGb * GIB_BYTES);
  const vramBudgetBytes =
    !unifiedMemory && vramBudgetGb > 0
      ? Math.round(vramBudgetGb * GIB_BYTES)
      : null;
  const estimatedBytes =
    estimatedGb !== null ? Math.round(estimatedGb * GIB_BYTES) : null;

  const baseBreakdown = {
    estimatedGb,
    budgetGb,
    systemRamBytes: totalRamBytes,
    osAvailableRamBytes,
    ramBudgetBytes,
    vramBudgetBytes,
    estimatedBytes,
    unifiedMemory,
  };

  const tagsLower = model.tags.map((t) => t.toLowerCase());
  const isSupportedFormat =
    model.hasGguf ||
    tagsLower.includes("safetensors") ||
    tagsLower.includes("onnx") ||
    tagsLower.includes("mlx");
  if (!isSupportedFormat) {
    return { category: "incompatible", ...baseBreakdown };
  }
  if (
    tagsLower.includes("mlx") &&
    !model.hasGguf &&
    hardwareSnapshot &&
    !hardwareSnapshot.memory.isUnifiedMemory
  ) {
    return { category: "incompatible", ...baseBreakdown };
  }

  if (estimatedGb !== null) {
    if (estimatedGb > effectiveBudgetGb) {
      return { category: "incompatible", ...baseBreakdown };
    }
    if (
      estimatedGb <= effectiveBudgetGb * 0.65 &&
      !model.gated &&
      Boolean(model.license)
    ) {
      return { category: "recommended", ...baseBreakdown };
    }
    return { category: "compatible", ...baseBreakdown };
  }

  // Never blindly mark unknown-size models as "recommended"
  return {
    category: "compatible",
    ...baseBreakdown,
    estimatedGb: null,
    budgetGb: null,
    estimatedBytes: null,
  };
}

function isVramFallbackUsed(snapshot: HardwareSnapshot): boolean {
  if (snapshot.memory.isUnifiedMemory) return false;
  const gpusWithVram = snapshot.gpus.filter(
    (g) => g.availableVramBytes !== null || g.totalVramBytes !== null,
  );
  if (gpusWithVram.length === 0) return false;
  const primaryGpu = gpusWithVram.reduce((best, gpu) => {
    const bestCap = best.totalVramBytes ?? best.availableVramBytes ?? 0;
    const gpuCap = gpu.totalVramBytes ?? gpu.availableVramBytes ?? 0;
    if (gpuCap !== bestCap) {
      return gpuCap > bestCap ? gpu : best;
    }
    return gpu.availableVramBytes !== null && best.availableVramBytes === null
      ? gpu
      : best;
  });
  return (
    primaryGpu.availableVramBytes === null && primaryGpu.totalVramBytes !== null
  );
}

function reportToCategory(report: CompatibilityReport): ClassifiedCategory {
  const best = report.artifacts[0];
  if (!best) return "incompatible";
  if (best.status === "optimal") return "recommended";
  if (best.status === "compatible" || best.status === "limited") {
    return "compatible";
  }
  return "incompatible";
}

function categoryBadgeClass(category: ClassifiedCategory): string {
  switch (category) {
    case "recommended":
      return "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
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

interface LicenseCompliance {
  isUnspecified: boolean;
  displayLabel: string;
  commercial: "permitted" | "restricted" | "check";
  personal: "permitted" | "check";
  warningKey:
    | "unspecified"
    | "nonCommercial"
    | "attribution"
    | "researchOnly"
    | "community"
    | "custom"
    | null;
}

function classifyLicenseCompliance(
  license: string | null | undefined,
): LicenseCompliance {
  const raw = license?.trim() ?? "";
  const lower = raw.toLowerCase();
  if (!raw || lower === "unknown" || lower === "none") {
    return {
      isUnspecified: true,
      displayLabel: "",
      commercial: "restricted",
      personal: "check",
      warningKey: "unspecified",
    };
  }
  if (
    lower.includes("apache") ||
    lower === "mit" ||
    lower.startsWith("mit-") ||
    lower.includes("bsd") ||
    lower === "isc" ||
    lower === "unlicense"
  ) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "permitted",
      personal: "permitted",
      warningKey: null,
    };
  }
  if (lower.includes("by-nc") || lower.includes("non-commercial") || lower.includes("noncommercial")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "restricted",
      personal: "permitted",
      warningKey: "nonCommercial",
    };
  }
  if (lower.includes("research")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "restricted",
      personal: "permitted",
      warningKey: "researchOnly",
    };
  }
  if (lower.startsWith("cc-by")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "permitted",
      personal: "permitted",
      warningKey: "attribution",
    };
  }
  if (lower.includes("llama") || lower.includes("gemma") || lower.includes("qwen")) {
    return {
      isUnspecified: false,
      displayLabel: raw,
      commercial: "check",
      personal: "permitted",
      warningKey: "community",
    };
  }
  return {
    isUnspecified: false,
    displayLabel: raw,
    commercial: "check",
    personal: "permitted",
    warningKey: "custom",
  };
}

function compatibilityBadgeClass(status: CompatibilityStatus): string {
  switch (status) {
    case "optimal":
      return "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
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
  const requestSeqRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const prevFilterKeyRef = useRef(`${formatFilter}|${sort}`);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [details, setDetails] = useState<CatalogModelDetails | null>(null);
  const [verifiedCategories, setVerifiedCategories] = useState<
    Record<string, ClassifiedCategory>
  >({});
  const [compatibility, setCompatibility] =
    useState<CompatibilityReport | null>(null);
  const [installPlan, setInstallPlan] = useState<InstallationPlan | null>(null);
  const [licenseConfirmPlan, setLicenseConfirmPlan] =
    useState<InstallationPlan | null>(null);
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [isRecordingLicense, setIsRecordingLicense] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<AppError | null>(null);

  const runSearch = useCallback(
    async (opts?: {
      cursor?: string | null;
      forceRefresh?: boolean;
      paginationAction?: "reset" | "append";
    }) => {
      const reqId = ++requestSeqRef.current;
      const action = opts?.paginationAction ?? "reset";
      if (action === "append") {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      setError(null);
      try {
        const nextCur = opts?.cursor ?? null;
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
          cursor: nextCur ?? undefined,
          forceRefresh: opts?.forceRefresh ?? false,
        });
        if (reqId !== requestSeqRef.current) {
          return;
        }
        hasLoadedRef.current = true;
        if (action === "append") {
          setResult((prev) => {
            if (!prev) return resp;
            const seen = new Set(prev.items.map((i) => i.repoId));
            const merged = [
              ...prev.items,
              ...resp.items.filter((i) => !seen.has(i.repoId)),
            ];
            return {
              ...resp,
              items: merged,
            };
          });
        } else {
          setResult(resp);
          setCategoryFilter("all");
        }
      } catch (err) {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setError(normalizeIpcError(err));
      } finally {
        if (reqId === requestSeqRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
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
          setVerifiedCategories((prev) => ({
            ...prev,
            [resp.summary.repoId]: reportToCategory(report),
          }));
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
    const seen = new Set<string>();
    const uniqueItems = result.items.filter((item) => {
      if (seen.has(item.repoId)) return false;
      seen.add(item.repoId);
      return true;
    });
    return uniqueItems.map((item) => {
      const info = classifyModelWithMemory(item, hardwareSnapshot);
      return {
        item,
        category: verifiedCategories[item.repoId] ?? info.category,
        estimatedGb: info.estimatedGb,
        budgetGb: info.budgetGb,
        memoryInfo: info,
      };
    });
  }, [result, hardwareSnapshot, verifiedCategories]);

  const memoryFallbackActive = Boolean(
    hardwareSnapshot &&
      ((hardwareSnapshot.memory.availableBytes === null &&
        hardwareSnapshot.memory.totalBytes !== null) ||
        isVramFallbackUsed(hardwareSnapshot)),
  );
  const memoryPressureLevel =
    hardwareSnapshot?.memory.pressureLevel &&
    hardwareSnapshot.memory.pressureLevel !== "normal"
      ? hardwareSnapshot.memory.pressureLevel
      : null;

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
    const filterKey = `${formatFilter}|${sort}`;
    const filterChanged = filterKey !== prevFilterKeyRef.current;
    prevFilterKeyRef.current = filterKey;

    if (filterChanged && hasLoadedRef.current) {
      void runSearch({ paginationAction: "reset" });
      return;
    }

    if (query.trim().length < 2) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runSearch({ paginationAction: "reset" });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [formatFilter, query, runSearch, sort]);

  return (
    <div className="space-y-5">
      {/* Modern Search & Filter Command Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch({ forceRefresh: false });
        }}
        className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("pages.discover.searchPlaceholder")}
              aria-label={t("pages.discover.searchPlaceholder")}
              className="h-10 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] pr-4 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            title={
              isLoading
                ? t("pages.discover.searching")
                : t("pages.discover.searchAction")
            }
            aria-label={
              isLoading
                ? t("pages.discover.searching")
                : t("pages.discover.searchAction")
            }
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={isLoading || offlineMode}
            title={t("pages.discover.refresh")}
            aria-label={t("pages.discover.refresh")}
            onClick={() => void runSearch({ forceRefresh: true })}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Quick Search Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-[var(--text-muted)]">
            {t("pages.discover.quickTopics")}:
          </span>
          {QUICK_TOPICS.map((topic) => {
            const active = query.trim().toLowerCase() === topic.toLowerCase();
            return (
              <button
                key={topic}
                type="button"
                onClick={() => setQuery(topic)}
                className={`rounded-full border px-3 py-1 font-mono text-[11px] transition-colors ${
                  active
                    ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {topic}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs">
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
                    className={`rounded-full border px-2.5 py-1 font-mono text-[11px] uppercase transition-colors ${
                      active
                        ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {fmt === "all" ? t("pages.discover.categories.all") : fmt}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.sortLabel")}:
              </span>
              <SegmentedControl
                ariaLabel={t("pages.discover.sortLabel")}
                value={sort}
                onChange={setSort}
                size="xs"
                className="w-[224px]"
                options={SORT_OPTIONS.map((opt) => ({
                  value: opt,
                  label: t(`pages.discover.sort.${opt}`),
                }))}
              />
            </div>
          </div>

          {result ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-muted)]">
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
          hideHeader
          title={t("pages.discover.emptyTitle")}
          description={t("pages.discover.emptyBody")}
          action={
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void runSearch({ forceRefresh: false })}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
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
          {memoryFallbackActive || memoryPressureLevel ? (
            <div
              role="status"
              className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-xs text-[var(--status-warn-fg)]"
            >
              {memoryFallbackActive ? (
                <p className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t("pages.discover.memoryFallbackBanner")}</span>
                </p>
              ) : null}
              {memoryPressureLevel ? (
                <p className="flex items-start gap-2">
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t("pages.discover.memoryPressureBanner", {
                      level: memoryPressureLevel.toUpperCase(),
                    })}
                  </span>
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Category Filter Tabs + Explicit Current-Page Scope */}
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                    title={
                      cat !== "all"
                        ? t(`pages.discover.categories.tooltips.${cat}`)
                        : undefined
                    }
                    onClick={() => setCategoryFilter(cat)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-transparent bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span>{t(`pages.discover.categories.${cat}`)}</span>
                    <span className="rounded-full bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {categoryCounts[cat]}
                    </span>
                  </button>
                );
              })}
            </div>

            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {t("pages.discover.categories.pageScope", {
                shown: filteredItems.length,
                total: categoryCounts.all,
              })}
            </span>
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-8 text-center text-xs text-[var(--text-muted)]">
              {t("pages.discover.categories.emptyCategory")}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {filteredItems.map(
                ({ item, category, estimatedGb, budgetGb, memoryInfo }) => {
                const isSelected = selectedRepoId === item.repoId;
                const formatTag = item.hasGguf
                  ? "GGUF"
                  : item.tags.some((tg) => tg.toLowerCase() === "mlx")
                    ? "MLX"
                    : item.tags.some((tg) => tg.toLowerCase() === "onnx")
                      ? "ONNX"
                      : item.tags.some(
                            (tg) => tg.toLowerCase() === "safetensors",
                          )
                        ? "SAFETENSORS"
                        : null;
                return (
                  <article
                    key={item.repoId}
                    className={`group flex min-h-[132px] flex-col justify-between rounded-2xl border p-4 transition-all ${
                      isSelected
                        ? "border-[var(--border-accent-soft)] bg-[var(--bg-surface-elevated)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                    }`}
                    style={{ boxShadow: "var(--shadow-card)" }}
                  >
                    {/* Top Row: Publisher + Model Name on Left, Recommendation Badge fixed Top-Right */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {item.author ?? unknown}
                        </p>
                        <h2
                          title={item.modelName}
                          className="mt-0.5 truncate font-display text-[15px] font-semibold text-[var(--text-primary)]"
                        >
                          {item.modelName}
                        </h2>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          title={t(
                            `pages.discover.categories.tooltips.${category}`,
                          )}
                          className={`shrink-0 cursor-help whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${categoryBadgeClass(category)}`}
                        >
                          {t(`pages.discover.categories.${category}`)}
                        </span>
                        {estimatedGb !== null && budgetGb !== null
                          ? (() => {
                              const diffBytes =
                                memoryInfo.estimatedBytes !== null
                                  ? Math.round(budgetGb * 1024 ** 3) -
                                    memoryInfo.estimatedBytes
                                  : null;
                              return (
                                <MemoryCompatibilityTooltip
                                  data={{
                                    statusLabel: t(
                                      `pages.discover.categories.${category}`,
                                    ),
                                    statusTone: category,
                                    unifiedMemory: memoryInfo.unifiedMemory,
                                    systemRamBytes: memoryInfo.systemRamBytes,
                                    osAvailableRamBytes:
                                      memoryInfo.osAvailableRamBytes,
                                    usableRamBudgetBytes:
                                      memoryInfo.ramBudgetBytes,
                                    usableVramBudgetBytes:
                                      memoryInfo.vramBudgetBytes,
                                    estimatedWorkingSetBytes:
                                      memoryInfo.estimatedBytes,
                                    remainingMarginBytes: diffBytes,
                                  }}
                                  trigger={
                                    <span
                                      tabIndex={0}
                                      className="inline-flex cursor-help items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-px font-mono text-[9.5px] leading-tight text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
                                    >
                                      {estimatedGb.toFixed(1)} GiB /{" "}
                                      {budgetGb.toFixed(1)} GiB
                                      <Info
                                        className="h-2.5 w-2.5 opacity-75"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  }
                                />
                              );
                            })()
                          : null}
                      </div>
                    </div>

                    {/* Bottom Row: Metrics, License, Format + Modern Pill Inspect Button */}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
                      <div className="flex min-w-0 items-center gap-2 overflow-hidden font-mono">
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px]">
                          <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          {formatCompactNumber(item.downloads, unknown)}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px]">
                          <Heart className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          {formatCompactNumber(item.likes, unknown)}
                        </span>
                        <span
                          title={
                            item.license ??
                            t("pages.discover.licenseModal.unspecifiedBadge")
                          }
                          className={`inline-flex min-w-0 max-w-[116px] items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            item.license
                              ? "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]"
                              : "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                          }`}
                        >
                          <Scale
                            className="h-2.5 w-2.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {item.license ??
                              t("pages.discover.licenseModal.unspecifiedBadge")}
                          </span>
                        </span>
                        {formatTag ? (
                          <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                            {formatTag}
                          </span>
                        ) : null}
                        {item.gated ? (
                          <span
                            title={t("pages.discover.gatedBadge")}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--status-warn-fg)]"
                          >
                            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => void openDetails(item)}
                        className="shrink-0 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)]"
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
            <div className="flex items-center justify-center pt-2">
              <button
                type="button"
                disabled={isLoading || isLoadingMore}
                onClick={() =>
                  void runSearch({
                    cursor: result.nextCursor,
                    paginationAction: "append",
                  })
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-50"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingMore ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>
                  {isLoadingMore
                    ? t("pages.discover.loadingMore")
                    : t("pages.discover.loadMore")}
                </span>
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Model Detail Modal */}
      {selectedRepoId
        ? createPortal(
            <div
              className="nb-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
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
                className="nb-modal-enter nb-glass-modal flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl"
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

                    {compatibility &&
                    compatibility.memoryWarnings &&
                    compatibility.memoryWarnings.length > 0 ? (
                      <div
                        role="status"
                        className="mt-2.5 space-y-1 rounded-[var(--radius-sm)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3 py-2 text-[11px] text-[var(--status-warn-fg)]"
                      >
                        {compatibility.memoryWarnings.map((w, idx) => (
                          <p key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle
                              className="mt-0.5 h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            <span>{w}</span>
                          </p>
                        ))}
                      </div>
                    ) : null}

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
                                <MemoryCompatibilityTooltip
                                  data={{
                                    statusLabel: t(
                                      `pages.discover.compatStatus.${artifact.status}`,
                                    ),
                                    statusTone: artifact.status,
                                    executionMode: artifact.executionMode,
                                    unifiedMemory:
                                      artifact.memoryEstimate.unifiedMemory,
                                    systemRamBytes:
                                      artifact.memoryEstimate.systemRamBytes ??
                                      hardwareSnapshot?.memory.totalBytes ??
                                      null,
                                    osAvailableRamBytes:
                                      artifact.memoryEstimate
                                        .osAvailableRamBytes ??
                                      hardwareSnapshot?.memory.availableBytes ??
                                      null,
                                    usableRamBudgetBytes:
                                      artifact.memoryEstimate
                                        .availableRamBudgetBytes,
                                    usableVramBudgetBytes:
                                      artifact.memoryEstimate
                                        .availableVramBudgetBytes,
                                    estimatedWorkingSetBytes:
                                      artifact.memoryEstimate
                                        .estimatedWorkingSetBytes,
                                    estimatedVramWorkingSetBytes:
                                      artifact.memoryEstimate
                                        .estimatedVramWorkingSetBytes ?? null,
                                    estimatedRamWorkingSetBytes:
                                      artifact.memoryEstimate
                                        .estimatedRamWorkingSetBytes ?? null,
                                    remainingMarginBytes:
                                      artifact.memoryEstimate
                                        .remainingMarginBytes ?? null,
                                    remainingVramMarginBytes:
                                      artifact.memoryEstimate
                                        .remainingVramMarginBytes ?? null,
                                    remainingRamMarginBytes:
                                      artifact.memoryEstimate
                                        .remainingRamMarginBytes ?? null,
                                  }}
                                  trigger={
                                    <span
                                      tabIndex={0}
                                      className={`inline-flex cursor-help items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${compatibilityBadgeClass(artifact.status)}`}
                                    >
                                      {t(
                                        `pages.discover.compatStatus.${artifact.status}`,
                                      )}
                                      <Info
                                        className="h-3 w-3 opacity-80"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  }
                                />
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
                              {artifact.memoryEstimate.remainingMarginBytes !==
                                undefined &&
                              artifact.memoryEstimate.remainingMarginBytes !==
                                null ? (
                                <span
                                  className={
                                    artifact.memoryEstimate
                                      .remainingMarginBytes >= 0
                                      ? "text-[var(--accent-primary)]"
                                      : "text-[var(--status-error-fg)]"
                                  }
                                >
                                  {t("pages.discover.safetyMarginLabel")}:{" "}
                                  {artifact.memoryEstimate
                                    .remainingMarginBytes >= 0
                                    ? "+"
                                    : "-"}
                                  {formatBytes(
                                    Math.abs(
                                      artifact.memoryEstimate
                                        .remainingMarginBytes,
                                    ),
                                    unknown,
                                  )}
                                </span>
                              ) : null}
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
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)]"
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
        </div>,
            document.body,
          )
        : null}

      {/* Separate Installation Roadmap Modal */}
      {installPlan
        ? createPortal(
            <div
              className="nb-backdrop-enter fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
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
                className="nb-modal-enter nb-glass-modal flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-[var(--accent-primary)]/40"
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
                        ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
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
                className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {t("actions.dismiss")}
              </button>

              {installPlan.canProceed && onStartDownload ? (
                <button
                  type="button"
                  disabled={offlineMode}
                  onClick={() => {
                    setLicenseChecked(false);
                    setLicenseConfirmPlan(installPlan);
                  }}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-transparent bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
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
        </div>,
            document.body,
          )
        : null}

      {/* Pre-Download Model License Confirmation Modal */}
      {licenseConfirmPlan && details
        ? createPortal(
            (() => {
              const compliance = classifyLicenseCompliance(
                details.summary.license,
              );
              const canDownload =
                !compliance.isUnspecified &&
                licenseChecked &&
                !isRecordingLicense &&
                !offlineMode;
              const licenseUrl = details.hubUrl;
              return (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={t("pages.discover.licenseModal.title")}
                  className="nb-backdrop-enter fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-md"
                  onClick={() => setLicenseConfirmPlan(null)}
                >
                  <div
                    className="nb-modal-enter nb-glass-modal w-full max-w-lg overflow-hidden rounded-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Download
                      className="h-4 w-4 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      {t("pages.discover.licenseModal.title")}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t("actions.dismiss")}
                    onClick={() => setLicenseConfirmPlan(null)}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-4 px-5 py-4">
                  <div>
                    <p className="font-display text-base font-bold text-[var(--text-primary)]">
                      {details.summary.modelName}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {details.summary.author ?? unknown} · Hugging Face
                    </p>
                  </div>

                  {/* Key-Value License Summary Table */}
                  <dl className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 text-xs">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseLabel")}
                      </dt>
                      <dd className="font-mono font-semibold text-[var(--text-primary)]">
                        {compliance.isUnspecified
                          ? t("pages.discover.licenseModal.unspecifiedBadge")
                          : compliance.displayLabel}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseModal.commercialUse")}
                      </dt>
                      <dd
                        className={`font-medium ${
                          compliance.commercial === "permitted"
                            ? "text-[var(--accent-primary)]"
                            : compliance.commercial === "restricted"
                              ? "text-[var(--status-error-fg)]"
                              : "text-[var(--status-warn-fg)]"
                        }`}
                      >
                        {t(
                          `pages.discover.licenseModal.usage.${compliance.commercial}`,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseModal.personalUse")}
                      </dt>
                      <dd className="font-medium text-[var(--accent-primary)]">
                        {t(
                          `pages.discover.licenseModal.usage.${compliance.personal}`,
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseModal.sourceLabel")}
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        Hugging Face
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">
                        {t("pages.discover.licenseModal.installationLabel")}
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {t("pages.discover.licenseModal.localDevice")}
                      </dd>
                    </div>
                  </dl>

                  {compliance.warningKey ? (
                    <div
                      role="alert"
                      className={`flex items-start gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-xs ${
                        compliance.isUnspecified
                          ? "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]"
                          : "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                      }`}
                    >
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {t(
                          `pages.discover.licenseModal.warnings.${compliance.warningKey}`,
                        )}
                      </span>
                    </div>
                  ) : null}

                  {details.summary.gated ? (
                    <div className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn-fg)]">
                      <Lock
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {t("pages.discover.licenseModal.gatedNotice")}
                      </span>
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t("pages.discover.licenseModal.termsHeading")}
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {t("pages.discover.licenseModal.disclaimer")}
                    </p>
                    <button
                      type="button"
                      onClick={() => void ipcClient.openExternalUrl(licenseUrl)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {t("pages.discover.licenseModal.viewFullLicense")}
                      </span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  {!compliance.isUnspecified ? (
                    <label className="flex cursor-pointer items-start gap-2.5 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={licenseChecked}
                        onChange={(e) => setLicenseChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
                      />
                      <span className="leading-snug">
                        {t("pages.discover.licenseModal.acceptCheckbox")}
                      </span>
                    </label>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => setLicenseConfirmPlan(null)}
                    className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {t("pages.models.cancelDelete")}
                  </button>
                  <button
                    type="button"
                    disabled={!canDownload}
                    onClick={async () => {
                      if (!onStartDownload || !licenseConfirmPlan) return;
                      setIsRecordingLicense(true);
                      try {
                        await ipcClient.licenseAccept({
                          modelId: details.summary.repoId,
                          publisher: details.summary.author,
                          modelRevision: details.commitSha ?? "main",
                          licenseType: compliance.displayLabel,
                          licenseUrl,
                          gated: details.summary.gated,
                        });
                        const planToRun = licenseConfirmPlan;
                        setLicenseConfirmPlan(null);
                        closeDetailsModal();
                        await onStartDownload(planToRun);
                      } catch (err) {
                        setError(normalizeIpcError(err));
                      } finally {
                        setIsRecordingLicense(false);
                      }
                    }}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-transparent bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {t("pages.discover.licenseModal.downloadAction")}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          );
        })(),
            document.body,
          )
        : null}
    </div>
  );
}
