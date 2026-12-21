import { beforeEach, describe, expect, it } from "vitest";

import {
  chatTitleFromMessages,
  findActiveSession,
  readActiveChatSessionId,
  splitLastExchange,
  writeActiveChatSessionId,
} from "@/lib/chatSync";
import type { ChatMessage, ChatSession } from "@/lib/ipc/types";

const Q1: ChatMessage = { role: "user", content: "  First\n question  " };
const A1: ChatMessage = { role: "assistant", content: "First answer" };
const Q2: ChatMessage = { role: "user", content: "Second question" };
const A2: ChatMessage = { role: "assistant", content: "Second answer" };

describe("chatSync", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("remembers which conversation both windows are on", () => {
    expect(readActiveChatSessionId()).toBeNull();
    writeActiveChatSessionId("chat-42");
    expect(readActiveChatSessionId()).toBe("chat-42");
  });

  it("splits off the last question/answer pair for the widget drawer", () => {
    expect(splitLastExchange([Q1, A1, Q2, A2])).toEqual({
      earlier: [Q1, A1],
      lastQuestion: "Second question",
      lastAnswer: "Second answer",
    });
    // An unanswered question stays in the history instead of being shown as answered.
    expect(splitLastExchange([Q1, A1, Q2])).toEqual({
      earlier: [Q1, A1, Q2],
      lastQuestion: null,
      lastAnswer: "",
    });
    expect(splitLastExchange([]).earlier).toEqual([]);
  });

  it("titles a conversation from its first user message", () => {
    expect(chatTitleFromMessages([Q1, A1], "Fallback")).toBe("First question");
    expect(chatTitleFromMessages([A1], "Fallback")).toBe("Fallback");
  });

  it("finds the active session only when it has been saved", () => {
    const session: ChatSession = {
      id: "chat-42",
      title: "T",
      modelId: null,
      systemPrompt: null,
      messages: [Q1, A1],
      createdAt: "",
      updatedAt: "",
    };
    expect(findActiveSession([session], "chat-42")).toBe(session);
    expect(findActiveSession([session], "chat-7")).toBeNull();
    expect(findActiveSession([session], null)).toBeNull();
  });
});
