import { describe, expect, it } from "vitest";

import {
  buildKnowledgePrompt,
  splitKnowledgePrompt,
} from "@/features/playground/knowledge";
import type { KnowledgeHit } from "@/lib/ipc/types";

const HITS: KnowledgeHit[] = [
  {
    sourceId: "a",
    sourceName: "billing.txt",
    ordinal: 2,
    text: " Invoices are due in thirty days. ",
    score: 1.2,
  },
  {
    sourceId: "b",
    sourceName: "handbook.md",
    ordinal: 1,
    text: "Late fees apply.",
    score: 0.4,
  },
];

describe("knowledge prompt", () => {
  it("leaves the question unchanged when nothing matched", () => {
    expect(buildKnowledgePrompt("When is it due?", [], "Use the sources.")).toBe(
      "When is it due?",
    );
    expect(splitKnowledgePrompt("When is it due?")).toBeNull();
  });

  it("numbers the passages in a marked block before the question", () => {
    const prompt = buildKnowledgePrompt("When is it due?", HITS, "Use the sources.");
    expect(prompt).toBe(
      "[sources]\nUse the sources.\n\n[1] billing.txt (#2)\nInvoices are due in thirty days.\n\n[2] handbook.md (#1)\nLate fees apply.\n[/sources]\nWhen is it due?",
    );
  });

  it("splits the block from the question so an edit keeps its sources", () => {
    const prompt = buildKnowledgePrompt("When is it\ndue?", HITS, "Use the sources.");
    const parts = splitKnowledgePrompt(prompt);
    expect(parts?.question).toBe("When is it\ndue?");
    expect(parts?.sources).toEqual([
      "[1] billing.txt (#2)",
      "[2] handbook.md (#1)",
    ]);
    expect(`${parts?.block}Is there a fee?`).toBe(
      buildKnowledgePrompt("Is there a fee?", HITS, "Use the sources."),
    );
  });
});
