import { useCallback, useEffect, useRef, useState } from "react";
import {
  CHAT_SESSION_UPDATED_EVENT,
  chatTitleFromMessages,
  findActiveSession,
  newChatSessionId,
  readActiveChatSessionId,
  splitLastExchange,
  writeActiveChatSessionId,
} from "@/lib/chatSync";
import { emit, listen } from "@tauri-apps/api/event";
import {
  Check,
  Copy,
  Crop,
  Maximize2,
  Paperclip,
  Send,
  Square,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { SafeMessageBody } from "@/components/SafeMessageBody";
import { parseToolCall } from "@/features/playground/tools";
import { describeQuestion } from "@/features/widget/exchange";
import { ipcClient, isTauriRuntime, normalizeIpcError } from "@/lib/ipc/client";
import type {
  ChatMessage,
  InferenceDeltaEvent,
  InferenceDoneEvent,
  InstalledModelManifest,
  RuntimeStatusSnapshot,
  ThemeMode,
} from "@/lib/ipc/types";

interface AttachedFile {
  id: string;
  name: string;
  kind: "file" | "image";
  textContent?: string;
  dataUrl?: string;
}

interface WidgetScreenshotCapturedEvent {
  name: string;
  dataUrl: string;
}

const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return IMAGE_FILE_EXT_RE.test(file.name);
}

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "dark" || mode === "light") return mode;
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    return window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  }
  return "dark";
}

function shortModelLabel(
  runtimeStatus: RuntimeStatusSnapshot,
  models: InstalledModelManifest[],
  fallback: string,
): string {
  const active = models.find((m) => m.id === runtimeStatus.activeModelId);
  if (active) {
    const parts = active.repoId.split("/");
    return parts[parts.length - 1] ?? active.repoId;
  }
  if (runtimeStatus.activeModelId) {
    return runtimeStatus.activeModelId;
  }
  return fallback;
}

