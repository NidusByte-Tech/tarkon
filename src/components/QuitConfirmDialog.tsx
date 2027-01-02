import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Bot, Download, Globe, Server } from "lucide-react";
import { useTranslation } from "react-i18next";

import { BUTTON_DANGER, BUTTON_SECONDARY } from "@/components/controlStyles";
import type { QuitBlockers } from "@/lib/ipc/types";

interface QuitConfirmDialogProps {
  blockers: QuitBlockers;
  modelName: (modelId: string) => string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Warns that quitting will stop running models, servers and downloads, and asks to confirm. */
export function QuitConfirmDialog({
  blockers,
  modelName,
  busy,
  onCancel,
  onConfirm,
}: QuitConfirmDialogProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  const rows = [
    blockers.runningModels.length > 0
      ? {
          key: "model",
          Icon: Bot,
          label: t("quitDialog.modelRunning", {
            count: blockers.runningModels.length,
          }),
          details: blockers.runningModels.flatMap(({ modelId }) =>
            modelId ? [modelName(modelId)] : [],
          ),
        }
      : null,
    blockers.apiServerRunning
      ? {
          key: "api",
          Icon: Server,
          label: t("quitDialog.apiServerRunning"),
          details: [],
        }
      : null,
    blockers.lanWebRunning
      ? {
          key: "lan",
          Icon: Globe,
          label: t("quitDialog.lanWebRunning"),
          details: [],
        }
      : null,
    blockers.activeDownloads > 0
      ? {
          key: "downloads",
          Icon: Download,
          label: t("quitDialog.downloadsActive", {
            count: blockers.activeDownloads,
          }),
          details: [],
        }
      : null,
  ].filter((row) => row !== null);

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="quit-dialog-title"
      aria-describedby="quit-dialog-body"
      className="nb-backdrop-enter fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <div className="nb-modal-enter nb-glass-modal w-full max-w-md overflow-hidden rounded-2xl border border-[var(--status-warn-fg)]/35">
        <div className="p-5">
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
              aria-hidden="true"
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="quit-dialog-title"
                className="font-display text-base font-semibold text-[var(--text-primary)]"
              >
                {t("quitDialog.title")}
              </h3>
              <p
                id="quit-dialog-body"
                className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]"
              >
                {t("quitDialog.body")}
              </p>
            </div>
          </div>

          <ul className="mt-4 space-y-2">
            {rows.map(({ key, Icon, label, details }) => (
              <li
                key={key}
                className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5"
              >
                <Icon
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {label}
                  </p>
                  {details.map((detail) => (
                    <p
                      key={detail}
                      className="truncate font-mono text-[11px] text-[var(--text-muted)]"
                    >
                      {detail}
                    </p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-5 py-3.5">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
            className={BUTTON_SECONDARY}
          >
            {t("quitDialog.cancel")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={BUTTON_DANGER}
          >
            {busy ? t("quitDialog.stopping") : t("quitDialog.confirm")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
