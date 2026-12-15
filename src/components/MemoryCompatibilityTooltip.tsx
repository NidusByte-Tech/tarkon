import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, MemoryStick } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "../lib/format/bytes";
import type { CompatibilityStatus, ExecutionMode } from "../lib/ipc/types";

export interface MemoryBreakdownData {
  statusLabel: string;
  statusTone: CompatibilityStatus | "recommended";
  executionMode?: ExecutionMode;
  unifiedMemory: boolean;
  systemRamBytes: number | null;
  osAvailableRamBytes: number | null;
  usableRamBudgetBytes: number | null;
  usableVramBudgetBytes: number | null;
  estimatedWorkingSetBytes: number | null;
  estimatedVramWorkingSetBytes?: number | null;
  estimatedRamWorkingSetBytes?: number | null;
  remainingMarginBytes: number | null;
  remainingVramMarginBytes?: number | null;
  remainingRamMarginBytes?: number | null;
}

interface MemoryCompatibilityTooltipProps {
  data: MemoryBreakdownData;
  trigger: React.ReactNode;
  align?: "left" | "right";
}

function statusTextClass(tone: CompatibilityStatus | "recommended"): string {
  switch (tone) {
    case "optimal":
    case "recommended":
    case "compatible":
      return "text-[var(--accent-primary)]";
    case "limited":
      return "text-[var(--status-warn-fg)]";
    case "incompatible":
      return "text-[var(--status-error-fg)]";
    default:
      return "text-[var(--text-secondary)]";
  }
}

function formatSignedBytes(
  bytes: number | null | undefined,
  unknown: string,
): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return unknown;
  }
  const formatted = formatBytes(Math.abs(bytes), unknown);
  if (bytes < 0) {
    return `-${formatted}`;
  }
  return formatted;
}

function computeBarPercent(
  used: number | null | undefined,
  budget: number | null | undefined,
): number {
  if (
    used === null ||
    used === undefined ||
    budget === null ||
    budget === undefined
  ) {
    return 0;
  }
  if (budget <= 0) {
    return used > 0 ? 100 : 0;
  }
  return Math.max(0, Math.min(100, Math.round((used / budget) * 100)));
}

function barColorClass(pct: number, margin: number | null | undefined): string {
  if ((margin !== null && margin !== undefined && margin < 0) || pct > 95) {
    return "bg-[var(--status-error-fg)]";
  }
  if (pct > 80) {
    return "bg-[var(--status-warn-fg)]";
  }
  return "bg-[var(--accent-primary)]";
}

const VIEWPORT_PADDING = 12;
const TOOLTIP_GAP = 8;
const TOOLTIP_WIDTH = 288; // w-72