export function ChatWidgetApp() {
  const { t, i18n } = useTranslation();
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");
  const [models, setModels] = useState<InstalledModelManifest[]>([]);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusSnapshot>({
    state: "not_installed",
    activeModelId: null,
    port: null,
    backend: "cpu",
    binaryPath: null,
    config: null,
    lastError: null,
    oomDetected: false,
    suggestedFallback: null,
  });

  const [prompt, setPrompt] = useState("");
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [widgetTurns, setWidgetTurns] = useState<ChatMessage[]>([]);
  const [lastQuestion, setLastQuestion] = useState<ChatMessage | null>(null);
  /** What was typed and attached here; empty for a question loaded from the Playground. */
  const [typedPrompt, setTypedPrompt] = useState("");
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Counts reopenings: the backend resets the window height each time. */
  const [openCount, setOpenCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [capturingScreenshot, setCapturingScreenshot] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const lastSeqRef = useRef(0);
  const activeReqRef = useRef<string | null>(null);
  const answerRef = useRef("");
  const turnsRef = useRef<ChatMessage[]>([]);
  const lastQuestionRef = useRef<ChatMessage | null>(null);
  const activeModelIdRef = useRef<string | null>(null);
  const sessionRef = useRef<{
    id: string;
    title: string;
    systemPrompt: string | null;
    createdAt: string;
  }>({ id: "", title: "", systemPrompt: null, createdAt: "" });

  useEffect(() => {
    turnsRef.current = widgetTurns;
    lastQuestionRef.current = lastQuestion;
    activeModelIdRef.current = runtimeStatus.activeModelId;
  }, [widgetTurns, lastQuestion, runtimeStatus.activeModelId]);

  /** Loads the conversation the Playground is on, so the widget continues it. */
  const loadActiveSession = useCallback(async () => {
    if (activeReqRef.current) return;
    let sessionId = readActiveChatSessionId();
    if (!sessionId) {
      sessionId = newChatSessionId();
      writeActiveChatSessionId(sessionId);
    }
    const sessions = await ipcClient.chatSessionsList().catch(() => []);
    if (activeReqRef.current) return;
    const saved = findActiveSession(sessions, sessionId);
    sessionRef.current = {
      id: sessionId,
      title: saved?.title ?? "",
      systemPrompt: saved?.systemPrompt ?? null,
      createdAt: saved?.createdAt ?? "",
    };
    const { earlier, lastQuestion: question, lastAnswer } = splitLastExchange(
      saved?.messages ?? [],
    );
    answerRef.current = lastAnswer;
    setWidgetTurns(earlier);
    setLastQuestion(question);
    setTypedPrompt("");
    setAttachmentLabel("");
    setAnswerText(lastAnswer);
  }, []);

  /** Saves the shared conversation and tells the Playground to pick it up. */
  const saveSharedSession = useCallback(async () => {
    const messages: ChatMessage[] = [...turnsRef.current];
    if (lastQuestionRef.current && answerRef.current.trim()) {
      messages.push(lastQuestionRef.current, {
        role: "assistant",
        content: answerRef.current,
      });
    }
    if (messages.length === 0) return;
    if (!sessionRef.current.id) {
      sessionRef.current.id = readActiveChatSessionId() ?? newChatSessionId();
      writeActiveChatSessionId(sessionRef.current.id);
    }
    const { id, title, systemPrompt, createdAt } = sessionRef.current;
    try {
      const saved = await ipcClient.chatSessionSave({
        id,
        title: title || chatTitleFromMessages(messages, "Widget Chat"),
        modelId: activeModelIdRef.current,
        systemPrompt,
        messages,
        createdAt,
        updatedAt: "",
      });
      sessionRef.current.title = saved.title;
      sessionRef.current.createdAt = saved.createdAt;
      if (isTauriRuntime()) {
        await emit(CHAT_SESSION_UPDATED_EVENT, id).catch(() => {});
      }
    } catch {
      // ignore persistence failure; the turns stay in the widget
    }
  }, []);

  const syncWindowHeight = useCallback(
    (isDrawerOpen: boolean, hasAttachments: boolean) => {
      const targetHeight = isDrawerOpen
        ? 470
        : hasAttachments
          ? 164
          : 132;
      void ipcClient.widgetSetHeight(targetHeight).catch(() => {});
    },
    [],
  );

  useEffect(() => {
    syncWindowHeight(drawerOpen, attachments.length > 0);
  }, [drawerOpen, attachments.length, openCount, syncWindowHeight]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [loadedSettings, loadedModels, rtStatus] = await Promise.all([
          ipcClient.settingsGet(),
          ipcClient.modelsList(),
          ipcClient.runtimeStatus(),
        ]);
        if (!active) return;
        const theme = resolveTheme(loadedSettings.theme);
        setResolvedTheme(theme);
        document.documentElement.dataset.theme = theme;
        document.documentElement.lang = loadedSettings.language;
        void i18n.changeLanguage(loadedSettings.language);
        setModels(loadedModels);
        setRuntimeStatus(rtStatus);
      } catch {
        // ignore bootstrap error in preview
      }
    }
    void load();
    void loadActiveSession();
    setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      active = false;
    };
  }, [i18n, loadActiveSession, saveSharedSession]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    function reg<T>(eventName: string, handler: (event: { payload: T }) => void) {
      void listen<T>(eventName, handler).then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlisteners.push(unlisten);
        }
      });
    }

    reg<RuntimeStatusSnapshot>("runtime:state", (ev) => {
      setRuntimeStatus(ev.payload);
    });

    reg<boolean>("widget:opened", () => {
      setOpenCount((count) => count + 1);
      void ipcClient
        .settingsGet()
        .then((s) => {
          const theme = resolveTheme(s.theme);
          setResolvedTheme(theme);
          document.documentElement.dataset.theme = theme;
          document.documentElement.lang = s.language;
          void i18n.changeLanguage(s.language);
        })
        .catch(() => {});
      void ipcClient.runtimeStatus().then(setRuntimeStatus).catch(() => {});
      void ipcClient.modelsList().then(setModels).catch(() => {});
      void loadActiveSession();
      setTimeout(() => inputRef.current?.focus(), 60);
    });

    reg<InferenceDeltaEvent>("inference:delta", (ev) => {
      const { requestId, seq, delta } = ev.payload;
      // Ignore streams that belong to the Playground window or to an earlier request.
      const current = activeReqRef.current;
      if (!current || (current !== "pending" && current !== requestId)) return;
      if (seq <= lastSeqRef.current) return;
      lastSeqRef.current = seq;
      answerRef.current += delta;
      setAnswerText(answerRef.current);
    });

    reg<InferenceDoneEvent>("inference:done", (ev) => {
      const current = activeReqRef.current;
      if (
        !current ||
        (current !== "pending" && current !== ev.payload.requestId)
      ) {
        return;
      }
      activeReqRef.current = null;
      setActiveRequestId(null);
      if (ev.payload.error) {
        setErrorMsg(ev.payload.error);
      }
      void saveSharedSession();
    });

    reg<WidgetScreenshotCapturedEvent>("widget:screenshot-captured", (ev) => {
      const { name, dataUrl } = ev.payload;
      if (!dataUrl) return;
      setAttachments((prev) => [
        ...prev,
        {
          id: `snip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: name || `screenshot-${Date.now()}.png`,
          kind: "image",
          dataUrl,
        },
      ]);
      setCapturingScreenshot(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    });

    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, [i18n, loadActiveSession, saveSharedSession]);

  const handleCloseDrawer = useCallback(() => {
    if (activeReqRef.current) {
      if (activeReqRef.current !== "pending") {
        void ipcClient.inferenceCancel(activeReqRef.current).catch(() => {});
      }
      activeReqRef.current = null;
      setActiveRequestId(null);
    }
    setDrawerOpen(false);
    setErrorMsg(null);
    setTimeout(() => inputRef.current?.focus(), 40);
  }, []);

  const handleRestoreMain = useCallback(async () => {
    await saveSharedSession();
    setDrawerOpen(false);
    await ipcClient.widgetClose(true);
  }, [saveSharedSession]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (drawerOpen) {
          handleCloseDrawer();
        } else {
          void handleRestoreMain();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, handleCloseDrawer, handleRestoreMain]);

  async function handleMediaSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    for (const selected of files) {
      if (isImageFile(selected)) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            setAttachments((prev) => [
              ...prev,
              {
                id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: selected.name,
                kind: "image",
                dataUrl: reader.result as string,
              },
            ]);
          }
        };
        reader.readAsDataURL(selected);
      } else {
        const text = await selected.text().catch(() => "");
        setAttachments((prev) => [
          ...prev,
          {
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: selected.name,
            kind: "file",
            textContent: text.slice(0, 12000),
          },
        ]);
      }
    }
  }

  async function handleCaptureScreenshot() {
    if (capturingScreenshot) return;
    setCapturingScreenshot(true);
    setErrorMsg(null);
    try {
      await ipcClient.widgetScreenshotStart();
    } catch (err) {
      const norm = normalizeIpcError(err);
      setErrorMsg(norm.message);
      setDrawerOpen(true);
    } finally {
      setCapturingScreenshot(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeRequestId) {
      await ipcClient.inferenceCancel(activeRequestId).catch(() => {});
      activeReqRef.current = null;
      setActiveRequestId(null);
      return;
    }

    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;

    const textAttachments = attachments
      .filter((a) => a.kind === "file" && a.textContent)
      .map((a) => `[${a.name}]\n${a.textContent}`)
      .join("\n\n");
    const imageUrls = attachments
      .filter((a) => a.kind === "image" && a.dataUrl)
      .map((a) => a.dataUrl as string);

    const fullPrompt = textAttachments
      ? `${textAttachments}\n\n${trimmed}`
      : trimmed;

    // Commit previous completed turn into widget history before starting a new turn
    const updatedTurns: ChatMessage[] = [...widgetTurns];
    if (lastQuestion && answerText.trim()) {
      updatedTurns.push(lastQuestion, {
        role: "assistant",
        content: answerText,
      });
      setWidgetTurns(updatedTurns);
    }

    turnsRef.current = updatedTurns;
    // Saved exactly as sent, so attachments are still there when the chat is reopened.
    const userMsg: ChatMessage = {
      role: "user",
      content: fullPrompt,
      ...(imageUrls.length > 0 ? { images: imageUrls } : {}),
    };
    lastQuestionRef.current = userMsg;
    answerRef.current = "";
    setLastQuestion(userMsg);
    setAttachmentLabel(attachments.map((a) => a.name).join(", "));
    setTypedPrompt(trimmed);
    setAnswerText("");
    setErrorMsg(null);
    setDrawerOpen(true);
    setPrompt("");
    setAttachments([]);

    if (runtimeStatus.state !== "running") {
      setErrorMsg(t("widget.noModelHint"));
      return;
    }

    try {
      lastSeqRef.current = 0;
      activeReqRef.current = "pending";
      const systemPrompt = sessionRef.current.systemPrompt?.trim();
      const started = await ipcClient.inferenceGenerate(
        [
          ...(systemPrompt
            ? [{ role: "system" as const, content: systemPrompt }]
            : []),
          ...updatedTurns,
          userMsg,
        ],
        {
          maxTokens: 1024,
        },
      );
      activeReqRef.current = started.requestId;
      setActiveRequestId(started.requestId);
    } catch (err) {
      activeReqRef.current = null;
      const norm = normalizeIpcError(err);
      setErrorMsg(norm.message);
    }
  }

  const shownQuestion = describeQuestion(lastQuestion, widgetTurns);
  // While streaming, a tool call is still incomplete text.
  const toolCall = activeRequestId ? null : parseToolCall(answerText);
  const isRunning = runtimeStatus.state === "running";
  const modelDisplay = shortModelLabel(
    runtimeStatus,
    models,
    t("widget.noModelRunning"),
  );

  return (
    <div className="flex h-full w-full flex-col items-center bg-transparent px-3 pt-2 pb-3 select-none">
      {/* Centered Active Model Pill Above the Bar (Draggable) */}
      <div
        data-tauri-drag-region
        className="mb-2 flex w-full items-center justify-center"
      >
        <span
          data-tauri-drag-region
          className="nb-widget-bar inline-flex max-w-[340px] items-center gap-1.5 rounded-full border border-[var(--border-accent-soft)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--accent-primary)]"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              isRunning
                ? "bg-[var(--status-live-fg)] animate-pulse"
                : "bg-[var(--text-muted)]"
            }`}
            aria-hidden="true"
          />
          <span className="truncate">{modelDisplay}</span>
        </span>
      </div>

      {/* Narrow Oval Spotlight Chat Bar */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="nb-widget-bar flex h-[52px] w-full max-w-[650px] shrink-0 items-center gap-2 rounded-full border border-[var(--border-strong)] pr-2 pl-2.5 transition-colors focus-within:border-[var(--accent-primary)]"
      >
        {/* Tarkon Mini Mark */}
        <div
          data-tauri-drag-region
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] ${
            resolvedTheme === "dark" ? "bg-[#133930]" : "bg-[var(--bg-surface)]"
          }`}
        >
          <img
            src={
              resolvedTheme === "dark"
                ? "/brand/mark-dark.svg"
                : "/brand/mark-light.svg"
            }
            alt={t("brand.name")}
            className="h-4 w-4 object-contain"
          />
        </div>

        {/* Unified File/Image Attachment & Region Screenshot Buttons (Right after logo) */}
        <div className="flex shrink-0 items-center gap-1">
          <input
            ref={mediaInputRef}
            type="file"
            multiple
            accept="image/*,.txt,.md,.json,.csv,.ts,.tsx,.js,.py,.rs,.html,.css,.log"
            className="hidden"
            onChange={(e) => void handleMediaSelected(e)}
          />
          <button
            type="button"
            onClick={() => mediaInputRef.current?.click()}
            title={t("widget.attachMedia")}
            aria-label={t("widget.attachMedia")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={capturingScreenshot}
            onClick={() => void handleCaptureScreenshot()}
            title={t("widget.captureScreenshot")}
            aria-label={t("widget.captureScreenshot")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <Crop className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Prompt Input */}
        <input
          ref={inputRef}
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t("widget.placeholder")}
          aria-label={t("widget.placeholder")}
          className="min-w-0 flex-1 border-none bg-transparent px-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:outline-none focus-visible:outline-none select-text"
        />

        {/* Right Actions: Icon-Only Centered Send + Return to Main Window */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="submit"
            title={activeRequestId ? t("widget.stop") : t("widget.send")}
            aria-label={activeRequestId ? t("widget.stop") : t("widget.send")}
            className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors ${
              activeRequestId
                ? "bg-[var(--status-error-fg)] text-white"
                : "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
            }`}
          >
            {activeRequestId ? (
              <Square
                className="pointer-events-none h-3.5 w-3.5 fill-current"
                aria-hidden="true"
              />
            ) : (
              <Send
                className="pointer-events-none h-4 w-4 -translate-x-[1px] translate-y-[0.5px]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleRestoreMain()}
            title={t("widget.restoreMain")}
            aria-label={t("widget.restoreMain")}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </form>

      {/* Attachment Preview Chips */}
      {attachments.length > 0 ? (
        <div className="mt-2 flex max-w-[650px] flex-wrap items-center justify-center gap-1.5">
          {attachments.map((att) => (
            <span
              key={att.id}
              className="nb-widget-bar inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
            >
              {att.kind === "image" && att.dataUrl ? (
                <img
                  src={att.dataUrl}
                  alt={att.name}
                  className="h-4 w-4 rounded-sm object-cover"
                />
              ) : null}
              <span className="max-w-[160px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() =>
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                }
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {/* Ctrl+K Style Response Dropdown Drawer */}
      {drawerOpen ? (
        <div className="nb-modal-enter nb-widget-bar mt-2.5 flex w-full max-w-[650px] flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)]">
          {/* Prompt Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-xs font-medium text-[var(--text-muted)]">
                {t("widget.questionLabel")}:
              </span>
              <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {typedPrompt || attachmentLabel || shownQuestion.text}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {answerText ? (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(answerText);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1400);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copied ? t("actions.copied") : t("actions.copy")}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleCloseDrawer}
                title={t("actions.dismiss")}
                aria-label={t("actions.dismiss")}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Streaming Answer Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3 text-[13.5px] leading-relaxed text-[var(--text-primary)] select-text">
            {errorMsg ? (
              <p className="rounded-xl border border-[var(--status-warn-fg)]/40 bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn-fg)]">
                {errorMsg}
              </p>
            ) : toolCall ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {t("pages.playground.toolCallLabel", { name: toolCall.name })}
              </p>
            ) : answerText || activeRequestId ? (
              <SafeMessageBody
                content={answerText}
                isStreaming={Boolean(activeRequestId)}
              />
            ) : null}
            {!errorMsg && shownQuestion.sources.length > 0 ? (
              <p className="mt-3 border-t border-[var(--border-subtle)] pt-2 font-mono text-[10px] text-[var(--text-muted)]">
                {t("pages.playground.knowledgeUsed")}{" "}
                {shownQuestion.sources.join(" · ")}
              </p>
            ) : null}
          </div>

          {/* Ctrl+K Style Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/70 px-4 py-2 text-[11px] text-[var(--text-muted)]">
            <div className="flex items-center gap-3">
              <span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  Enter
                </kbd>{" "}
                {t("widget.enterHint")}
              </span>
              <span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  Esc
                </kbd>{" "}
                {t("widget.escHint")}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[var(--status-live-fg)]">
                ● {activeRequestId ? t("widget.generating") : t("widget.localReady")}
              </span>
              <button
                type="button"
                onClick={() => void handleRestoreMain()}
                className="font-semibold text-[var(--accent-primary)] hover:underline"
              >
                {t("widget.continueInMain")} →
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
