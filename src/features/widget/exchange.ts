import { splitKnowledgePrompt } from "@/features/playground/knowledge";
import { parseToolResult } from "@/features/playground/tools";
import type { ChatMessage } from "@/lib/ipc/types";

export interface DisplayedQuestion {
  /** What the user asked, without source passages or tool results. */
  text: string;
  /** Knowledge sources sent with the question, e.g. "[1] notes.md (#2)". */
  sources: string[];
}

/**
 * Text the widget shows for the last question. A tool result is sent to the model as a user
 * message, so for those the question the user really asked is looked up in the earlier turns.
 */
export function describeQuestion(
  question: ChatMessage | null,
  earlier: ChatMessage[],
): DisplayedQuestion {
  const asked =
    question && parseToolResult(question.content)
      ? [...earlier].reverse().find(
          (m) => m.role === "user" && !parseToolResult(m.content),
        )
      : question;
  if (!asked) return { text: "", sources: [] };
  const knowledge = splitKnowledgePrompt(asked.content);
  return {
    text: knowledge?.question ?? asked.content,
    sources: knowledge?.sources ?? [],
  };
}
