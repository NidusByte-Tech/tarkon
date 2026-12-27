import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";

import {
  CHAT_SESSION_UPDATED_EVENT,
  chatTitleFromMessages,
  findActiveSession,
  newChatSessionId,
  writeActiveChatSessionId,
} from "@/lib/chatSync";
import {
  MAX_TOOL_ROUNDS,
  TOOL_DECLINED_RESULT,
  buildToolsSystemPrompt,
  formatToolResult,
  parseToolCall,
  type ToolCall,
} from "@/features/playground/tools";
import {
  ipcClient,
  isTauriRuntime,
  normalizeIpcError,
} from "@/lib/ipc/client";
import type {
  AppError,
  ChatExportLabels,
  ChatMessage,
  ChatSession,
  InferenceDeltaEvent,
  InferenceDoneEvent,
  InferenceOptions,
  ToolSpec,
} from "@/lib/ipc/types";

interface UseChatOptions {
  /** Model the runtime currently serves; stored with the session. */
  activeModelId: string | null;
  onError: (error: AppError | null) => void;
}

/**
 * Strips `<think>…</think>` reasoning blocks from earlier assistant turns and drops empty
 * messages, so multi-turn chats do not pollute or overflow the model's context window.
 */
export function cleanHistoryForModel(history: ChatMessage[]): ChatMessage[] {
  return history
    .map((msg) =>
      msg.role === "assistant"
        ? {
            ...msg,
            content: msg.content
              .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "")
              .trim(),
          }
        : msg,
    )
    .filter(
      (msg) => msg.content.length > 0 || (msg.images && msg.images.length > 0),
    );
}

/**
 * Playground chat state: the active conversation, the saved session list, streaming
 * inference events, and the hand-off with the floating widget (see `chatSync.ts`).
 */
