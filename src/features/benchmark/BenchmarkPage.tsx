import { Activity, Play } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ModelComparison } from "@/features/benchmark/ModelComparison";

import {
  BUTTON_PRIMARY,
} from "@/components/controlStyles";
import { EmptyState } from "@/components/EmptyState";
import type {
  InstalledModelManifest, BenchmarkResult, RuntimeStatusSnapshot } from "@/lib/ipc/types";

interface BenchmarkPageProps {
  runtimeStatus: RuntimeStatusSnapshot;
  results: BenchmarkResult[];
  isRunning: boolean;
  onRunBenchmark: () => Promise<void>;
  onGoToPlayground?: () => void;
  /** Installed models offered in the side-by-side comparison. */
  models?: InstalledModelManifest[];
  /** True while a chat answer is being generated or a model is starting. */
  runtimeBusy?: boolean;
  onRuntimeChanged?: (status: RuntimeStatusSnapshot) => void;
}

export function BenchmarkPage({
  runtimeStatus,
  results,
  isRunning,
  onRunBenchmark,
  models = [],
  runtimeBusy = false,
  onRuntimeChanged,
}: BenchmarkPageProps) {
  const { t } = useTranslation();
  const isModelRunning = runtimeStatus.state === "running";
  const latest = results[0] ?? null;

  return (
    <div className="space-y-6">
      <section
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div>
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            {t("pages.benchmark.runnerTitle")}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isModelRunning && runtimeStatus.activeModelId
              ? t("pages.benchmark.readyDesc", {
                  model: runtimeStatus.activeModelId,
                })
              : t("pages.benchmark.needModelDesc")}
          </p>
        </div>

        <button
          type="button"
          disabled={!isModelRunning || isRunning}
          onClick={() => void onRunBenchmark()}
          className={BUTTON_PRIMARY}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {isRunning
              ? t("pages.benchmark.running")
              : t("pages.benchmark.runAction")}
          </span>
        </button>
      </section>

      {latest ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <article className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.benchmark.medianTtft")}
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[var(--accent-primary)]">
              {latest.medianTtftMs} ms
            </p>
          </article>

          <article className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.benchmark.medianSpeed")}
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[var(--text-primary)]">
              {latest.medianTokensPerSec} tok/s
            </p>
            {latest.tokenCountEstimated ? (
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {t("pages.benchmark.estimatedNote")}
              </p>
            ) : null}
          </article>

          <article className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <p className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
              {t("pages.benchmark.conditions")}
            </p>
            <p className="mt-2 font-mono text-sm text-[var(--text-primary)] uppercase">
              {latest.backend} • {latest.contextSize} ctx • ngl={latest.gpuLayers}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              {latest.warmupRuns} warmup + {latest.measuredRuns} runs
            </p>
          </article>
        </div>
      ) : null}

      {results.length === 0 ? (
        <EmptyState
          icon={Activity}
          title={t("pages.benchmark.emptyTitle")}
          description={t("pages.benchmark.emptyBody")}
          stageTag={t("pages.benchmark.stageTag")}
        />
      ) : (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            {t("pages.benchmark.historyTitle")}
          </h3>
          <ul className="mt-3 space-y-2">
            {results.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-mono font-semibold text-[var(--text-primary)]">
                    {item.modelId}
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {item.timestamp} • {item.backend.toUpperCase()} •{" "}
                    {item.contextSize} ctx
                  </p>
                </div>
                <div className="flex items-center gap-4 font-mono">
                  <span className="text-[var(--accent-primary)]">
                    TTFT: {item.medianTtftMs} ms
                  </span>
                  <span className="text-[var(--text-primary)]">
                    {item.medianTokensPerSec} tok/s
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {onRuntimeChanged ? (
        <ModelComparison
          models={models}
          runtimeBusy={runtimeBusy || isRunning}
          onRuntimeChanged={onRuntimeChanged}
        />
      ) : null}
    </div>
  );
}
