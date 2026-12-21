import { useState } from "react";
import { Archive, KeyRound, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  BUTTON_ACCENT_SOFT,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  INPUT_PILL,
  togglePillClass,
} from "@/components/controlStyles";
import { SegmentedControl } from "@/components/SegmentedControl";

import type {
  Language,
  Settings,
  SettingsPatch,
  ThemeMode,
  WorkspaceBackupRestoreResult,
  WorkspaceBackupResult,
} from "@/lib/ipc/types";

/** Speed limit choices in MB/s; 0 means unlimited. */
const DOWNLOAD_SPEED_LIMITS_MB = [0, 1, 5, 10, 25] as const;

/** Must match `WIDGET_SHORTCUT_CHOICES` in `src-tauri/src/domain/models.rs`. */
const WIDGET_SHORTCUT_CHOICES = [
  "Ctrl+Shift+Space",
  "Ctrl+Alt+Space",
  "Ctrl+Shift+K",
] as const;

interface SettingsPageProps {
  settings: Settings;
  hfTokenConfigured: boolean;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onSaveHfToken: (token: string) => Promise<void>;
  onRemoveHfToken: () => Promise<void>;
  onClearCatalogCache: () => Promise<void>;
  onExportBackup?: () => Promise<WorkspaceBackupResult | null>;
  onImportBackup?: (
    backupDir: string,
  ) => Promise<WorkspaceBackupRestoreResult | null>;
}

const LANGUAGES: readonly Language[] = ["tr", "en"];
const THEMES: readonly ThemeMode[] = ["dark", "light", "system"];

