import { describe, expect, it } from "vitest";

import { buildKnowledgePrompt } from "@/features/playground/knowledge";
import { formatToolResult } from "@/features/playground/tools";
import { describeQuestion } from "@/features/widget/exchange";
import type { ChatMessage } from "@/lib/ipc/types";

const user = (content: string): ChatMessage => ({ role: "user", content });

describe("describeQuestion", () => {
  it("shows only the question and lists the sources separately", () => {
    const prompt = buildKnowledgePrompt(
      "When is it due?",
      [{ sourceId: "a", sourceName: "billing.txt", ordinal: 2, text: "Thirty days.", score: 1 }],
      "Use the sources.",
    );
    expect(describeQuestion(user(prompt), [])).toEqual({
      text: "When is it due?",
      sources: ["[1] billing.txt (#2)"],
    });
  });

  it("shows the question the user asked instead of a tool result", () => {
    const earlier: ChatMessage[] = [
      user("What is 2+2, then doubled?"),
      { role: "assistant", content: '<tool_call>{"name":"calculate"}</tool_call>' },
      user(formatToolResult("calculate", "4")),
      { role: "assistant", content: '<tool_call>{"name":"calculate"}</tool_call>' },
    ];
    expect(
      describeQuestion(user(formatToolResult("calculate", "8")), earlier).text,
    ).toBe("What is 2+2, then doubled?");
  });

  it("handles plain and missing questions", () => {
    expect(describeQuestion(user("Hi"), [])).toEqual({ text: "Hi", sources: [] });
    expect(describeQuestion(null, [])).toEqual({ text: "", sources: [] });
  });
});
