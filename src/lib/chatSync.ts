// Keeps the Playground (main window) and the floating widget on one conversation.
// Both windows share the same origin, so the id of the conversation in use is kept in
// localStorage; the messages themselves always go through the chat-session IPC commands.

import type { ChatMessage, ChatSession } from "@/lib/ipc/types";

const ACTIVE_CHAT_SESSION_KEY = "tarkon.activeChatSessionId";

/** Emitted by whichever window saved a chat session; the payload is the session id. */
export const CHAT_SESSION_UPDATED_EVENT = "chat:session-updated";

export function newChatSessionId(): string {
  return `chat-${Date.now()}`;
}

export function readActiveChatSessionId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_CHAT_SESSION_KEY) || null;
  } catch {
    return null;
  }
}

export function writeActiveChatSessionId(sessionId: string): void {
  try {
    window.localStorage.setItem(ACTIVE_CHAT_SESSION_KEY, sessionId);
  } catch {
    // storage unavailable: each window then keeps its own conversation
  }
}

/** Removes the knowledge-source block a Playground question may start with. */
function withoutSourcesBlock(content: string): string {
  return content.replace(/^\[sources\]\n[\s\S]*?\n\[\/sources\]\n/, "");
}

/** Title shown in the history list: the first user message, shortened. */
export function chatTitleFromMessages(
  messages: ChatMessage[],
  fallback: string,
): string {
  const firstUser = messages.find((m) => m.role === "user")?.content ?? "";
  return (
    withoutSourcesBlock(firstUser).replace(/\s+/g, " ").trim().slice(0, 48) ||
    fallback
  );
}

/**
 * Splits a saved conversation into the turns before the last exchange and that last
 * question/answer pair, which is what the widget shows in its answer drawer.
 */
export function splitLastExchange(messages: ChatMessage[]): {
  earlier: ChatMessage[];
  /** The whole message, so its images survive when the widget saves the chat again. */
  lastQuestion: ChatMessage | null;
  lastAnswer: string;
} {
  const last = messages[messages.length - 1];
  const previous = messages[messages.length - 2];
  if (last?.role === "assistant" && previous?.role === "user") {
    return {
      earlier: messages.slice(0, -2),
      lastQuestion: previous,
      lastAnswer: last.content,
    };
  }
  return { earlier: messages, lastQuestion: null, lastAnswer: "" };
}

/** Finds the conversation both windows are currently using, if it has been saved. */
export function findActiveSession(
  sessions: ChatSession[],
  sessionId: string | null,
): ChatSession | null {
  if (!sessionId) return null;
  return sessions.find((s) => s.id === sessionId) ?? null;
}
