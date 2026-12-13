import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  User,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/SegmentedControl";
import { ThemedSelect } from "@/components/ThemedSelect";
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
  isInstallingRuntime?: boolean;
  offlineMode?: boolean;
  isGenerating: boolean;
  onStartModel: (
    modelId: string,
    profile: RuntimeProfile,
    forceCpu: boolean,
  ) => Promise<void>;
  onStopModel: () => Promise<void>;
  onInstallRuntime?: () => Promise<void>;
  onRescanRuntime?: () => Promise<void>;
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

interface MessageSegment {
  type: "text" | "code" | "think";
  lang?: string;
  content: string;
}

/** Splits `<think>...</think>` reasoning blocks and fenced ``` code blocks safely as plain text. */
function parseMessageSegments(content: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const tokenRegex =
    /<think>([\s\S]*?)(?:<\/think>|$)|```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      const before = content
        .slice(lastIndex, match.index)
        .replace(/<\/?think>/g, "");
      if (before.trim().length > 0) {
        segments.push({ type: "text", content: before.trim() });
      }
    }
    if (match[1] !== undefined) {
      const cleanedThink = match[1].replace(/<\/?think>/g, "").trim();
      if (cleanedThink.length > 0) {
        segments.push({
          type: "think",
          content: cleanedThink,
        });
      }
    } else {
      segments.push({
        type: "code",
        lang: match[2] || "code",
        content: (match[3] ?? "").replace(/\n$/, ""),
      });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    const rest = content.slice(lastIndex).replace(/<\/?think>/g, "");
    if (rest.trim().length > 0) {
      segments.push({ type: "text", content: rest.trim() });
    }
  }
  return segments.length > 0 ? segments : [{ type: "text", content }];
}

/** Renders safe inline Markdown (**bold**, *italic*, `code`) as React nodes (zero raw HTML). */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const inlineRegex = /\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = inlineRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      nodes.push(
        <strong
          key={key++}
          className="font-semibold text-[var(--text-primary)]"
        >
          {match[1]}
        </strong>,
      );
    } else if (match[2] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--accent-primary)]"
        >
          {match[2]}
        </code>,
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        <em key={key++} className="italic">
          {match[3]}
        </em>,
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function SafeMessageBody({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const { t } = useTranslation();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [showThinking, setShowThinking] = useState(false);

  if (content.trim().length === 0) {
    if (isStreaming) {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
          <span>{t("pages.playground.thinkingInProgress")}</span>
        </span>
      );
    }
    return null;
  }

  const segments = parseMessageSegments(content);
  const thinkSegments = segments.filter((s) => s.type === "think");
  const answerSegments = segments.filter((s) => s.type !== "think");
  const hasFinalAnswer = answerSegments.some(
    (s) => s.content.trim().length > 0,
  );
  const combinedThinking = thinkSegments.map((s) => s.content).join("\n\n");

  return (
    <div className="space-y-2.5">
      {/* Direct final answer always comes first */}
      {hasFinalAnswer ? (
        answerSegments.map((seg, idx) =>
          seg.type === "code" ? (
            <div
              key={idx}
              className="overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                <span>{seg.lang}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(seg.content);
                    setCopiedIdx(idx);
                    window.setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {copiedIdx === idx ? (
                    <>
                      <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                      <span>{t("actions.copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{t("actions.copy")}</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                <code>{seg.content}</code>
              </pre>
            </div>
          ) : (
            <p key={idx} className="whitespace-pre-wrap leading-relaxed">
              {renderInlineMarkdown(seg.content)}
            </p>
          ),
        )
      ) : isStreaming ? (
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
          <span>{t("pages.playground.thinkingInProgress")}</span>
        </span>
      ) : combinedThinking.length > 0 ? (
        <p className="whitespace-pre-wrap leading-relaxed">
          {combinedThinking}
        </p>
      ) : null}

      {/* Optional collapsible reasoning toggle (only when separate final answer exists) */}
      {hasFinalAnswer && combinedThinking.length > 0 ? (
        <div className="space-y-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setShowThinking((prev) => !prev)}
            className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {showThinking
              ? t("pages.playground.hideThinking")
              : t("pages.playground.showThinking")}
          </button>
          {showThinking ? (
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-2 text-xs text-[var(--text-muted)]">
              <p className="whitespace-pre-wrap leading-relaxed">
                {combinedThinking}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function PlaygroundPage({
  models,
  runtimeStatus,
  messages,
  isStarting,
  isInstallingRuntime = false,
  offlineMode = false,
  isGenerating,
  onStartModel,
  onStopModel,
  onInstallRuntime,
  onRescanRuntime,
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
  const [maxTokens, setMaxTokens] = useState(1024);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const messagesListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = messagesListRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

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
      {/* Guided llama.cpp Runtime Setup Card when not installed */}
      {runtimeStatus.state === "not_installed" ? (
        <section
          role="alert"
          aria-label={t("pages.playground.runtimeSetupTitle")}
          className="rounded-[var(--radius-lg)] border border-[var(--status-warn-fg)] bg-[var(--bg-surface)] p-5 text-xs"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  {t("pages.playground.runtimeSetupTitle")}
                </h2>
                <p className="max-w-2xl leading-relaxed text-[var(--text-secondary)]">
                  {t("pages.playground.runtimeSetupBody")}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {onInstallRuntime ? (
                <button
                  type="button"
                  disabled={isInstallingRuntime || offlineMode}
                  onClick={() => void onInstallRuntime()}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  {isInstallingRuntime ? (
                    <RefreshCw
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isInstallingRuntime
                      ? t("pages.playground.installingRuntime")
                      : t("pages.playground.installRuntimeAction")}
                  </span>
                </button>
              ) : null}

              {onRescanRuntime ? (
                <button
                  type="button"
                  disabled={isInstallingRuntime}
                  onClick={() => void onRescanRuntime()}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.rescanRuntime")}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Step-by-step manual / offline instructions */}
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 md:grid-cols-2">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <FolderOpen
                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{t("pages.playground.manualFolderTitle")}</span>
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {t("pages.playground.manualFolderDesc")}
              </p>
              {runtimeStatus.managedRuntimeDir ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                  <code className="truncate font-mono text-[11px] text-[var(--text-primary)]">
                    {runtimeStatus.managedRuntimeDir}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        runtimeStatus.managedRuntimeDir ?? "",
                      );
                      setCopiedPath(true);
                      window.setTimeout(() => setCopiedPath(false), 1500);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    {copiedPath ? (
                      <>
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>{t("actions.copied")}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>{t("actions.copy")}</span>
                      </>
                    )}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <ExternalLink
                  className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{t("pages.playground.manualAlternativeTitle")}</span>
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {t("pages.playground.manualAlternativeDesc")}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <code className="rounded bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-primary)]">
                  winget install ggml.llamacpp
                </code>
                <a
                  href="https://github.com/ggml-org/llama.cpp/releases/latest"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent-primary)] hover:underline"
                >
                  <span>GitHub Releases</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>

          {offlineMode ? (
            <p className="mt-3 text-[11px] text-[var(--status-warn-fg)]">
              {t("pages.playground.runtimeOfflineNote")}
            </p>
          ) : null}
        </section>
      ) : runtimeStatus.lastError ? (
        <div
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-4 py-3 text-xs text-[var(--status-warn-fg)] sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                {runtimeStatus.oomDetected
                  ? t("pages.playground.oomTitle")
                  : t("pages.playground.runtimeNoticeTitle")}
              </p>
              <p className="mt-0.5">
                {runtimeStatus.suggestedFallback ?? runtimeStatus.lastError}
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

      {/* Compact Runtime Control Bar Above Chat */}
      <section
        aria-label={t("pages.playground.selectModel")}
        className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 md:flex-row md:items-center md:justify-between"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <ThemedSelect
            ariaLabel={t("pages.playground.selectModel")}
            value={effectiveModelId}
            onChange={setSelectedModelId}
            disabled={isRunning || isStarting}
            className="min-w-[200px] flex-1"
            options={models.map((m) => ({
              value: m.id,
              label: m.repoId,
              meta: m.quantization ?? "GGUF",
            }))}
          />

          <SegmentedControl
            ariaLabel={t("pages.playground.profileLabel")}
            value={profile}
            onChange={setProfile}
            disabled={isRunning || isStarting}
            size="md"
            className="w-[264px] shrink-0"
            options={PROFILES.map((p) => ({
              value: p,
              label: t(`pages.discover.profiles.${p}`),
            }))}
          />
        </div>

        <div className="flex shrink-0 items-center">
          {isRunning ? (
            <button
              type="button"
              aria-label={t("pages.playground.stopModel")}
              title={t("pages.playground.stopModel")}
              onClick={() => void onStopModel()}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] text-[var(--status-error-fg)] transition-opacity hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={
                isStarting
                  ? t("pages.playground.startingModel")
                  : t("pages.playground.startModel")
              }
              title={
                isStarting
                  ? t("pages.playground.startingModel")
                  : t("pages.playground.startModel")
              }
              disabled={isStarting || !effectiveModelId}
              onClick={() =>
                void onStartModel(effectiveModelId, profile, false)
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {isStarting ? (
                <RefreshCw
                  className="h-3 w-3 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Main Chat Surface */}
        <section
          aria-label={t("pages.playground.transcriptLabel")}
          className={`flex min-h-[480px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
            inspectorOpen ? "lg:col-span-8" : "lg:col-span-12"
          }`}
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          {/* Compact Chat Top Bar */}
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex h-6 min-w-[112px] items-center justify-center whitespace-nowrap rounded-full border px-2.5 font-mono text-[11px] leading-none font-medium ${runtimeBadgeClass(runtimeStatus.state)}`}
              >
                {t(`pages.playground.states.${runtimeStatus.state}`)}
              </span>
              {runtimeStatus.config ? (
                <span className="hidden font-mono text-[11px] uppercase text-[var(--text-muted)] sm:inline">
                  127.0.0.1:{runtimeStatus.port} • {runtimeStatus.backend} •{" "}
                  {runtimeStatus.config.contextSize} ctx
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {messages.length > 0 ? (
                <button
                  type="button"
                  onClick={onClearChat}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.clearChat")}</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={inspectorOpen}
                onClick={() => setInspectorOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("pages.playground.toggleInspector")}</span>
              </button>
            </div>
          </div>

          {/* Messages List */}
          <div
            ref={messagesListRef}
            className="max-h-[440px] flex-1 space-y-4 overflow-y-auto px-5 py-5"
          >
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                  <Bot className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="max-w-md text-sm text-[var(--text-secondary)]">
                  {isRunning
                    ? t("pages.playground.readyPromptHint")
                    : t("pages.playground.startFirstHint")}
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-3 ${
                      isUser ? "flex-row-reverse" : ""
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs ${
                        isUser
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-secondary)]"
                      }`}
                      aria-hidden="true"
                    >
                      {isUser ? (
                        <User className="h-3.5 w-3.5" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                    </div>

                    <div
                      className={`max-w-[85%] rounded-[var(--radius-md)] px-4 py-3 text-sm ${
                        isUser
                          ? "bg-[var(--accent-primary-soft)] text-[var(--text-primary)]"
                          : "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                      }`}
                    >
                      <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        {isUser
                          ? t("pages.playground.youLabel")
                          : t("pages.playground.assistantLabel")}
                      </p>
                      <SafeMessageBody
                        content={msg.content}
                        isStreaming={
                          isGenerating && !isUser && idx === messages.length - 1
                        }
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Modern Composer */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="border-t border-[var(--border-subtle)] p-4"
          >
            <div className="flex items-end gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 focus-within:border-[var(--accent-primary)]">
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
                className="flex-1 resize-none bg-transparent px-2 py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-50"
              />
              {isGenerating ? (
                <button
                  type="button"
                  onClick={() => void onCancelGeneration()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-3.5 py-2 text-xs font-semibold text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.cancelGeneration")}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!isRunning || !prompt.trim()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.send")}</span>
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right Collapsible Parameter Drawer */}
        {inspectorOpen ? (
          <aside
            aria-label={t("pages.playground.parametersTitle")}
            className="space-y-4 self-start rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-4"
            style={{ boxShadow: "var(--shadow-card)" }}
          >
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {t("pages.playground.parametersTitle")}
            </h2>

            <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4 text-xs">
              <label className="block">
                <div className="flex justify-between font-mono">
                  <span className="text-[var(--text-muted)]">Temperature</span>
                  <span className="text-[var(--text-primary)]">
                    {temperature.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[var(--accent-primary)]"
                />
                <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                  {t("pages.playground.temperatureHint")}
                </p>
              </label>

              <label className="block">
                <div className="flex justify-between font-mono">
                  <span className="text-[var(--text-muted)]">Max Tokens</span>
                  <span className="text-[var(--text-primary)]">
                    {maxTokens}
                  </span>
                </div>
                <input
                  type="range"
                  min={64}
                  max={2048}
                  step={64}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[var(--accent-primary)]"
                />
                <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                  {t("pages.playground.maxTokensHint")}
                </p>
              </label>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
