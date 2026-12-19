import { useState } from "react";
import { Coffee, Download, ExternalLink, RefreshCw, Scale } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ipcClient, normalizeIpcError } from "@/lib/ipc/client";
import type {
  AppInfo,
  AppUpdateInfo,
  DownloadedUpdateInfo,
} from "@/lib/ipc/types";

interface AboutPageProps {
  appInfo: AppInfo | null;
  offlineMode: boolean;
  resolvedTheme?: "dark" | "light";
  onCheckAppUpdate?: () => Promise<AppUpdateInfo | null>;
}

export function AboutPage({
  appInfo,
  offlineMode,
  resolvedTheme = "dark",
  onCheckAppUpdate,
}: AboutPageProps) {
  const { t } = useTranslation();
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [downloadedUpdate, setDownloadedUpdate] =
    useState<DownloadedUpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const openExternal = (url: string) => {
    void ipcClient.openExternalUrl(url).catch((err) => {
      setUpdateError(normalizeIpcError(err).message);
    });
  };

  const handleDownloadUpdate = async () => {
    if (!updateInfo) return;
    setUpdateError(null);
    setDownloadedUpdate(null);
    if (!updateInfo.assetDownloadUrl) {
      openExternal(updateInfo.releaseUrl);
      return;
    }
    setIsDownloadingUpdate(true);
    try {
      const result = await ipcClient.appDownloadUpdate(
        updateInfo.assetDownloadUrl,
      );
      setDownloadedUpdate(result);
    } catch (err) {
      setUpdateError(normalizeIpcError(err).message);
    } finally {
      setIsDownloadingUpdate(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Brand & Update Hero Card */}
      <section
        className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <img
              src={
                resolvedTheme === "dark"
                  ? "/brand/mark-dark.svg"
                  : "/brand/mark-light.svg"
              }
              alt={t("brand.name")}
              className="h-12 w-12 shrink-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 object-contain"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold tracking-[0.06em] text-[var(--text-primary)]">
                  TARKON
                </h2>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  by NidusByte
                </span>
                <span className="rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-primary)]">
                  v{appInfo?.version ?? "1.2.1"}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                {t("brand.motto")}
              </p>
            </div>
          </div>

          {onCheckAppUpdate ? (
            <button
              type="button"
              disabled={isCheckingUpdate || offlineMode}
              onClick={() => {
                setIsCheckingUpdate(true);
                setUpdateError(null);
                setDownloadedUpdate(null);
                void onCheckAppUpdate()
                  .then((info) => {
                    if (info) {
                      setUpdateInfo(info);
                    } else {
                      setUpdateError(t("pages.settings.updateCheckFailed"));
                    }
                  })
                  .catch((err) => {
                    setUpdateError(normalizeIpcError(err).message);
                  })
                  .finally(() => setIsCheckingUpdate(false));
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isCheckingUpdate ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>
                {isCheckingUpdate
                  ? t("pages.settings.checkingUpdates")
                  : t("pages.settings.checkUpdatesAction")}
              </span>
            </button>
          ) : null}
        </div>

        <p className="mt-4 w-full text-justify text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("pages.settings.aboutDescription")}
        </p>

        {updateError ? (
          <div
            role="alert"
            className="mt-4 rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-fg)]"
          >
            {updateError}
          </div>
        ) : null}

        {updateInfo ? (
          <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs">
            {updateInfo.updateAvailable ? (
              <div className="space-y-2.5">
                <p className="font-semibold text-[var(--accent-primary)]">
                  {t("pages.settings.updateAvailableNotice", {
                    latest: updateInfo.latestVersion,
                    current: updateInfo.currentVersion,
                  })}
                </p>
                {updateInfo.releaseNotes ? (
                  <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                    {updateInfo.releaseNotes}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isDownloadingUpdate || offlineMode}
                    onClick={() => void handleDownloadUpdate()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-transparent bg-[var(--accent-primary)] px-3.5 font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                  >
                    {isDownloadingUpdate ? (
                      <RefreshCw
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isDownloadingUpdate
                        ? t("pages.settings.downloadingRelease")
                        : t("pages.settings.downloadRelease")}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openExternal(updateInfo.releaseUrl)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.settings.openReleasePage")}</span>
                  </button>
                </div>

                {downloadedUpdate ? (
                  <p className="rounded-[var(--radius-sm)] border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-3 py-2 font-mono text-[11px] text-[var(--accent-primary)]">
                    {t("pages.settings.updateDownloadedNotice", {
                      path: downloadedUpdate.filePath,
                    })}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-[var(--text-secondary)]">
                {t("pages.settings.appUpToDate", {
                  version: updateInfo.currentVersion,
                })}
              </p>
            )}
          </div>
        ) : null}
      </section>

      {/* Technical & License Metadata */}
      <section
        className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
          {t("pages.settings.appInfoTitle")}
        </h3>

        <dl className="mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <dt className="text-[11px] text-[var(--text-muted)]">
              {t("pages.settings.versionLabel")}
            </dt>
            <dd className="mt-1 font-mono font-medium text-[var(--text-primary)]">
              v{appInfo?.version ?? "1.1.0"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[var(--text-muted)]">
              {t("pages.settings.stageLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              {appInfo?.stage ?? "stage-9-release-ready"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[var(--text-muted)]">
              {t("pages.settings.platformLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              {appInfo ? `${appInfo.platform} (${appInfo.arch})` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[var(--text-muted)]">
              {t("pages.settings.developerLabel")}
            </dt>
            <dd className="mt-1 font-medium text-[var(--text-primary)]">
              Berk Semerci
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-[var(--text-muted)]">
              {t("pages.settings.licenseLabel")}
            </dt>
            <dd className="mt-1 font-mono text-[var(--text-primary)]">
              Apache-2.0
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openExternal("https://github.com/berksemerci/nidusbyte")
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.githubRepoLink")}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openExternal(
                  "https://github.com/berksemerci/nidusbyte/blob/main/LICENSE",
                )
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.licenseDetailsLink")}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openExternal("https://buymeacoffee.com/berksemerci")}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3.5 font-semibold text-[var(--status-warn-fg)] transition-opacity hover:opacity-90"
          >
            <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("pages.settings.buyMeACoffee")}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