export function useChat({ activeModelId, onError }: UseChatOptions) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() =>
    newChatSessionId(),
  );
  const [activeSystemPrompt, setActiveSystemPrompt] = useState<string>("");
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const lastInferenceSeqRef = useRef<number>(0);
  const latestChatRef = useRef<{
    sessionId: string;
    messages: ChatMessage[];
    systemPrompt: string;
    modelId: string | null;
  }>({ sessionId: "", messages: [], systemPrompt: "", modelId: null });

  useEffect(() => {
    latestChatRef.current = {
      sessionId: activeSessionId,
      messages: chatMessages,
      systemPrompt: activeSystemPrompt,
      modelId: activeModelId,
    };
  }, [activeSessionId, chatMessages, activeSystemPrompt, activeModelId]);

  useEffect(() => {
    writeActiveChatSessionId(activeSessionId);
  }, [activeSessionId]);

  // Local tools: the model asks, the user approves each call, the result goes back.
  const [toolsEnabled, setToolsEnabled] = useState(false);
  const [pendingToolCall, setPendingToolCall] = useState<ToolCall | null>(null);
  const toolsEnabledRef = useRef(false);
  const toolSpecsRef = useRef<ToolSpec[]>([]);
  const toolRoundsRef = useRef(0);
  const lastGenerationRef = useRef<{
    options: InferenceOptions;
    systemPrompt: string;
  } | null>(null);

  const handleToolsEnabledChange = useCallback(async (enabled: boolean) => {
    if (enabled && toolSpecsRef.current.length === 0) {
      toolSpecsRef.current = await ipcClient.toolsList().catch(() => []);
    }
    const usable = enabled && toolSpecsRef.current.length > 0;
    toolsEnabledRef.current = usable;
    setToolsEnabled(usable);
    if (!usable) setPendingToolCall(null);
  }, []);

  const sessionsRef = useRef<ChatSession[]>([]);
  useEffect(() => {
    sessionsRef.current = chatSessions;
  }, [chatSessions]);

  const persistCurrentChat = useCallback(async () => {
    const { sessionId, messages, systemPrompt, modelId } =
      latestChatRef.current;
    if (!sessionId || messages.length === 0) return;
    // A session keeps the title it already has, so a rename survives later saves.
    const existing = findActiveSession(sessionsRef.current, sessionId);
    try {
      const saved = await ipcClient.chatSessionSave({
        id: sessionId,
        title: existing?.title || chatTitleFromMessages(messages, "New Chat"),
        modelId,
        systemPrompt: systemPrompt.trim() || null,
        messages,
        createdAt: existing?.createdAt ?? "",
        updatedAt: "",
        pinned: existing?.pinned ?? false,
      });
      setChatSessions((prev) => [
        saved,
        ...prev.filter((s) => s.id !== saved.id),
      ]);
    } catch {
      // ignore persistence errors during streaming teardown
    }
  }, []);

  /** Reloads the active conversation from disk after the widget changed it. */
  const syncSharedChat = useCallback(() => {
    void ipcClient
      .chatSessionsList()
      .then((sessions) => {
        setChatSessions(sessions);
        if (activeRequestIdRef.current) return;
        const shared = findActiveSession(
          sessions,
          latestChatRef.current.sessionId,
        );
        if (shared) {
          setChatMessages(shared.messages);
          setActiveSystemPrompt(shared.systemPrompt ?? "");
          // The widget may have moved the chat past a tool call that was awaiting approval.
          const last = shared.messages.at(-1);
          if (last?.role !== "assistant" || !parseToolCall(last.content)) {
            setPendingToolCall(null);
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    function register<T>(
      eventName: string,
      handler: (event: { payload: T }) => void,
    ) {
      void listen<T>(eventName, handler).then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlisteners.push(unlisten);
        }
      });
    }

    /** True when the event belongs to a request started here, not by the widget. */
    const isOwnRequest = (requestId: string) => {
      const current = activeRequestIdRef.current;
      return Boolean(current) && (current === "pending" || current === requestId);
    };

    register<InferenceDeltaEvent>("inference:delta", (event) => {
      const { requestId, seq, delta } = event.payload;
      if (!isOwnRequest(requestId)) return;
      if (seq <= lastInferenceSeqRef.current) return;
      lastInferenceSeqRef.current = seq;
      setChatMessages((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant") {
          return [
            ...prev.slice(0, -1),
            { ...last, content: last.content + delta },
          ];
        }
        return [...prev, { role: "assistant", content: delta }];
      });
    });

    register<InferenceDoneEvent>("inference:done", (event) => {
      if (!isOwnRequest(event.payload.requestId)) return;
      activeRequestIdRef.current = null;
      setActiveRequestId(null);
      if (event.payload.error) {
        onError({
          code: "INTERNAL_ERROR",
          message: event.payload.error,
          retryable: false,
        });
      } else {
        const cancelled = event.payload.cancelled;
        window.setTimeout(() => {
          void persistCurrentChat();
          if (
            cancelled ||
            !toolsEnabledRef.current ||
            toolRoundsRef.current >= MAX_TOOL_ROUNDS
          ) {
            return;
          }
          const last = latestChatRef.current.messages.at(-1);
          if (last?.role === "assistant") {
            setPendingToolCall(parseToolCall(last.content));
          }
        }, 50);
      }
    });

    register<string>(CHAT_SESSION_UPDATED_EVENT, syncSharedChat);
    register<boolean>("widget:restored", syncSharedChat);

    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, [onError, persistCurrentChat, syncSharedChat]);

  /** Sends `history` (already ending with the new user turn) and streams the reply. */
  const generateFrom = useCallback(
    async (
      history: ChatMessage[],
      options: InferenceOptions,
      systemPrompt: string,
    ) => {
      const cleanedTurns = cleanHistoryForModel(history);
      lastGenerationRef.current = { options, systemPrompt };
      setPendingToolCall(null);
      const system = [
        systemPrompt.trim(),
        toolsEnabledRef.current && toolSpecsRef.current.length > 0
          ? buildToolsSystemPrompt(toolSpecsRef.current)
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const payloadHistory: ChatMessage[] = system
        ? [{ role: "system", content: system }, ...cleanedTurns]
        : cleanedTurns;

      setChatMessages([...history, { role: "assistant", content: "" }]);
      lastInferenceSeqRef.current = 0;
      activeRequestIdRef.current = "pending";
      setActiveRequestId("pending");
      try {
        const { requestId } = await ipcClient.inferenceGenerate(
          payloadHistory,
          options,
        );
        activeRequestIdRef.current = requestId;
        setActiveRequestId(requestId);
      } catch (err) {
        onError(normalizeIpcError(err));
        activeRequestIdRef.current = null;
        setActiveRequestId(null);
      }
    },
    [onError],
  );

  const handleSendMessage = useCallback(
    async (
      content: string,
      options: InferenceOptions,
      systemPrompt?: string,
      images?: string[],
    ) => {
      onError(null);
      toolRoundsRef.current = 0;
      if (systemPrompt !== undefined) {
        setActiveSystemPrompt(systemPrompt);
      }
      const userMessage: ChatMessage =
        images && images.length > 0
          ? { role: "user", content, images }
          : { role: "user", content };
      await generateFrom(
        [...chatMessages, userMessage],
        options,
        systemPrompt ?? activeSystemPrompt,
      );
    },
    [chatMessages, activeSystemPrompt, generateFrom, onError],
  );

  /**
   * Answers the pending tool call: runs it when the user approved, then sends the result
   * (or the refusal) back to the model so it can continue.
   */
  const handleResolveToolCall = useCallback(
    async (approved: boolean) => {
      const call = pendingToolCall;
      const last = lastGenerationRef.current;
      if (!call || !last) return;
      setPendingToolCall(null);
      let result = TOOL_DECLINED_RESULT;
      if (approved) {
        try {
          result = await ipcClient.toolExecute(call.name, call.arguments);
        } catch (err) {
          result = `Error: ${normalizeIpcError(err).message}`;
        }
      }
      toolRoundsRef.current += 1;
      await generateFrom(
        [
          ...latestChatRef.current.messages,
          { role: "user", content: formatToolResult(call.name, result) },
        ],
        last.options,
        last.systemPrompt,
      );
    },
    [generateFrom, pendingToolCall],
  );

  const handleNewChatSession = useCallback(() => {
    setActiveSessionId(newChatSessionId());
    setChatMessages([]);
    setPendingToolCall(null);
  }, []);

  const handleSelectChatSession = useCallback((session: ChatSession) => {
    setPendingToolCall(null);
    setActiveSessionId(session.id);
    setChatMessages(session.messages);
    setActiveSystemPrompt(session.systemPrompt ?? "");
  }, []);

  const handleDeleteChatSession = useCallback(
    async (sessionId: string) => {
      try {
        await ipcClient.chatSessionDelete(sessionId);
        setChatSessions((prev) => prev.filter((s) => s.id !== sessionId));
        if (activeSessionId === sessionId) {
          setActiveSessionId(newChatSessionId());
          setChatMessages([]);
        }
      } catch (err) {
        onError(normalizeIpcError(err));
      }
    },
    [activeSessionId, onError],
  );

  const handleCancelGeneration = useCallback(async () => {
    if (!activeRequestId) return;
    try {
      await ipcClient.inferenceCancel(activeRequestId);
    } finally {
      setActiveRequestId(null);
    }
  }, [activeRequestId]);

  /** Saves a changed copy of a stored session and updates the list. */
  const updateStoredSession = useCallback(
    async (sessionId: string, change: Partial<ChatSession>) => {
      const existing = findActiveSession(sessionsRef.current, sessionId);
      if (!existing) return;
      try {
        const saved = await ipcClient.chatSessionSave({
          ...existing,
          ...change,
        });
        setChatSessions((prev) =>
          prev.map((s) => (s.id === saved.id ? saved : s)),
        );
      } catch (err) {
        onError(normalizeIpcError(err));
      }
    },
    [onError],
  );

  const handleRenameSession = useCallback(
    (sessionId: string, title: string) =>
      updateStoredSession(sessionId, { title: title.trim().slice(0, 80) }),
    [updateStoredSession],
  );

  const handleTogglePinSession = useCallback(
    (sessionId: string) =>
      updateStoredSession(sessionId, {
        pinned: !findActiveSession(sessionsRef.current, sessionId)?.pinned,
      }),
    [updateStoredSession],
  );

  /** Exports a saved session as Markdown; resolves to the written file path. */
  const handleExportSession = useCallback(
    async (
      sessionId: string,
      labels: ChatExportLabels,
    ): Promise<string | null> => {
      try {
        if (sessionId === latestChatRef.current.sessionId) {
          await persistCurrentChat();
        }
        const exported = await ipcClient.chatSessionExportMarkdown(
          sessionId,
          labels,
        );
        return exported.path;
      } catch (err) {
        onError(normalizeIpcError(err));
        return null;
      }
    },
    [onError, persistCurrentChat],
  );

  /** Discards the last answer and asks the model again for the same question. */
  const handleRegenerate = useCallback(
    async (options: InferenceOptions) => {
      if (activeRequestIdRef.current) return;
      const { messages, systemPrompt } = latestChatRef.current;
      const last = messages[messages.length - 1];
      const history = last?.role === "assistant" ? messages.slice(0, -1) : messages;
      if (history[history.length - 1]?.role !== "user") return;
      onError(null);
      await generateFrom(history, options, systemPrompt);
    },
    [generateFrom, onError],
  );

  /** Replaces the user message at `index`, drops everything after it and re-asks. */
  const handleEditMessage = useCallback(
    async (index: number, content: string, options: InferenceOptions) => {
      if (activeRequestIdRef.current) return;
      const { messages, systemPrompt } = latestChatRef.current;
      const target = messages[index];
      const text = content.trim();
      if (!target || target.role !== "user" || !text) return;
      onError(null);
      await generateFrom(
        [...messages.slice(0, index), { ...target, content: text }],
        options,
        systemPrompt,
      );
    },
    [generateFrom, onError],
  );

  /** Starts a new session holding the conversation up to and including `index`. */
  const handleBranchFrom = useCallback(
    async (index: number, title: string) => {
      if (activeRequestIdRef.current) return;
      const { messages, systemPrompt, modelId } = latestChatRef.current;
      const branch = messages.slice(0, index + 1);
      if (branch.length === 0) return;
      await persistCurrentChat();
      try {
        const saved = await ipcClient.chatSessionSave({
          id: newChatSessionId(),
          title: title.trim().slice(0, 80),
          modelId,
          systemPrompt: systemPrompt.trim() || null,
          messages: branch,
          createdAt: "",
          updatedAt: "",
          pinned: false,
        });
        setChatSessions((prev) => [saved, ...prev]);
        setActiveSessionId(saved.id);
        setChatMessages(saved.messages);
      } catch (err) {
        onError(normalizeIpcError(err));
      }
    },
    [onError, persistCurrentChat],
  );

  /** Forgets the in-flight request, e.g. after the model was stopped underneath it. */
  const resetActiveRequest = useCallback(() => {
    activeRequestIdRef.current = null;
    setActiveRequestId(null);
  }, []);

  return {
    chatMessages,
    setChatMessages,
    chatSessions,
    setChatSessions,
    activeSessionId,
    setActiveSessionId,
    activeSystemPrompt,
    setActiveSystemPrompt,
    activeRequestId,
    resetActiveRequest,
    persistCurrentChat,
    generateFrom,
    handleSendMessage,
    handleNewChatSession,
    handleSelectChatSession,
    handleDeleteChatSession,
    handleCancelGeneration,
    handleRenameSession,
    handleTogglePinSession,
    handleExportSession,
    handleRegenerate,
    handleEditMessage,
    handleBranchFrom,
    toolsEnabled,
    handleToolsEnabledChange,
    pendingToolCall,
    handleResolveToolCall,
  };
}
