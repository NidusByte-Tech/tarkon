import { useCallback, useEffect, useState } from "react";
import { BookOpenText, FileText, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  BUTTON_PRIMARY,
  INPUT_PILL,
  togglePillClass,
} from "@/components/controlStyles";
import { ipcClient, normalizeIpcError } from "@/lib/ipc/client";
import type { KnowledgeSource } from "@/lib/ipc/types";

interface KnowledgePanelProps {
  /** Whether questions are answered with passages from the knowledge sources. */
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
}

/** Manages the local files indexed for "chat with your documents". */
export function KnowledgePanel({ enabled, onEnabledChange }: KnowledgePanelProps) {
  const { t } = useTranslation();
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void ipcClient
      .knowledgeSourcesList()
      .then((list) => {
        if (active) setSources(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleAdd = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const target = path.trim();
      if (!target || busy) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const result = await ipcClient.knowledgeSourceAdd(target);
        setSources(result.sources);
        setPath("");
        setNotice(
          t("pages.playground.knowledgeAdded", {
            added: result.added,
            skipped: result.skipped,
          }),
        );
      } catch (err) {
        setError(normalizeIpcError(err).message);
      } finally {
        setBusy(false);
      }
    },
    [busy, path, t],
  );

  const handleRemove = useCallback(async (sourceId: string) => {
    setError(null);
    setNotice(null);
    try {
      setSources(await ipcClient.knowledgeSourceRemove(sourceId));
    } catch (err) {
      setError(normalizeIpcError(err).message);
    }
  }, []);

  return (
    <section
      aria-labelledby="knowledge-panel-title"
      className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2
            id="knowledge-panel-title"
            className="flex items-center gap-2 font-display text-base font-semibold text-[var(--text-primary)]"
          >
            <BookOpenText
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            {t("pages.playground.knowledgeTitle")}
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-[var(--text-secondary)]">
            {t("pages.playground.knowledgeDesc")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t("pages.playground.knowledgeToggle")}
          disabled={sources.length === 0}
          onClick={() => onEnabledChange(!enabled)}
          className={`shrink-0 ${togglePillClass(enabled && sources.length > 0)}`}
        >
          {enabled && sources.length > 0
            ? t("pages.playground.knowledgeOn")
            : t("pages.playground.knowledgeOff")}
        </button>
      </div>

      <form onSubmit={(e) => void handleAdd(e)} className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder={t("pages.playground.knowledgePathPlaceholder")}
          aria-label={t("pages.playground.knowledgePathPlaceholder")}
          className={INPUT_PILL}
        />
        <button
          type="submit"
          disabled={busy || path.trim().length === 0}
          className={BUTTON_PRIMARY}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {busy
              ? t("pages.playground.knowledgeIndexing")
              : t("pages.playground.knowledgeAdd")}
          </span>
        </button>
      </form>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-[var(--status-error-fg)]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-2 text-xs text-[var(--text-secondary)]">
          {notice}
        </p>
      ) : null}

      {sources.length === 0 ? (
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          {t("pages.playground.knowledgeEmpty")}
        </p>
      ) : (
        <ul className="mt-4 max-h-56 space-y-1.5 overflow-y-auto">
          {sources.map((source) => (
            <li
              key={source.id}
              className="flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
            >
              <FileText
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {source.name}
                </p>
                <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                  {t("pages.playground.knowledgeChunks", {
                    count: source.chunkCount,
                  })}{" "}
                  · {source.path}
                </p>
              </div>
              <button
                type="button"
                aria-label={t("pages.playground.knowledgeRemove", {
                  name: source.name,
                })}
                onClick={() => void handleRemove(source.id)}
                className="rounded p-1 text-[var(--text-muted)] opacity-70 hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error-fg)] hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
