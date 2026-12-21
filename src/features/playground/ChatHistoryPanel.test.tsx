import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { cleanHistoryForModel } from "@/app/useChat";
import { ChatHistoryPanel } from "@/features/playground/ChatHistoryPanel";
import { filterAndSortSessions } from "@/features/playground/chatHistory";
import i18n from "@/lib/i18n";
import type { ChatSession } from "@/lib/ipc/types";

function session(
  id: string,
  title: string,
  updatedAt: string,
  extra: Partial<ChatSession> = {},
): ChatSession {
  return {
    id,
    title,
    modelId: null,
    systemPrompt: null,
    messages: [{ role: "user", content: `question in ${title}` }],
    createdAt: updatedAt,
    updatedAt,
    ...extra,
  };
}

const OLD_PINNED = session("a", "Budget plan", "2026-01-01T00:00:00Z", {
  pinned: true,
});
const NEWEST = session("b", "Holiday ideas", "2026-03-01T00:00:00Z");
const MIDDLE = session("c", "Rust notes", "2026-02-01T00:00:00Z", {
  messages: [{ role: "assistant", content: "Borrow checker explained" }],
});
const ALL = [NEWEST, MIDDLE, OLD_PINNED];

describe("chat history", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("puts pinned sessions first, then the most recently updated", () => {
    expect(filterAndSortSessions(ALL, "").map((s) => s.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("searches titles and message text, case-insensitively", () => {
    expect(filterAndSortSessions(ALL, "HOLIDAY").map((s) => s.id)).toEqual(["b"]);
    expect(filterAndSortSessions(ALL, "borrow").map((s) => s.id)).toEqual(["c"]);
    expect(filterAndSortSessions(ALL, "nothing-like-this")).toEqual([]);
  });

  it("strips reasoning blocks and empty turns before history goes to the model", () => {
    expect(
      cleanHistoryForModel([
        { role: "user", content: "Hi" },
        { role: "assistant", content: "<think>plan</think> Hello" },
        { role: "assistant", content: "<think>only thinking" },
        { role: "user", content: "", images: ["data:image/png;base64,AA"] },
      ]),
    ).toEqual([
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello" },
      { role: "user", content: "", images: ["data:image/png;base64,AA"] },
    ]);
  });

  it("renames, pins, exports and reports an empty search", async () => {
    const user = userEvent.setup();
    const onRename = vi.fn().mockResolvedValue(undefined);
    const onTogglePin = vi.fn().mockResolvedValue(undefined);
    const onExport = vi.fn().mockResolvedValue(undefined);
    render(
      <ChatHistoryPanel
        sessions={ALL}
        activeSessionId="b"
        onNewChat={vi.fn()}
        onSelect={vi.fn()}
        onRename={onRename}
        onTogglePin={onTogglePin}
        onExport={onExport}
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(within(items[0] as HTMLElement).getByText("Budget plan")).toBeInTheDocument();
    await user.click(
      within(items[0] as HTMLElement).getByRole("button", { name: "Unpin" }),
    );
    expect(onTogglePin).toHaveBeenCalledWith("a");

    const holiday = items[1] as HTMLElement;
    await user.click(within(holiday).getByRole("button", { name: "Export as Markdown" }));
    expect(onExport).toHaveBeenCalledWith("b");
    await user.click(within(holiday).getByRole("button", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    await user.clear(input);
    await user.type(input, "  Summer trip  {Enter}");
    expect(onRename).toHaveBeenCalledWith("b", "Summer trip");

    await user.type(
      screen.getByRole("searchbox", { name: "Search chats..." }),
      "zzz",
    );
    expect(screen.getByText("No chats match your search.")).toBeInTheDocument();
  });
});
