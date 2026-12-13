import { useState } from "react";
import { Coffee, Download, ExternalLink, RefreshCw, Scale } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AppInfo, AppUpdateInfo } from "@/lib/ipc/types";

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
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  return (
    <div className="space-y-5">
      {/* Brand & Update Hero Card */}
      <section
        className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-4">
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
                <h2 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  Nidus
                  <span className="text-[var(--accent-primary)]">Byte</span>
                </h2>
                <span className="rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-primary)]">
                  v{appInfo?.version ?? "0.1.0"}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                {t("brand.motto")}
              </p>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
                {t("pages.settings.aboutDescription")}
              </p>
            </div>
          </div>

          {onCheckAppUpdate ? (
            <button
              type="button"
              disabled={isCheckingUpdate || offlineMode}
              onClick={() => {
                setIsCheckingUpdate(true);
                void onCheckAppUpdate()
                  .then((info) => {
                    if (info) setUpdateInfo(info);
                  })
                  .finally(() => setIsCheckingUpdate(false));
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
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

        {updateInfo ? (
          <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs">
            {updateInfo.updateAvailable ? (
              <div className="space-y-2">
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
                  <a
                    href={updateInfo.assetDownloadUrl ?? updateInfo.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.settings.downloadRelease")}</span>
                  </a>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {updateInfo.releaseUrl}
                  </span>
                </div>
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
              v{appInfo?.version ?? "0.1.0"}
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
            <a
              href="https://github.com/berksemerci/nidusbyte"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.githubRepoLink")}</span>
            </a>

            <a
              href="https://github.com/berksemerci/nidusbyte/blob/main/LICENSE"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.settings.licenseDetailsLink")}</span>
            </a>
          </div>

          <a
            href="https://buymeacoffee.com/berksemerci"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] px-3.5 py-1.5 font-semibold text-[var(--status-warn-fg)] transition-opacity hover:opacity-90"
          >
            <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("pages.settings.buyMeACoffee")}</span>
          </a>
        </div>
      </section>
    </div>
  );
}
