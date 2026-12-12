import { useState } from "react";
import {
  AlertTriangle,
  Play,
  Send,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import type {
  ChatMessage,
  InferenceOptions,
  InstalledModelManifest,
  RuntimeProfile,
  RuntimeState,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

interface PlaygroundPageProps {
  models: InstalledModelManifest[];
  runtimeStatus: RuntimeStatusSnapshot;
  messages: ChatMessage[];
  isStarting: boolean;
  isGenerating: boolean;
  onStartModel: (
    modelId: string,
    profile: RuntimeProfile,
    forceCpu: boolean,
  ) => Promise<void>;
  onStopModel: () => Promise<void>;
  onSendMessage: (
    content: string,
    options: InferenceOptions,
  ) => Promise<void>;
  onCancelGeneration: () => Promise<void>;
  onClearChat: () => void;
  onGoToModels: () => void;
}

const PROFILES: readonly RuntimeProfile[] = ["eco", "balanced", "performance"];

function runtimeBadgeClass(state: RuntimeState): string {
  switch (state) {
    case "running":
      return "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
    case "starting":
    case "loading":
    case "stopping":
      return "border-[var(--border-subtle)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]";
    case "not_installed":
    case "error":
      return "border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)]";
    case "ready":
    case "stopped":
      return "border-[var(--border-subtle)] bg-[var(--status-muted-bg)] text-[var(--text-muted)]";
  }
}

export function PlaygroundPage({
  models,
  runtimeStatus,
  messages,
  isStarting,
  isGenerating,
  onStartModel,
  onStopModel,
  onSendMessage,
  onCancelGeneration,
  onClearChat,
  onGoToModels,
}: PlaygroundPageProps) {
  const { t } = useTranslation();
  const [selectedModelId, setSelectedModelId] = useState<string>(
    runtimeStatus.activeModelId ?? models[0]?.id ?? "",
  );
  const [profile, setProfile] = useState<RuntimeProfile>("balanced");
  const [prompt, setPrompt] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(512);

  if (models.length === 0) {
    return (
      <EmptyState
        icon={Terminal}
        title={t("pages.playground.noModelsTitle")}
        description={t("pages.playground.noModelsBody")}
        stageTag={t("pages.playground.stageTag")}
        action={
          <button
            type="button"
            onClick={onGoToModels}
            className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
          >
            {t("pages.playground.goToModels")}
          </button>
        }
      />
    );
  }

  const effectiveModelId =
    selectedModelId && models.some((m) => m.id === selectedModelId)
      ? selectedModelId
      : (models[0]?.id ?? "");

  const isRunning = runtimeStatus.state === "running";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || !isRunning || isGenerating) return;
    setPrompt("");
    await onSendMessage(trimmed, {
      temperature,
      topP: 0.9,
      maxTokens,
    });
  }

  return (
    <div className="space-y-4">
      {/* Runtime Control Header */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label={t("pages.playground.selectModel")}
              value={effectiveModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              disabled={isRunning || isStarting}
              className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] disabled:opacity-60"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.repoId} ({m.quantization ?? "GGUF"})
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label={t("pages.playground.profileLabel")}
              className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
            >
              {PROFILES.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={isRunning || isStarting}
                  aria-pressed={profile === p}
                  onClick={() => setProfile(p)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
                    profile === p
                      ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t(`pages.discover.profiles.${p}`)}
                </button>
              ))}
            </div>

            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${runtimeBadgeClass(runtimeStatus.state)}`}
            >
              {t(`pages.playground.states.${runtimeStatus.state}`)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={() => void onStopModel()}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-3.5 py-1.5 text-xs font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("pages.playground.stopModel")}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isStarting || !effectiveModelId}
                onClick={() =>
                  void onStartModel(effectiveModelId, profile, false)
                }
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isStarting
                    ? t("pages.playground.startingModel")
                    : t("pages.playground.startModel")}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Active Config & Tuning Controls */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-mono">
              <span>Temp</span>
              <input
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[var(--text-primary)]"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 font-mono">
              <span>Max Tokens</span>
              <input
                type="number"
                min={32}
                max={4096}
                step={64}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[var(--text-primary)]"
              />
            </label>
            {runtimeStatus.config ? (
              <span className="font-mono uppercase">
                127.0.0.1:{runtimeStatus.port} • {runtimeStatus.backend} •{" "}
                {runtimeStatus.config.contextSize} ctx • ngl=
                {runtimeStatus.config.gpuLayers}
              </span>
            ) : null}
          </div>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.playground.clearChat")}</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* OOM / Error / Not Installed Alert */}
      {runtimeStatus.lastError || runtimeStatus.state === "not_installed" ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-4 py-3 text-xs text-[var(--status-warn-fg)] sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {runtimeStatus.oomDetected
                  ? t("pages.playground.oomTitle")
                  : t("pages.playground.runtimeNoticeTitle")}
              </p>
              <p className="mt-0.5">
                {runtimeStatus.suggestedFallback ??
                  runtimeStatus.lastError ??
                  t("pages.playground.notInstalledHint")}
              </p>
            </div>
          </div>

          {runtimeStatus.oomDetected ? (
            <button
              type="button"
              disabled={isStarting}
              onClick={() => void onStartModel(effectiveModelId, "eco", true)}
              className="shrink-0 rounded-[var(--radius-sm)] border border-current px-3 py-1.5 font-semibold"
            >
              {t("pages.playground.retryCpuFallback")}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Chat Transcript */}
      <section
        aria-label={t("pages.playground.transcriptLabel")}
        className="flex min-h-[320px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      >
        <div className="max-h-[420px] flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--text-muted)]">
              {isRunning
                ? t("pages.playground.readyPromptHint")
                : t("pages.playground.startFirstHint")}
            </p>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`rounded-[var(--radius-md)] px-4 py-3 text-sm ${
                  msg.role === "user"
                    ? "ml-auto max-w-[85%] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]"
                    : "mr-auto max-w-[90%] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                }`}
              >
                <p className="mb-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                  {msg.role}
                </p>
                <p className="whitespace-pre-wrap leading-relaxed">
                  {msg.content}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Prompt Input */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="mt-4 flex items-end gap-2 border-t border-[var(--border-subtle)] pt-3"
        >
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            disabled={!isRunning || isGenerating}
            placeholder={t("pages.playground.promptPlaceholder")}
            aria-label={t("pages.playground.promptPlaceholder")}
            className="flex-1 resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
          />
          {isGenerating ? (
            <button
              type="button"
              onClick={() => void onCancelGeneration()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-4 py-2 text-xs font-semibold text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.playground.cancelGeneration")}</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!isRunning || !prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.playground.send")}</span>
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
