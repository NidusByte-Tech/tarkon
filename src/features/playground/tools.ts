import type { ToolSpec } from "@/lib/ipc/types";

/** A tool the model asked to use, waiting for the user's approval. */
export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** Most tool calls answered for one user message, so a model cannot loop forever. */
export const MAX_TOOL_ROUNDS = 5;

/** Model-facing text sent as the result when the user refuses a call. */
export const TOOL_DECLINED_RESULT =
  "The user declined this tool call. Answer without it.";

const TOOL_RESULT_PATTERN = /^\[tool:([a-z_]+)\]\n([\s\S]*)$/;

/**
 * Model-facing instructions describing the tools and the call format. The format is plain
 * text, so it works with any model and runtime build.
 */
export function buildToolsSystemPrompt(tools: ToolSpec[]): string {
  const list = tools
    .map((tool) => {
      const params = tool.parameters
        .map((p) => `"${p.name}": ${p.description}`)
        .join("; ");
      return `- ${tool.name}: ${tool.description}${params ? ` Arguments: ${params}.` : " No arguments."}`;
    })
    .join("\n");
  return [
    "You can use the tools listed below. To use one, reply with ONLY this block and nothing else:",
    '<tool_call>{"name": "tool_name", "arguments": {"argument": "value"}}</tool_call>',
    "Then stop. The result arrives in the next message, starting with [tool:tool_name]. Use a tool only when it is needed to answer; otherwise answer normally. Never invent a tool result.",
    "Tools:",
    list,
  ].join("\n");
}

/** Finds a tool call in a finished assistant message; null when there is none. */
export function parseToolCall(text: string): ToolCall | null {
  const visible = text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "");
  const match =
    /<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/.exec(visible) ??
    /```tool_call\s*([\s\S]*?)\s*```/.exec(visible);
  if (!match?.[1]) return null;
  try {
    const parsed: unknown = JSON.parse(match[1]);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { name, arguments: args } = parsed as {
      name?: unknown;
      arguments?: unknown;
    };
    if (typeof name !== "string" || !/^[a-z_]+$/.test(name)) return null;
    const isObject =
      typeof args === "object" && args !== null && !Array.isArray(args);
    return {
      name,
      arguments: isObject ? (args as Record<string, unknown>) : {},
    };
  } catch {
    return null;
  }
}

/** Wraps a tool result as the message sent back to the model. */
export function formatToolResult(name: string, result: string): string {
  return `[tool:${name}]\n${result}`;
}

/** Recognises a tool-result message so the chat can show it as one. */
export function parseToolResult(
  content: string,
): { name: string; result: string } | null {
  const match = TOOL_RESULT_PATTERN.exec(content);
  return match?.[1] !== undefined && match[2] !== undefined
    ? { name: match[1], result: match[2] }
    : null;
}
