import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { isTauriRuntime } from "@/lib/ipc/client";

export function WindowControls() {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
  }, []);

  if (!isTauriRuntime()) {
    return null;
  }

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    const win = getCurrentWindow();
    await win.toggleMaximize();
    const state = await win.isMaximized();
    setMaximized(state);
  };

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  return (
    <div className="ml-2 flex items-center gap-1 border-l border-[var(--border-subtle)] pl-2">
      <button
        type="button"
        aria-label={t("window.minimize")}
        onClick={handleMinimize}
        className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]"
      >
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label={maximized ? t("window.restore") : t("window.maximize")}
        onClick={() => void handleToggleMaximize()}
        className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-elevated)] hover:text-[var(--text-primary)]"
      >
        {maximized ? (
          <Copy className="h-3 w-3" aria-hidden="true" />
        ) : (
          <Square className="h-3 w-3" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        aria-label={t("window.close")}
        onClick={handleClose}
        className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--status-error-fg)] hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
