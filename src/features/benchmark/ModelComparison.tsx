import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { GitCompareArrows, Square } from "lucide-react";
import { useTranslation } from "react-i18next";

import { BUTTON_DANGER, BUTTON_PRIMARY } from "@/components/controlStyles";
import { SafeMessageBody } from "@/components/SafeMessageBody";
import { ThemedSelect } from "@/components/ThemedSelect";
import {
  charsPerSecond,
  modelLabel,
  type ComparisonResult,
} from "@/features/benchmark/comparison";
import {
  ipcClient,
  isTauriRuntime,
  normalizeIpcError,
} from "@/lib/ipc/client";
import type {
  InferenceDeltaEvent,
  InferenceDoneEvent,
  InstalledModelManifest,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface ModelComparisonProps {
  models: InstalledModelManifest[];
  /** True while something else (chat, benchmark, model start) is using the runtime. */
  runtimeBusy: boolean;
  onRuntimeChanged: (status: RuntimeStatusSnapshot) => void;
}

/**
 * Runs one prompt on two installed models, one after the other (only one model is loaded at
 * a time), and shows the answers side by side with measured timings.
 */
export function ModelComparison({
  models,
  runtimeBusy,
  onRuntimeChanged,
}: ModelComparisonProps) {
  const { t } = useTranslation();
  const [modelA, setModelA] = useState("");
  const [modelB, setModelB] = useState("");
  const [prompt, setPrompt] = useState("");
  const [results, setResults] = useState<ComparisonResult[]>([]);
  const [running, setRunning] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);

  const requestRef = useRef<string | null>(null);
  const slotRef = useRef(0);
  const startedAtRef = useRef(0);
  const abortRef = useRef(false);
  const finishRef = useRef<(() => void) | null>(null);

  const effectiveA = modelA || models[0]?.id || "";
  const effectiveB = modelB || models[1]?.id || "";

  const patchResult = useCallback(
    (slot: number, change: (prev: ComparisonResult) => ComparisonResult) => {
      setResults((prev) => prev.map((r, i) => (i === slot ? change(r) : r)));
    },
    [],
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const isOwn = (requestId: string) =>
      requestRef.current === "pending" || requestRef.current === requestId;

    void listen<InferenceDeltaEvent>("inference:delta", (event) => {
      if (!requestRef.current || !isOwn(event.payload.requestId)) return;
      const elapsed = Math.round(performance.now() - startedAtRef.current);
      patchResult(slotRef.current, (r) => ({
        ...r,
        text: r.text + event.payload.delta,
        firstTextMs: r.firstTextMs ?? elapsed,
      }));
    }).then((fn) => (disposed ? fn() : unlisteners.push(fn)));

    void listen<InferenceDoneEvent>("inference:done", (event) => {
      if (!requestRef.current || !isOwn(event.payload.requestId)) return;
      requestRef.current = null;
      const elapsed = Math.round(performance.now() - startedAtRef.current);
      patchResult(slotRef.current, (r) => ({
        ...r,
        totalMs: elapsed,
        error: event.payload.error,
        done: true,
      }));
      finishRef.current?.();
    }).then((fn) => (disposed ? fn() : unlisteners.push(fn)));

    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, [patchResult]);

  const runOne = useCallback(
    async (slot: number, modelId: string, question: string) => {
      const label = patchLabel(models, modelId);
      setLoadingLabel(label);
      try {
        const status = await ipcClient.runtimeStart(modelId, "balanced", false);
        onRuntimeChanged(status);
        if (status.state !== "running") {
          throw new Error(status.lastError ?? t("pages.benchmark.compareLoadFailed"));
        }
        setLoadingLabel(null);
        if (abortRef.current) return;
        const finished = new Promise<void>((resolve) => {
          finishRef.current = resolve;
        });
        slotRef.current = slot;
        startedAtRef.current = performance.now();
        requestRef.current = "pending";
        const { requestId } = await ipcClient.inferenceGenerate(
          [{ role: "user", content: question }],
          { temperature: 0, topP: 0.9, maxTokens: 512 },
        );
        if (requestRef.current === "pending") requestRef.current = requestId;
        await finished;
      } catch (err) {
        requestRef.current = null;
        setLoadingLabel(null);
        patchResult(slot, (r) => ({
          ...r,
          error: normalizeIpcError(err).message,
          done: true,
        }));
      }
    },
    [models, onRuntimeChanged, patchResult, t],
  );

  const handleRun = useCallback(async () => {
    const question = prompt.trim();
    if (!question || !effectiveA || !effectiveB || effectiveA === effectiveB) {
      return;
    }
    abortRef.current = false;
    setRunning(true);
    const ids = [effectiveA, effectiveB];
    setResults(
      ids.map((modelId) => ({
        modelId,
        label: patchLabel(models, modelId),
        text: "",
        firstTextMs: null,
        totalMs: null,
        error: null,
        done: false,
      })),
    );
    for (const [slot, modelId] of ids.entries()) {
      if (abortRef.current) break;
      await runOne(slot, modelId, question);
    }
    setRunning(false);
    setLoadingLabel(null);
  }, [effectiveA, effectiveB, models, prompt, runOne]);

  const handleStop = useCallback(() => {
    abortRef.current = true;
    const requestId = requestRef.current;
    if (requestId && requestId !== "pending") {
      void ipcClient.inferenceCancel(requestId).catch(() => {});
    }
  }, []);

  const options = models.map((m) => ({ value: m.id, label: modelLabel(m) }));
  const sameModel = effectiveA !== "" && effectiveA === effectiveB;
  const canRun =
    models.length >= 2 &&
    !sameModel &&
    prompt.trim().length > 0 &&
    !runtimeBusy &&
    !running;

  return (
    <section
      aria-labelledby="model-comparison-title"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <h2
        id="model-comparison-title"
        className="flex items-center gap-2 font-display text-base font-semibold text-[var(--text-primary)]"
      >
        <GitCompareArrows
          className="h-4 w-4 text-[var(--accent-primary)]"
          aria-hidden="true"
        />
        {t("pages.benchmark.compareTitle")}
      </h2>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        {t("pages.benchmark.compareDesc")}
      </p>

      {models.length < 2 ? (
        <p className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-muted)]">
          {t("pages.benchmark.compareNeedTwo")}
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <ThemedSelect
              ariaLabel={t("pages.benchmark.compareModelA")}
              value={effectiveA}
              options={options}
              onChange={setModelA}
              disabled={running}
            />
            <ThemedSelect
              ariaLabel={t("pages.benchmark.compareModelB")}
              value={effectiveB}
              options={options}
              onChange={setModelB}
              disabled={running}
            />
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            disabled={running}
            placeholder={t("pages.benchmark.comparePromptPlaceholder")}
            aria-label={t("pages.benchmark.comparePromptPlaceholder")}
            className="mt-3 w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-xs text-[var(--text-muted)]">
              {sameModel
                ? t("pages.benchmark.compareSameModel")
                : loadingLabel
                  ? t("pages.benchmark.compareLoading", { model: loadingLabel })
                  : runtimeBusy && !running
                    ? t("pages.benchmark.compareBusy")
                    : ""}
            </p>
            {running ? (
              <button type="button" onClick={handleStop} className={BUTTON_DANGER}>
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("pages.benchmark.compareStop")}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canRun}
                onClick={() => void handleRun()}
                className={BUTTON_PRIMARY}
              >
                <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("pages.benchmark.compareRun")}</span>
              </button>
            )}
          </div>
        </>
      )}

      {results.length > 0 ? (
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {results.map((result) => {
            const speed = charsPerSecond(result);
            return (
              <article
                key={result.modelId}
                className="flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4"
              >
                <h3 className="truncate font-display text-xs font-semibold text-[var(--text-primary)]">
                  {result.label}
                </h3>
                <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[var(--text-muted)]">
                  <div className="flex gap-1">
                    <dt>{t("pages.benchmark.compareFirstText")}</dt>
                    <dd className="text-[var(--text-primary)]">
                      {result.firstTextMs !== null ? `${result.firstTextMs} ms` : "—"}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("pages.benchmark.compareTotal")}</dt>
                    <dd className="text-[var(--text-primary)]">
                      {result.totalMs !== null
                        ? `${(result.totalMs / 1000).toFixed(1)} s`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("pages.benchmark.compareSpeed")}</dt>
                    <dd className="text-[var(--text-primary)]">
                      {speed !== null
                        ? t("pages.benchmark.compareCharsPerSec", { count: speed })
                        : "—"}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 min-h-[80px] border-t border-[var(--border-subtle)] pt-3 text-sm text-[var(--text-primary)]">
                  {result.error ? (
                    <p className="text-xs text-[var(--status-error-fg)]">
                      {result.error}
                    </p>
                  ) : result.text ? (
                    <SafeMessageBody
                      content={result.text}
                      isStreaming={!result.done}
                    />
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      {result.done
                        ? t("pages.benchmark.compareEmpty")
                        : t("pages.benchmark.compareWaiting")}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function patchLabel(models: InstalledModelManifest[], modelId: string): string {
  const model = models.find((m) => m.id === modelId);
  return model ? modelLabel(model) : modelId;
}
