import type { ChatSession } from "@/lib/ipc/types";

/** Pinned sessions first, then most recently updated; filtered by title and message text. */
export function filterAndSortSessions(
  sessions: ChatSession[],
  query: string,
): ChatSession[] {
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? sessions.filter(
        (s) =>
          s.title.toLowerCase().includes(needle) ||
          s.messages.some((m) => m.content.toLowerCase().includes(needle)),
      )
    : sessions;
  return [...matches].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}
