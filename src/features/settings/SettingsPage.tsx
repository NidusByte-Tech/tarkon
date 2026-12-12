import { useState } from "react";
import { KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";

import type {
  AppInfo,
  Language,
  Settings,
  SettingsPatch,
  ThemeMode,
} from "@/lib/ipc/types";

interface SettingsPageProps {
  settings: Settings;
  appInfo: AppInfo | null;
  hfTokenConfigured: boolean;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onSaveHfToken: (token: string) => Promise<void>;
  onRemoveHfToken: () => Promise<void>;
  onClearCatalogCache: () => Promise<void>;
}

const LANGUAGES: readonly Language[] = ["tr", "en"];
const THEMES: readonly ThemeMode[] = ["dark", "light", "system"];

export function SettingsPage({
  settings,
  appInfo,
  hfTokenConfigured,
  onUpdateSettings,
  onSaveHfToken,
  onRemoveHfToken,
  onClearCatalogCache,
}: SettingsPageProps) {
  const { t } = useTranslation();
  const [tokenInput, setTokenInput] = useState("");
  const [isSavingToken, setIsSavingToken] = useState(false);
  const [modelsDirInput, setModelsDirInput] = useState(
    settings.modelsDir ?? "",
  );
  const [cacheCleared, setCacheCleared] = useState(false);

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
            <div
              role="group"
              aria-label={t("pages.settings.languageLabel")}
              className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
            >
              {LANGUAGES.map((lang) => {
                const active = settings.language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void onUpdateSettings({ language: lang })}
                    className={`rounded-[4px] px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {t(`language.${lang}`)}
                  </button>
                );
              })}
            </div>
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
            <div
              role="group"
              aria-label={t("pages.settings.themeLabel")}
              className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
            >
              {THEMES.map((theme) => {
                const active = settings.theme === theme;
                return (
                  <button
                    key={theme}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void onUpdateSettings({ theme })}
                    className={`rounded-[4px] px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {t(`theme.${theme}`)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t("pages.settings.privacyTitle")}
        </h2>
        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("pages.settings.offlineLabel")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.offlineHint")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.offlineMode}
            onClick={() =>
              void onUpdateSettings({ offlineMode: !settings.offlineMode })
            }
            className={`inline-flex items-center gap-2 rounded-[var(--radius-sm)] border px-3.5 py-1.5 text-xs font-medium transition-colors ${
              settings.offlineMode
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
            }`}
          >
            <span>
              {settings.offlineMode
                ? t("pages.settings.offlineEnabled")
                : t("pages.settings.offlineDisabled")}
            </span>
          </button>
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
            className="flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSavingToken || !tokenInput.trim()}
            className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            {t("pages.settings.hfTokenSave")}
          </button>
          {hfTokenConfigured ? (
            <button
              type="button"
              onClick={() => void onRemoveHfToken()}
              className="rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-3.5 py-2 text-xs font-medium text-[var(--status-error-fg)] transition-colors hover:bg-[var(--status-error-bg)]"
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
            className="flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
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
              className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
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
            className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
          >
            {cacheCleared
              ? t("pages.settings.cacheCleared")
              : t("pages.settings.clearCache")}
          </button>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
          {t("pages.settings.appInfoTitle")}
        </h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.versionLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              {appInfo?.version ?? "0.1.0"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.stageLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              {appInfo?.stage ?? "stage-0-foundation"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.platformLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              {appInfo ? `${appInfo.platform} (${appInfo.arch})` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">
              {t("pages.settings.licenseLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              Apache-2.0
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
