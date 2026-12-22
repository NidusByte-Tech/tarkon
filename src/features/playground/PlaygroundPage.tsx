import { useEffect, useRef, useState } from "react";
import {
  BookOpenText,
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  ImagePlus,
  Paperclip,
  PictureInPicture2,
  Play,
  RefreshCw,
  Save,
  Send,
  SlidersHorizontal,
  Square,
  Terminal,
  User,
  X,
  GitBranch,
  Pencil,
  Trash2,
  Wrench,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { ChatHistoryPanel } from "@/features/playground/ChatHistoryPanel";
import { KnowledgePanel } from "@/features/playground/KnowledgePanel";
import {
  buildKnowledgePrompt,
  splitKnowledgePrompt,
} from "@/features/playground/knowledge";
import {
  parseToolCall,
  parseToolResult,
  type ToolCall,
} from "@/features/playground/tools";

import {
  BUTTON_PRIMARY_XS,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  BUTTON_SECONDARY_SM,
  BUTTON_SECONDARY_XS,
} from "@/components/controlStyles";
import { EmptyState } from "@/components/EmptyState";
import { SafeMessageBody } from "@/components/SafeMessageBody";
import { SegmentedControl } from "@/components/SegmentedControl";
import { ThemedSelect } from "@/components/ThemedSelect";
import { formatBytes } from "@/lib/format/bytes";
import { findBackendForFormat } from "@/lib/runtime/backends";
import { ipcClient } from "@/lib/ipc/client";
import type {
  ChatMessage,
  ChatSession,
  InferenceOptions,
  InstalledModelManifest,
  ModelPreferences,
  RuntimeBackendInfo,
  RuntimeProfile,
  RuntimeState,
  RuntimeStatusSnapshot,
  TrainingDatasetStatus,
} from "@/lib/ipc/types";

interface AttachedDoc {
  id: string;
  name: string;
  sizeBytes: number;
  content: string;
}

const MAX_ATTACHMENT_CHARS = 24_000;

interface PlaygroundPageProps {
  models: InstalledModelManifest[];
  backends?: RuntimeBackendInfo[];
  runtimeStatus: RuntimeStatusSnapshot;
  messages: ChatMessage[];
  chatSessions?: ChatSession[];
  activeSessionId?: string;
  modelPrefs?: Record<string, ModelPreferences>;
  trainingDataset?: TrainingDatasetStatus;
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
    systemPrompt?: string,
    images?: string[],
  ) => Promise<void>;
  onCancelGeneration: () => Promise<void>;
  onClearChat: () => void;
  onSelectSession?: (session: ChatSession) => void;
  onDeleteSession?: (sessionId: string) => Promise<void>;
  onRenameSession?: (sessionId: string, title: string) => Promise<void>;
  onTogglePinSession?: (sessionId: string) => Promise<void>;
  /** Resolves to the exported file path, or null when the export failed. */
  onExportSession?: (sessionId: string) => Promise<string | null>;
  onRegenerate?: (options: InferenceOptions) => Promise<void>;
  onEditMessage?: (
    index: number,
    content: string,
    options: InferenceOptions,
  ) => Promise<void>;
  onBranchFrom?: (index: number) => Promise<void>;
  /** Whether the assistant may ask to use local tools. */
  toolsEnabled?: boolean;
  onToolsEnabledChange?: (enabled: boolean) => Promise<void>;
  /** A tool call waiting for the user's approval. */
  pendingToolCall?: ToolCall | null;
  onResolveToolCall?: (approved: boolean) => Promise<void>;
  onSaveModelPrefs?: (prefs: ModelPreferences) => Promise<void>;
  onSaveTrainingExample?: (params: {
    systemPrompt?: string | null;
    userContent: string;
    assistantContent: string;
    modelId?: string | null;
  }) => Promise<void>;
  chatWidgetEnabled?: boolean;
  onOpenWidget?: () => void;
  onGoToModels: () => void;
}

const MESSAGE_ACTION =
  "inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--accent-primary)]";

const PROFILES: readonly RuntimeProfile[] = ["eco", "balanced", "performance"];
const SYSTEM_PRESET_KEYS = ["general", "coding", "editor", "summarizer"] as const;