export function SettingsPage({
  settings,
  hfTokenConfigured,
  onUpdateSettings,
  onSaveHfToken,
  onRemoveHfToken,
  onClearCatalogCache,
  onExportBackup,
  onImportBackup,
}: SettingsPageProps) {
  const { t } = useTranslation();
  const [tokenInput, setTokenInput] = useState("");
  const [isSavingToken, setIsSavingToken] = useState(false);
  const [modelsDirInput, setModelsDirInput] = useState(
    settings.modelsDir ?? "",
  );
  const [cacheCleared, setCacheCleared] = useState(false);
  const [lastBackup, setLastBackup] = useState<WorkspaceBackupResult | null>(
    null,
  );
  const [restoreDir, setRestoreDir] = useState("");
  const [lastRestore, setLastRestore] =
    useState<WorkspaceBackupRestoreResult | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  async function handleTokenSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setIsSavingToken(true);
    try {
      await onSaveHfToken(tokenInput.trim());
      setTokenInput("");
    } finally {
      setIsSavingToken(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t("pages.settings.appearanceTitle")}
        </h2>

        <div className="mt-5 divide-y divide-[var(--border-subtle)]">
          <div className="flex flex-col justify-between gap-4 pb-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.languageLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.languageHint")}
              </p>
            </div>
            <SegmentedControl
              ariaLabel={t("pages.settings.languageLabel")}
              value={settings.language}
              onChange={(lang) => void onUpdateSettings({ language: lang })}
              size="md"
              className="w-[192px] shrink-0"
              options={LANGUAGES.map((lang) => ({
                value: lang,
                label: t(`language.${lang}`),
              }))}
            />
          </div>

          <div className="flex flex-col justify-between gap-4 pt-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.themeLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.themeHint")}
              </p>
            </div>
            <SegmentedControl
              ariaLabel={t("pages.settings.themeLabel")}
              value={settings.theme}
              onChange={(theme) => void onUpdateSettings({ theme })}
              size="md"
              className="w-[264px] shrink-0"
              options={THEMES.map((theme) => ({
                value: theme,
                label: t(`theme.${theme}`),
              }))}
            />
          </div>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t("pages.settings.systemTitle")}
        </h2>

        <div className="mt-5 divide-y divide-[var(--border-subtle)]">
          <div className="flex flex-col justify-between gap-4 pb-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.minimizeToTrayLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.minimizeToTrayHint")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.minimizeToTray)}
              onClick={() =>
                void onUpdateSettings({
                  minimizeToTray: !settings.minimizeToTray,
                })
              }
              className={togglePillClass(Boolean(settings.minimizeToTray))}
            >
              <span>
                {settings.minimizeToTray
                  ? t("pages.settings.offlineEnabled")
                  : t("pages.settings.offlineDisabled")}
              </span>
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.launchAtLoginLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.launchAtLoginHint")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.launchAtLogin)}
              onClick={() =>
                void onUpdateSettings({
                  launchAtLogin: !settings.launchAtLogin,
                })
              }
              className={togglePillClass(Boolean(settings.launchAtLogin))}
            >
              <span>
                {settings.launchAtLogin
                  ? t("pages.settings.offlineEnabled")
                  : t("pages.settings.offlineDisabled")}
              </span>
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 py-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.chatWidgetLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.chatWidgetHint")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.chatWidgetEnabled)}
              onClick={() =>
                void onUpdateSettings({
                  chatWidgetEnabled: !settings.chatWidgetEnabled,
                })
              }
              className={togglePillClass(Boolean(settings.chatWidgetEnabled))}
            >
              <span>
                {settings.chatWidgetEnabled
                  ? t("pages.settings.offlineEnabled")
                  : t("pages.settings.offlineDisabled")}
              </span>
            </button>
          </div>

          <div className="flex flex-col gap-3 py-5">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.widgetShortcutLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.widgetShortcutHint")}
              </p>
            </div>
            <SegmentedControl
              ariaLabel={t("pages.settings.widgetShortcutLabel")}
              size="md"
              className="w-full max-w-xl"
              disabled={!settings.chatWidgetEnabled}
              value={settings.widgetShortcut ?? WIDGET_SHORTCUT_CHOICES[0]}
              options={[
                ...WIDGET_SHORTCUT_CHOICES.map((value) => ({
                  value,
                  label: value,
                })),
                { value: "", label: t("pages.settings.widgetShortcutOff") },
              ]}
              onChange={(value) =>
                void onUpdateSettings({ widgetShortcut: value })
              }
            />
          </div>

          <div className="flex flex-col justify-between gap-4 pt-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("pages.settings.fileAssocLabel")}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("pages.settings.fileAssocHint")}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
              .gguf • Ctrl+K
            </span>
          </div>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            {t("pages.settings.hfTokenTitle")}
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${
              hfTokenConfigured
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
            }`}
          >
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            <span>
              {hfTokenConfigured
                ? t("pages.settings.hfTokenConfigured")
                : t("pages.settings.hfTokenNotConfigured")}
            </span>
          </span>
        </div>
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">
          {t("pages.settings.hfTokenHint")}
        </p>

        <form
          onSubmit={(e) => void handleTokenSubmit(e)}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder={t("pages.settings.hfTokenPlaceholder")}
            aria-label={t("pages.settings.hfTokenTitle")}
            autoComplete="off"
            className={INPUT_PILL}
          />
          <button
            type="submit"
            disabled={isSavingToken || !tokenInput.trim()}
            className={BUTTON_PRIMARY}
          >
            {t("pages.settings.hfTokenSave")}
          </button>
          {hfTokenConfigured ? (
            <button
              type="button"
              onClick={() => void onRemoveHfToken()}
              className={BUTTON_DANGER}
            >
              {t("pages.settings.hfTokenRemove")}
            </button>
          ) : null}
        </form>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t("pages.settings.storageTitle")}
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {t("pages.settings.modelsDirHint")}
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onUpdateSettings({ modelsDir: modelsDirInput.trim() });
          }}
          className="mt-3 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={modelsDirInput}
            onChange={(e) => setModelsDirInput(e.target.value)}
            placeholder={t("pages.settings.modelsDirPlaceholder")}
            aria-label={t("pages.settings.storageTitle")}
            className={INPUT_PILL}
          />
          <button
            type="submit"
            className={BUTTON_PRIMARY}
          >
            {t("pages.settings.hfTokenSave")}
          </button>
          {settings.modelsDir ? (
            <button
              type="button"
              onClick={() => {
                setModelsDirInput("");
                void onUpdateSettings({ modelsDir: "" });
              }}
              className={BUTTON_SECONDARY}
            >
              {t("pages.settings.resetDefault")}
            </button>
          ) : null}
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("pages.settings.cacheLabel")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.cacheHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void onClearCatalogCache().then(() => setCacheCleared(true));
            }}
            className={BUTTON_SECONDARY}
          >
            {cacheCleared
              ? t("pages.settings.cacheCleared")
              : t("pages.settings.clearCache")}
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("pages.settings.maxConcurrentDownloadsLabel")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.maxConcurrentDownloadsHint")}
            </p>
          </div>
          <SegmentedControl
            ariaLabel={t("pages.settings.maxConcurrentDownloadsLabel")}
            size="md"
            value={String(settings.maxConcurrentDownloads ?? 2)}
            options={["1", "2", "3", "4"].map((value) => ({
              value,
              label: value,
            }))}
            onChange={(value) =>
              void onUpdateSettings({ maxConcurrentDownloads: Number(value) })
            }
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("pages.settings.downloadSpeedLimitLabel")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.downloadSpeedLimitHint")}
            </p>
          </div>
          <SegmentedControl
            ariaLabel={t("pages.settings.downloadSpeedLimitLabel")}
            size="md"
            value={String(settings.downloadSpeedLimitKbps ?? 0)}
            options={DOWNLOAD_SPEED_LIMITS_MB.map((megabytes) => ({
              value: String(megabytes * 1024),
              label:
                megabytes === 0
                  ? t("pages.settings.downloadSpeedUnlimited")
                  : `${megabytes} MB/s`,
            }))}
            onChange={(value) =>
              void onUpdateSettings({ downloadSpeedLimitKbps: Number(value) })
            }
          />
        </div>
      </section>

      {onExportBackup && onImportBackup ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {t("pages.settings.backupTitle")}
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t("pages.settings.backupHint")}
              </p>
            </div>
            <button
              type="button"
              disabled={isBackingUp}
              onClick={() => {
                setIsBackingUp(true);
                void onExportBackup()
                  .then((res) => {
                    if (res) setLastBackup(res);
                  })
                  .finally(() => setIsBackingUp(false));
              }}
              className={BUTTON_PRIMARY}
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.exportBackupAction")}</span>
            </button>
          </div>

          {lastBackup ? (
            <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
              <p className="font-semibold text-[var(--accent-primary)]">
                {t("pages.settings.backupExported", {
                  count: lastBackup.fileCount,
                })}
              </p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-secondary)]">
                {lastBackup.backupDir}
              </p>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!restoreDir.trim()) return;
              setIsRestoring(true);
              void onImportBackup(restoreDir.trim())
                .then((res) => {
                  if (res) {
                    setLastRestore(res);
                    setRestoreDir("");
                  }
                })
                .finally(() => setIsRestoring(false));
            }}
            className="mt-4 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4 sm:flex-row"
          >
            <input
              type="text"
              value={restoreDir}
              onChange={(e) => setRestoreDir(e.target.value)}
              placeholder={t("pages.settings.restorePlaceholder")}
              aria-label={t("pages.settings.restoreAction")}
              className={INPUT_PILL}
            />
            <button
              type="submit"
              disabled={isRestoring || !restoreDir.trim()}
              className={BUTTON_ACCENT_SOFT}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.restoreAction")}</span>
            </button>
          </form>

          {lastRestore ? (
            <p className="mt-2 font-mono text-xs text-[var(--accent-primary)]">
              {t("pages.settings.backupRestored", {
                files: lastRestore.restoredFiles,
                chats: lastRestore.chatsRestored,
                assistants: lastRestore.assistantsRestored,
              })}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