export function MemoryCompatibilityTooltip({
  data,
  trigger,
  align = "right",
}: MemoryCompatibilityTooltipProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: -9999,
    left: -9999,
  });

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const tooltipRect = tooltipRef.current?.getBoundingClientRect();
    const width = tooltipRect?.width || TOOLTIP_WIDTH;
    const height = tooltipRect?.height || 260;

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Horizontal alignment clamped to viewport
    let left = align === "left" ? triggerRect.left : triggerRect.right - width;
    if (left + width > vw - VIEWPORT_PADDING) {
      left = vw - VIEWPORT_PADDING - width;
    }
    if (left < VIEWPORT_PADDING) {
      left = VIEWPORT_PADDING;
    }

    // Prefer opening below; flip above if bottom would clip past viewport
    const spaceBelow = vh - triggerRect.bottom - TOOLTIP_GAP - VIEWPORT_PADDING;
    const spaceAbove = triggerRect.top - TOOLTIP_GAP - VIEWPORT_PADDING;

    let top: number;
    if (spaceBelow >= height || spaceBelow >= spaceAbove) {
      top = Math.min(
        triggerRect.bottom + TOOLTIP_GAP,
        vh - VIEWPORT_PADDING - height,
      );
    } else {
      top = Math.max(VIEWPORT_PADDING, triggerRect.top - TOOLTIP_GAP - height);
    }

    setCoords({ top, left });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open, updatePosition]);

  const showSeparateGpuAndRam =
    !data.unifiedMemory &&
    data.usableVramBudgetBytes !== null &&
    (data.executionMode === "gpuOffload" || data.executionMode === "hybrid");

  const primaryBudget = showSeparateGpuAndRam
    ? data.usableVramBudgetBytes
    : !data.unifiedMemory &&
        data.usableVramBudgetBytes !== null &&
        (data.usableRamBudgetBytes === null ||
          data.usableVramBudgetBytes > data.usableRamBudgetBytes)
      ? data.usableVramBudgetBytes
      : data.usableRamBudgetBytes;

  const singleBarPct = computeBarPercent(
    data.estimatedWorkingSetBytes,
    primaryBudget,
  );
  const vramBarPct = computeBarPercent(
    data.estimatedVramWorkingSetBytes,
    data.usableVramBudgetBytes,
  );
  const ramBarPct = computeBarPercent(
    data.estimatedRamWorkingSetBytes,
    data.usableRamBudgetBytes,
  );

  const tooltipNode = open ? (
    <div
      ref={tooltipRef}
      role="tooltip"
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
      className="pointer-events-none fixed z-[9999] w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-3 text-left text-[11px] text-[var(--text-secondary)] shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <MemoryStick
            className="h-3.5 w-3.5 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          {t("pages.discover.memoryTooltip.title")}
        </span>
        <span
          className={`inline-flex items-center gap-1 font-semibold ${statusTextClass(data.statusTone)}`}
        >
          {data.statusLabel}
          <Info className="h-3 w-3 opacity-80" aria-hidden="true" />
        </span>
      </div>

      {/* Breakdown body */}
      <div className="mt-2 space-y-2">
        <p className="font-semibold text-[var(--text-primary)]">
          {t("pages.discover.memoryTooltip.breakdownTitle")}
        </p>

        {showSeparateGpuAndRam ? (
          <>
            {/* GPU VRAM section */}
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.vramSection")}
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.usableVramBudget")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.usableVramBudgetBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.estimatedVramUsage")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.estimatedVramWorkingSetBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.remainingHeadroom")}
                </span>
                <span
                  className={`font-mono font-medium ${
                    (data.remainingVramMarginBytes ?? 0) >= 0
                      ? "text-[var(--accent-primary)]"
                      : "text-[var(--status-error-fg)]"
                  }`}
                >
                  {formatSignedBytes(data.remainingVramMarginBytes, unknown)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                <div
                  className={`h-full rounded-full ${barColorClass(vramBarPct, data.remainingVramMarginBytes)}`}
                  style={{ width: `${vramBarPct}%` }}
                />
              </div>
            </div>

            {/* System RAM section */}
            <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.ramSection")}
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.systemRam")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.systemRamBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.availableRamOs")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.osAvailableRamBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.usableRamBudget")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.usableRamBudgetBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.estimatedRamUsage")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.estimatedRamWorkingSetBytes, unknown)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.remainingHeadroom")}
                </span>
                <span
                  className={`font-mono font-medium ${
                    (data.remainingRamMarginBytes ?? 0) >= 0
                      ? "text-[var(--accent-primary)]"
                      : "text-[var(--status-error-fg)]"
                  }`}
                >
                  {formatSignedBytes(data.remainingRamMarginBytes, unknown)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                <div
                  className={`h-full rounded-full ${barColorClass(ramBarPct, data.remainingRamMarginBytes)}`}
                  style={{ width: `${ramBarPct}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.systemRam")}
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {formatBytes(data.systemRamBytes, unknown)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.availableRamOs")}
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {formatBytes(data.osAvailableRamBytes, unknown)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">
                {data.unifiedMemory
                  ? t("pages.discover.memoryTooltip.usableUnifiedBudget")
                  : t("pages.discover.memoryTooltip.usableRamBudget")}
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {formatBytes(data.usableRamBudgetBytes, unknown)}
              </span>
            </div>
            {!data.unifiedMemory && data.usableVramBudgetBytes !== null ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  {t("pages.discover.memoryTooltip.usableVramBudget")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {formatBytes(data.usableVramBudgetBytes, unknown)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.estimatedWorkingSet")}
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {formatBytes(data.estimatedWorkingSetBytes, unknown)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">
                {t("pages.discover.memoryTooltip.remainingHeadroom")}
              </span>
              <span
                className={`font-mono font-medium ${
                  (data.remainingMarginBytes ?? 0) >= 0
                    ? "text-[var(--accent-primary)]"
                    : "text-[var(--status-error-fg)]"
                }`}
              >
                {formatSignedBytes(data.remainingMarginBytes, unknown)}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
              <div
                className={`h-full rounded-full ${barColorClass(singleBarPct, data.remainingMarginBytes)}`}
                style={{ width: `${singleBarPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* OS reporting disclaimer */}
      <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
        {t("pages.discover.memoryTooltip.disclaimer")}
      </p>
    </div>
  ) : null;

  return (
    <span
      ref={triggerRef}
      className="inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {trigger}
      {tooltipNode ? createPortal(tooltipNode, document.body) : null}
    </span>
  );
}