function runtimeBadgeClass(state: RuntimeState): string {
  switch (state) {
    case "running":
      return "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]";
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
  backends = [],
  runtimeStatus,
  messages,
  chatSessions = [],
  activeSessionId,
  modelPrefs = {},
  trainingDataset,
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
  onSelectSession,
  onDeleteSession,
  onRenameSession,
  onTogglePinSession,
  onExportSession,
  onRegenerate,
  onEditMessage,
  onBranchFrom,
  toolsEnabled = false,
  onToolsEnabledChange,
  pendingToolCall = null,
  onResolveToolCall,
  onSaveModelPrefs,
  onSaveTrainingExample,
  chatWidgetEnabled = false,
  onOpenWidget,
  onGoToModels,
}: PlaygroundPageProps) {
  const { t } = useTranslation();
  const initialModelId = runtimeStatus.activeModelId ?? models[0]?.id ?? "";
  const initialPrefs = initialModelId ? modelPrefs[initialModelId] : undefined;

  const [selectedModelId, setSelectedModelId] = useState<string>(initialModelId);
  const [profile, setProfile] = useState<RuntimeProfile>(
    initialPrefs?.profile ?? "balanced",
  );
  const [prompt, setPrompt] = useState("");
  const [temperature, setTemperature] = useState(
    initialPrefs?.temperature ?? 0.7,
  );
  const [maxTokens, setMaxTokens] = useState(initialPrefs?.maxTokens ?? 1024);
  const [systemPrompt, setSystemPrompt] = useState(
    initialPrefs?.systemPrompt ?? "",
  );
  const [enableThinking, setEnableThinking] = useState(
    initialPrefs?.enableThinking ?? false,
  );
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [useKnowledge, setUseKnowledge] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [attachments, setAttachments] = useState<AttachedDoc[]>([]);
  const [attachedImages, setAttachedImages] = useState<
    Array<{ id: string; name: string; dataUrl: string }>
  >([]);
  const [savedExampleIdx, setSavedExampleIdx] = useState<
    Record<number, boolean>
  >({});
  const [prefsSavedFlash, setPrefsSavedFlash] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const messagesListRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const handleAttachImages = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : null;
        if (!result) return;
        setAttachedImages((prev) => [
          ...prev,
          {
            id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            dataUrl: result,
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
  };

  const handleModelSelectionChange = (nextModelId: string) => {
    setSelectedModelId(nextModelId);
    const saved = modelPrefs[nextModelId];
    if (saved) {
      setProfile(saved.profile);
      setTemperature(saved.temperature);
      setMaxTokens(saved.maxTokens);
      setSystemPrompt(saved.systemPrompt);
      setEnableThinking(saved.enableThinking);
    }
  };

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: AttachedDoc[] = [];
    for (const file of Array.from(fileList)) {
      try {
        const text = await file.text();
        added.push({
          id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          sizeBytes: file.size,
          content: text.slice(0, MAX_ATTACHMENT_CHARS),
        });
      } catch {
        // skip unreadable files
      }
    }
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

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
            className={BUTTON_PRIMARY}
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
  const selectedModel =
    models.find((m) => m.id === effectiveModelId) ?? null;
  const selectedModelBackend = selectedModel
    ? findBackendForFormat(selectedModel.format, backends)
    : null;

  const isRunning = runtimeStatus.state === "running";

  function buildOptions(): InferenceOptions {
    return {
      temperature,
      topP: 0.9,
      maxTokens,
      ...(enableThinking ? { enableThinking: true } : {}),
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (
      (!trimmed && attachments.length === 0 && attachedImages.length === 0) ||
      !isRunning ||
      isGenerating
    ) {
      return;
    }

    let finalPrompt = trimmed;
    if (attachments.length > 0) {
      const docsBlock = attachments
        .map(
          (doc) =>
            `[Document: ${doc.name}]\n${doc.content}\n[/Document]`,
        )
        .join("\n\n");
      finalPrompt = trimmed
        ? `${docsBlock}\n\n${trimmed}`
        : docsBlock;
    }

    if (useKnowledge && trimmed) {
      // Passages come from the user's own indexed files; the search runs locally.
      const hits = await ipcClient.knowledgeSearch(trimmed, 4).catch(() => []);
      finalPrompt = buildKnowledgePrompt(
        finalPrompt,
        hits,
        t("pages.playground.knowledgePromptInstruction"),
      );
    }

    const imageDataUrls = attachedImages.map((img) => img.dataUrl);
    setPrompt("");
    setAttachments([]);
    setAttachedImages([]);

    const opts = buildOptions();

    if (imageDataUrls.length > 0) {
      await onSendMessage(
        finalPrompt,
        opts,
        systemPrompt.trim() || undefined,
        imageDataUrls,
      );
    } else if (systemPrompt.trim().length > 0) {
      await onSendMessage(finalPrompt, opts, systemPrompt.trim());
    } else {
      await onSendMessage(finalPrompt, opts);
    }
  }

  return (
    <div className="space-y-4">
      {exportNotice ? (
        <p
          role="status"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
        >
          <span className="min-w-0 break-all">
            {t("pages.playground.exportedNotice", { path: exportNotice })}
          </span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className={BUTTON_SECONDARY_XS}
          >
            {t("pages.playground.dismiss")}
          </button>
        </p>
      ) : null}
      {/* Warning when selected model requires a non-installed backend (e.g. MLX LM or ONNX Runtime GenAI) */}
      {selectedModel &&
      selectedModelBackend &&
      !selectedModelBackend.available &&
      selectedModelBackend.id !== "llama_cpp" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn-fg)]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {t("pages.playground.backendRequiredWarning", {
              engine: selectedModelBackend.name,
              hint: selectedModelBackend.installHint,
            })}
          </span>
        </div>
      ) : null}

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
                  className={BUTTON_PRIMARY}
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
                  className={BUTTON_SECONDARY}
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

      {runtimeStatus.preflightMemoryWarning && !runtimeStatus.lastError ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-xs text-[var(--status-warn-fg)]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <p>{runtimeStatus.preflightMemoryWarning}</p>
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
            onChange={handleModelSelectionChange}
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
        {/* Optional Left Collapsible Chat History Panel */}
        {historyOpen ? (
          <ChatHistoryPanel
            sessions={chatSessions}
            activeSessionId={activeSessionId}
            onNewChat={() => {
              onClearChat();
              setSavedExampleIdx({});
              setEditingIdx(null);
            }}
            onSelect={(session) => {
              onSelectSession?.(session);
              setSystemPrompt(session.systemPrompt ?? "");
              setSavedExampleIdx({});
              setEditingIdx(null);
            }}
            onDelete={onDeleteSession}
            onRename={onRenameSession}
            onTogglePin={onTogglePinSession}
            onExport={
              onExportSession
                ? async (sessionId) => {
                    const path = await onExportSession(sessionId);
                    setExportNotice(path);
                  }
                : undefined
            }
          />
        ) : null}

        {/* Main Chat Surface */}
        <section
          aria-label={t("pages.playground.transcriptLabel")}
          className={`flex min-h-[480px] flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
            historyOpen && inspectorOpen
              ? "lg:col-span-5"
              : historyOpen
                ? "lg:col-span-9"
                : inspectorOpen
                  ? "lg:col-span-8"
                  : "lg:col-span-12"
          }`}
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          {/* Compact Chat Top Bar */}
          <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-1.5">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex h-6 min-w-[112px] items-center justify-center whitespace-nowrap rounded-full border px-2.5 font-mono text-[11px] leading-none font-medium ${runtimeBadgeClass(runtimeStatus.state)}`}
              >
                {t(`pages.playground.states.${runtimeStatus.state}`)}
              </span>
              {runtimeStatus.config?.mmprojPath ? (
                <span className="hidden rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)] md:inline">
                  Vision (mmproj)
                </span>
              ) : null}
              {runtimeStatus.config?.loraPath ? (
                <span
                  title={runtimeStatus.config.loraPath}
                  className="hidden rounded-full border border-[var(--accent-secondary)] bg-[var(--accent-secondary-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-secondary)] md:inline"
                >
                  LoRA
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {chatWidgetEnabled && onOpenWidget ? (
                <button
                  type="button"
                  onClick={onOpenWidget}
                  className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.widgetMode")}</span>
                </button>
              ) : null}
              {onSelectSession ? (
                <button
                  type="button"
                  aria-pressed={historyOpen}
                  onClick={() => setHistoryOpen((prev) => !prev)}
                  className={`${BUTTON_SECONDARY_XS} whitespace-nowrap`}
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.historyTitle")}</span>
                  {chatSessions.length > 0 ? (
                    <span className="rounded-full bg-[var(--status-muted-bg)] px-1.5 font-mono text-[10px]">
                      {chatSessions.length}
                    </span>
                  ) : null}
                </button>
              ) : null}
              {messages.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onClearChat();
                    setSavedExampleIdx({});
                  }}
                  className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[var(--radius-sm)] px-2 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.clearChat")}</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={inspectorOpen}
                onClick={() => setInspectorOpen((prev) => !prev)}
                className={`${BUTTON_SECONDARY_XS} whitespace-nowrap`}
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
                {isRunning ? (
                  <div className="mt-4 flex max-w-lg flex-wrap justify-center gap-2">
                    {(["code", "summarize", "explain", "turkish"] as const).map(
                      (starterKey) => (
                        <button
                          key={starterKey}
                          type="button"
                          onClick={() =>
                            setPrompt(
                              t(`pages.playground.starters.${starterKey}.text`),
                            )
                          }
                          className={BUTTON_SECONDARY_SM}
                        >
                          {t(`pages.playground.starters.${starterKey}.label`)}
                        </button>
                      ),
                    )}
                  </div>
                ) : null}
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === "user";
                const toolResult = isUser ? parseToolResult(msg.content) : null;
                const knowledge = isUser
                  ? splitKnowledgePrompt(msg.content)
                  : null;
                const toolCall =
                  !isUser && !(isGenerating && idx === messages.length - 1)
                    ? parseToolCall(msg.content)
                    : null;
                if (toolResult || toolCall) {
                  return (
                    <div
                      key={idx}
                      className="ml-10 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                    >
                      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <Wrench className="h-3 w-3" aria-hidden="true" />
                        {toolResult
                          ? t("pages.playground.toolResultLabel", {
                              name: toolResult.name,
                            })
                          : t("pages.playground.toolCallLabel", {
                              name: toolCall?.name ?? "",
                            })}
                      </p>
                      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--text-secondary)]">
                        {toolResult
                          ? toolResult.result
                          : JSON.stringify(toolCall?.arguments ?? {}, null, 2)}
                      </pre>
                    </div>
                  );
                }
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
                          ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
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
                      {msg.images && msg.images.length > 0 ? (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {msg.images.map((src, imgIdx) => (
                            <img
                              key={imgIdx}
                              src={src}
                              alt={`attachment-${imgIdx + 1}`}
                              className="max-h-44 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] object-contain"
                            />
                          ))}
                        </div>
                      ) : null}
                      {editingIdx === idx ? (
                        <form
                          className="space-y-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const text = editDraft.trim();
                            if (!text || !onEditMessage) return;
                            setEditingIdx(null);
                            setSavedExampleIdx({});
                            void onEditMessage(
                              idx,
                              (knowledge?.block ?? "") + text,
                              buildOptions(),
                            );
                          }}
                        >
                          <textarea
                            autoFocus
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            rows={Math.min(8, editDraft.split("\n").length + 1)}
                            aria-label={t("pages.playground.editMessage")}
                            className="w-full min-w-[240px] resize-y rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingIdx(null)}
                              className={BUTTON_SECONDARY_XS}
                            >
                              {t("pages.playground.cancelEdit")}
                            </button>
                            <button
                              type="submit"
                              disabled={!editDraft.trim()}
                              className={BUTTON_PRIMARY_XS}
                            >
                              {t("pages.playground.resend")}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <SafeMessageBody
                          content={knowledge?.question ?? msg.content}
                          isStreaming={
                            isGenerating && !isUser && idx === messages.length - 1
                          }
                        />
                      )}
                      {knowledge && knowledge.sources.length > 0 ? (
                        <p className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-accent-soft)] pt-2 font-mono text-[10px] text-[var(--text-muted)]">
                          <BookOpenText className="h-3 w-3" aria-hidden="true" />
                          <span>{t("pages.playground.knowledgeUsed")}</span>
                          {knowledge.sources.map((source) => (
                            <span
                              key={source}
                              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5"
                            >
                              {source}
                            </span>
                          ))}
                        </p>
                      ) : null}
                      {!isGenerating &&
                      editingIdx !== idx &&
                      msg.content.trim().length > 0 ? (
                        <div className="mt-2 flex flex-wrap justify-end gap-x-3 gap-y-1">
                          {isUser && onEditMessage && runtimeStatus.state === "running" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditDraft(knowledge?.question ?? msg.content);
                                setEditingIdx(idx);
                              }}
                              className={MESSAGE_ACTION}
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>{t("pages.playground.editMessage")}</span>
                            </button>
                          ) : null}
                          {!isUser &&
                          onRegenerate &&
                          idx === messages.length - 1 &&
                          runtimeStatus.state === "running" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSavedExampleIdx({});
                                void onRegenerate(buildOptions());
                              }}
                              className={MESSAGE_ACTION}
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              <span>{t("pages.playground.regenerate")}</span>
                            </button>
                          ) : null}
                          {onBranchFrom ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSavedExampleIdx({});
                                void onBranchFrom(idx);
                              }}
                              className={MESSAGE_ACTION}
                            >
                              <GitBranch className="h-3 w-3" aria-hidden="true" />
                              <span>{t("pages.playground.branchFrom")}</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {!isUser &&
                      onSaveTrainingExample &&
                      msg.content.trim().length > 0 &&
                      !(isGenerating && idx === messages.length - 1) &&
                      idx > 0 &&
                      messages[idx - 1]?.role === "user" ? (
                        <div className="mt-2 flex justify-end border-t border-[var(--border-subtle)] pt-1.5">
                          <button
                            type="button"
                            disabled={savedExampleIdx[idx]}
                            onClick={() => {
                              const prevUser = messages[idx - 1]?.content ?? "";
                              const cleanAssistant = msg.content
                                .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "")
                                .trim();
                              void onSaveTrainingExample({
                                systemPrompt: systemPrompt.trim() || null,
                                userContent: prevUser,
                                assistantContent:
                                  cleanAssistant || msg.content.trim(),
                                modelId: effectiveModelId || null,
                              }).then(() => {
                                setSavedExampleIdx((prev) => ({
                                  ...prev,
                                  [idx]: true,
                                }));
                              });
                            }}
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--accent-primary)] disabled:text-[var(--accent-primary)]"
                          >
                            {savedExampleIdx[idx] ? (
                              <>
                                <BookmarkCheck
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>
                                  {t("pages.playground.trainingSaved")}
                                </span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>
                                  {t("pages.playground.saveTrainingExample")}
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
            {pendingToolCall && onResolveToolCall && !isGenerating ? (
              <div
                role="alertdialog"
                aria-labelledby="tool-approval-title"
                className="ml-10 rounded-[var(--radius-md)] border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-4 py-3"
              >
                <p
                  id="tool-approval-title"
                  className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("pages.playground.toolApprovalTitle", {
                    name: pendingToolCall.name,
                  })}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  {t(`pages.playground.toolDescriptions.${pendingToolCall.name}`, {
                    defaultValue: t("pages.playground.toolUnknown"),
                  })}
                </p>
                <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]">
                  {JSON.stringify(pendingToolCall.arguments, null, 2)}
                </pre>
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void onResolveToolCall(false)}
                    className={BUTTON_SECONDARY_XS}
                  >
                    {t("pages.playground.toolDeny")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onResolveToolCall(true)}
                    className={BUTTON_PRIMARY_XS}
                  >
                    {t("pages.playground.toolAllow")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Modern Composer with Local Document Attachments */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="border-t border-[var(--border-subtle)] p-4"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.json,.xml,.yaml,.yml,.log,.ts,.tsx,.js,.jsx,.py,.rs,.html,.css"
              onChange={(e) => void handleAttachFiles(e.target.files)}
              className="hidden"
            />
            <input
              ref={imageInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => handleAttachImages(e.target.files)}
              className="hidden"
            />

            {attachments.length > 0 || attachedImages.length > 0 ? (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {attachedImages.map((img) => (
                  <div
                    key={img.id}
                    className="relative inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] p-1 pr-2 text-[11px] text-[var(--accent-primary)]"
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="h-7 w-7 rounded object-cover"
                    />
                    <span className="max-w-[120px] truncate font-mono">
                      {img.name}
                    </span>
                    <button
                      type="button"
                      aria-label={t("actions.dismiss")}
                      onClick={() =>
                        setAttachedImages((prev) =>
                          prev.filter((i) => i.id !== img.id),
                        )
                      }
                      className="rounded-full p-0.5 hover:bg-[var(--bg-canvas)]"
                    >
                      <X className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
                {attachments.map((doc) => (
                  <span
                    key={doc.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--accent-primary)]"
                  >
                    <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="max-w-[160px] truncate">{doc.name}</span>
                    <span className="text-[10px] opacity-80">
                      ({formatBytes(doc.sizeBytes, "")})
                    </span>
                    <button
                      type="button"
                      aria-label={t("actions.dismiss")}
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.id !== doc.id),
                        )
                      }
                      className="rounded-full p-0.5 hover:bg-[var(--bg-canvas)]"
                    >
                      <X className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="flex items-end gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 focus-within:border-[var(--accent-primary)]">
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={!isRunning || isGenerating}
                  title={t("pages.playground.attachDocument")}
                  aria-label={t("pages.playground.attachDocument")}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <Paperclip className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={!isRunning || isGenerating}
                  title={t("pages.playground.attachImage")}
                  aria-label={t("pages.playground.attachImage")}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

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
                  className={`${BUTTON_DANGER} shrink-0`}
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.playground.cancelGeneration")}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={
                    !isRunning ||
                    (!prompt.trim() &&
                      attachments.length === 0 &&
                      attachedImages.length === 0)
                  }
                  className={`${BUTTON_PRIMARY} shrink-0`}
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
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                {t("pages.playground.parametersTitle")}
              </h2>
              {onSaveModelPrefs && effectiveModelId ? (
                <button
                  type="button"
                  onClick={() => {
                    void onSaveModelPrefs({
                      modelId: effectiveModelId,
                      profile,
                      temperature,
                      maxTokens,
                      systemPrompt,
                      enableThinking,
                    }).then(() => {
                      setPrefsSavedFlash(true);
                      window.setTimeout(() => setPrefsSavedFlash(false), 1800);
                    });
                  }}
                  className={BUTTON_SECONDARY_XS}
                >
                  {prefsSavedFlash ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>{t("pages.playground.prefsSaved")}</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-3 w-3" aria-hidden="true" />
                      <span>{t("pages.playground.saveModelPrefs")}</span>
                    </>
                  )}
                </button>
              ) : null}
            </div>

            <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4 text-xs">
              {/* System Prompt Presets */}
              <div className="space-y-1.5">
                <p className="font-mono text-[11px] text-[var(--text-muted)]">
                  {t("pages.playground.systemPromptLabel")}
                </p>
                <div className="flex flex-wrap gap-1">
                  {SYSTEM_PRESET_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setSystemPrompt(
                          t(`pages.playground.systemPresets.${key}.prompt`),
                        )
                      }
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                    >
                      {t(`pages.playground.systemPresets.${key}.label`)}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder={t("pages.playground.systemPromptPlaceholder")}
                  className="w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>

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

              {/* Local Tools Toggle */}
              {onToolsEnabledChange ? (
                <label className="flex cursor-pointer items-start justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {t("pages.playground.toolsLabel")}
                    <span className="mt-0.5 block text-[10px] leading-snug text-[var(--text-muted)]">
                      {t("pages.playground.toolsHint")}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={toolsEnabled}
                    onChange={(e) => void onToolsEnabledChange(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent-primary)]"
                  />
                </label>
              ) : null}

              {/* Thinking Mode Toggle */}
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {t("pages.playground.enableThinkingLabel")}
                </span>
                <input
                  type="checkbox"
                  checked={enableThinking}
                  onChange={(e) => setEnableThinking(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                />
              </label>

              {/* Training Dataset Counter & llama.cpp Version */}
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-[11px]">
                {trainingDataset ? (
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span>{t("pages.playground.trainingDatasetCount")}</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {trainingDataset.count} JSONL
                    </span>
                  </div>
                ) : null}

                {runtimeStatus.binaryVersion ? (
                  <div className="flex items-center justify-between gap-2 text-[var(--text-muted)]">
                    <span className="truncate font-mono text-[10px]">
                      {runtimeStatus.binaryVersion}
                    </span>
                    {onInstallRuntime ? (
                      <button
                        type="button"
                        disabled={isInstallingRuntime || offlineMode}
                        onClick={() => void onInstallRuntime()}
                        className="shrink-0 font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                      >
                        {t("pages.playground.updateRuntime")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        ) : null}
      </div>
      <KnowledgePanel enabled={useKnowledge} onEnabledChange={setUseKnowledge} />
    </div>
  );
}
