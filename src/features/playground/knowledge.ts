import type { KnowledgeHit } from "@/lib/ipc/types";

const SOURCES_OPEN = "[sources]";
const SOURCES_CLOSE = "[/sources]";
const SOURCES_PATTERN = /^\[sources\]\n([\s\S]*?)\n\[\/sources\]\n([\s\S]*)$/;

/**
 * Puts the passages found in the user's local knowledge sources in front of a question,
 * numbered so the model can cite them as [1], [2]… The passages sit in a marked block so the
 * chat can show only the question. Returns the question unchanged when nothing matched.
 */
export function buildKnowledgePrompt(
  question: string,
  hits: KnowledgeHit[],
  /** Tells the model to answer from the numbered sources and cite them. */
  instruction: string,
): string {
  if (hits.length === 0) return question;
  const sources = hits
    .map(
      (hit, index) =>
        `[${index + 1}] ${hit.sourceName} (#${hit.ordinal})\n${hit.text.trim()}`,
    )
    .join("\n\n");
  return `${SOURCES_OPEN}\n${instruction}\n\n${sources}\n${SOURCES_CLOSE}\n${question}`;
}

export interface KnowledgePromptParts {
  /** The marked source block, ready to be put in front of an edited question. */
  block: string;
  question: string;
  /** Labels of the cited sources, e.g. "[1] notes.md (#2)". */
  sources: string[];
}

/** Splits a message built by `buildKnowledgePrompt`; null for any other message. */
export function splitKnowledgePrompt(
  content: string,
): KnowledgePromptParts | null {
  const match = SOURCES_PATTERN.exec(content);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return {
    block: content.slice(0, content.length - match[2].length),
    question: match[2],
    sources: match[1].match(/^\[\d+\] .+ \(#\d+\)$/gm) ?? [],
  };
}
