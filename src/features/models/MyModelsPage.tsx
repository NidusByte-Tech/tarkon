import { useState } from "react";
import { Box, FolderPlus, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import type { InstalledModelManifest } from "@/lib/ipc/types";

interface MyModelsPageProps {
  models: InstalledModelManifest[];
  onImportLocal: (sourcePath: string) => Promise<void>;
  onDeleteModel: (modelId: string) => Promise<void>;
}

export function MyModelsPage({
  models,
  onImportLocal,
  onDeleteModel,
}: MyModelsPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const [localPath, setLocalPath] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!localPath.trim()) return;
    setIsImporting(true);
    try {
      await onImportLocal(localPath.trim());
      setLocalPath("");
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Local GGUF Import Bar (works offline too) */}
      <form
        onSubmit={(e) => void handleImport(e)}
        className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex items-center gap-2">
          <FolderPlus
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            {t("pages.models.importTitle")}
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {t("pages.models.importHint")}
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={localPath}
            onChange={(e) => setLocalPath(e.target.value)}
            placeholder={t("pages.models.importPlaceholder")}
            aria-label={t("pages.models.importPlaceholder")}
            className="flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isImporting || !localPath.trim()}
            className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            {isImporting
              ? t("pages.models.importing")
              : t("pages.models.importAction")}
          </button>
        </div>
      </form>

      {models.length === 0 ? (
        <EmptyState
          icon={Box}
          title={t("pages.models.emptyTitle")}
          description={t("pages.models.emptyBody")}
          stageTag={t("pages.models.stageTag")}
        />
      ) : (
        <ul className="space-y-3">
          {models.map((model) => {
            const awaitingConfirm = confirmDeleteId === model.id;
            const sourceVerified = model.files.every(
              (f) => f.sourceHashVerified,
            );

            return (
              <li
                key={model.id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]">
                        {model.provenance === "local"
                          ? t("pages.models.provenanceLocal")
                          : t("pages.models.provenanceHf")}
                      </span>
                      {model.quantization ? (
                        <span className="rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                          {model.quantization}
                        </span>
                      ) : null}
                      {sourceVerified ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--accent-primary)]">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          <span>SHA-256</span>
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 truncate font-display text-base font-semibold text-[var(--text-primary)]">
                      {model.repoId}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                      {model.groupId} • {formatBytes(model.totalSizeBytes, unknown)} •{" "}
                      {model.commitSha.slice(0, 12)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {awaitingConfirm ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteModel(model.id);
                          }}
                          className="rounded-[var(--radius-sm)] bg-[var(--status-error-fg)] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {t("pages.models.confirmDelete")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                        >
                          {t("pages.models.cancelDelete")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(model.id)}
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--status-error-fg)] hover:border-[var(--status-error-fg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.models.delete")}</span>
                      </button>
                    )}
                  </div>
                </div>

                {awaitingConfirm && model.provenance === "local" ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    {t("pages.models.localDeleteNote")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
