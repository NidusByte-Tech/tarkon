import { describe, expect, it } from "vitest";

import {
  buildToolsSystemPrompt,
  formatToolResult,
  parseToolCall,
  parseToolResult,
} from "@/features/playground/tools";

describe("assistant tool protocol", () => {
  it("finds a tool call, also after reasoning or in a fenced block", () => {
    expect(
      parseToolCall(
        '<think>I should <tool_call>ignore this</tool_call></think>\n<tool_call>{"name": "calculate", "arguments": {"expression": "2+2"}}</tool_call>',
      ),
    ).toEqual({ name: "calculate", arguments: { expression: "2+2" } });
    expect(
      parseToolCall('```tool_call\n{"name": "current_time"}\n```'),
    ).toEqual({ name: "current_time", arguments: {} });
    // A model that stops before the closing tag is still understood.
    expect(
      parseToolCall('<tool_call>{"name":"list_directory","arguments":{"path":"C:/x"}}'),
    ).toEqual({ name: "list_directory", arguments: { path: "C:/x" } });
  });

  it("ignores ordinary answers and malformed calls", () => {
    expect(parseToolCall("The answer is 4.")).toBeNull();
    expect(parseToolCall("<tool_call>not json</tool_call>")).toBeNull();
    expect(parseToolCall('<tool_call>{"name": 5}</tool_call>')).toBeNull();
    expect(parseToolCall('<tool_call>{"name": "rm -rf"}</tool_call>')).toBeNull();
    expect(parseToolCall('<tool_call>["calculate"]</tool_call>')).toBeNull();
  });

  it("round-trips tool results and leaves normal messages alone", () => {
    const message = formatToolResult("calculate", "4\nmore");
    expect(parseToolResult(message)).toEqual({
      name: "calculate",
      result: "4\nmore",
    });
    expect(parseToolResult("What is [tool:calculate]?")).toBeNull();
  });

  it("describes every tool and its arguments to the model", () => {
    const prompt = buildToolsSystemPrompt([
      { name: "current_time", description: "Returns the time.", parameters: [] },
      {
        name: "calculate",
        description: "Evaluates arithmetic.",
        parameters: [{ name: "expression", description: "The expression" }],
      },
    ]);
    expect(prompt).toContain("- current_time: Returns the time. No arguments.");
    expect(prompt).toContain(
      '- calculate: Evaluates arithmetic. Arguments: "expression": The expression.',
    );
    expect(prompt).toContain("<tool_call>");
  });
});
