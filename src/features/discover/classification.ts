// Pure Discover helpers: memory-based model classification, category and badge mapping.

import type {
  CatalogModelSummary,
  CompatibilityReport,
  CompatibilityStatus,
  HardwareSnapshot,
} from "@/lib/ipc/types";

export type ModelCategory = "all" | "recommended" | "compatible" | "incompatible";
export type ClassifiedCategory = Exclude<ModelCategory, "all">;
export type FormatFilter = "gguf" | "safetensors" | "onnx" | "mlx" | "all";

export const FORMAT_FILTERS: readonly FormatFilter[] = [
  "gguf",
  "safetensors",
  "onnx",
  "mlx",
  "all",
];

export const CATEGORY_TABS: readonly ModelCategory[] = [
  "all",
  "recommended",
  "compatible",
  "incompatible",
];

export function extractParamBillions(repoId: string, modelName: string): number | null {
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

export interface ModelClassification {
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

export function classifyModelWithMemory(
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

export function isVramFallbackUsed(snapshot: HardwareSnapshot): boolean {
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

export function reportToCategory(report: CompatibilityReport): ClassifiedCategory {
  const best = report.artifacts[0];
  if (!best) return "incompatible";
  if (best.status === "optimal") return "recommended";
  if (best.status === "compatible" || best.status === "limited") {
    return "compatible";
  }
  return "incompatible";
}

export function categoryBadgeClass(category: ClassifiedCategory): string {
  switch (category) {
    case "recommended":
      return "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "compatible":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "incompatible":
      return "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]";
  }
}


export function compatibilityBadgeClass(status: CompatibilityStatus): string {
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

export function formatCompactNumber(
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

export const QUICK_TOPICS = [
  "Qwen2.5",
  "Llama",
  "Mistral",
  "Gemma",
  "DeepSeek",
  "Coder",
] as const;
