import { useMemo, useState } from "react";
import { Check, Download, Pencil, Pin, PinOff, Plus, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { BUTTON_SECONDARY_XS } from "@/components/controlStyles";
import { filterAndSortSessions } from "@/features/playground/chatHistory";
import type { ChatSession } from "@/lib/ipc/types";

interface ChatHistoryPanelProps {
  sessions: ChatSession[];
  activeSessionId?: string;
  onNewChat: () => void;
  onSelect: (session: ChatSession) => void;
  onDelete?: (sessionId: string) => Promise<void>;
  onRename?: (sessionId: string, title: string) => Promise<void>;
  onTogglePin?: (sessionId: string) => Promise<void>;
  onExport?: (sessionId: string) => Promise<void>;
}

const ICON_BUTTON =
  "rounded p-1 text-[var(--text-muted)] opacity-70 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] hover:opacity-100";

export function ChatHistoryPanel({
  sessions,
  activeSessionId,
  onNewChat,
  onSelect,
  onDelete,
  onRename,
  onTogglePin,
  onExport,
}: ChatHistoryPanelProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const visible = useMemo(
    () => filterAndSortSessions(sessions, query),
    [sessions, query],
  );

  const commitRename = (sessionId: string) => {
    const title = draftTitle.trim();
    setRenamingId(null);
    if (title && onRename) void onRename(sessionId, title);
  };

  return (
    <aside
      aria-label={t("pages.playground.historyTitle")}
      className="flex max-h-[540px] flex-col rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-3"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {t("pages.playground.historyTitle")}
        </h2>
        <button type="button" onClick={onNewChat} className={BUTTON_SECONDARY_XS}>
          <Plus className="h-3 w-3" aria-hidden="true" />
          <span>{t("pages.playground.newChat")}</span>
        </button>
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("pages.playground.historySearch")}
        aria-label={t("pages.playground.historySearch")}
        className="mt-2.5 h-8 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
      />

      <ul className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
        {visible.map((session) => {
          const isActive = session.id === activeSessionId;
          const isRenaming = renamingId === session.id;
          return (
            <li
              key={session.id}
              className={`group rounded-[var(--radius-sm)] border px-2.5 py-2 text-xs transition-colors ${
                isActive
                  ? "border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {isRenaming ? (
                <form
                  className="flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitRename(session.id);
                  }}
                >
                  <input
                    autoFocus
                    value={draftTitle}
                    maxLength={80}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    aria-label={t("pages.playground.renameSession")}
                    className="h-7 min-w-0 flex-1 rounded-full border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label={t("pages.playground.saveTitle")}
                    className={ICON_BUTTON}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("pages.playground.cancelEdit")}
                    onClick={() => setRenamingId(null)}
                    className={ICON_BUTTON}
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelect(session)}
                    className="block w-full min-w-0 text-left"
                  >
                    <p className="flex items-center gap-1 font-medium">
                      {session.pinned ? (
                        <Pin
                          className="h-3 w-3 shrink-0 text-[var(--accent-primary)]"
                          aria-label={t("pages.playground.pinned")}
                        />
                      ) : null}
                      <span className="truncate">{session.title}</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {session.messages.length}{" "}
                      {t("pages.playground.messagesUnit")}
                    </p>
                  </button>
                  <div className="mt-1 flex items-center justify-end gap-0.5">
                    {onTogglePin ? (
                      <button
                        type="button"
                        aria-label={
                          session.pinned
                            ? t("pages.playground.unpinSession")
                            : t("pages.playground.pinSession")
                        }
                        title={
                          session.pinned
                            ? t("pages.playground.unpinSession")
                            : t("pages.playground.pinSession")
                        }
                        onClick={() => void onTogglePin(session.id)}
                        className={ICON_BUTTON}
                      >
                        {session.pinned ? (
                          <PinOff className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Pin className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}
                    {onRename ? (
                      <button
                        type="button"
                        aria-label={t("pages.playground.renameSession")}
                        title={t("pages.playground.renameSession")}
                        onClick={() => {
                          setDraftTitle(session.title);
                          setRenamingId(session.id);
                        }}
                        className={ICON_BUTTON}
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                    {onExport ? (
                      <button
                        type="button"
                        aria-label={t("pages.playground.exportSession")}
                        title={t("pages.playground.exportSession")}
                        onClick={() => void onExport(session.id)}
                        className={ICON_BUTTON}
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                    {onDelete ? (
                      <button
                        type="button"
                        aria-label={t("pages.models.delete")}
                        title={t("pages.models.delete")}
                        onClick={() => void onDelete(session.id)}
                        className="rounded p-1 text-[var(--text-muted)] opacity-70 hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error-fg)] hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </>
              )}
            </li>
          );
        })}
        {sessions.length === 0 ? (
          <li className="py-6 text-center text-[11px] text-[var(--text-muted)]">
            {t("pages.playground.historyEmpty")}
          </li>
        ) : visible.length === 0 ? (
          <li className="py-6 text-center text-[11px] text-[var(--text-muted)]">
            {t("pages.playground.historyNoMatch")}
          </li>
        ) : null}
      </ul>
    </aside>
  );
}
