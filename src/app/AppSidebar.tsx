import {
  Bell,
  Globe,
  Home,
  Info,
  Play,
  Search,
  Server,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NavItem, NavRouteId } from "@/app/navigation";
import type {
  ApiServerStatus,
  LanWebStatus,
  RuntimeState,
} from "@/lib/ipc/types";

export interface SidebarResource {
  label: string;
  /** Measured usage in percent, or `null` when it has not been measured. */
  percent: number | null;
}

interface AppSidebarProps {
  activeRoute: NavRouteId;
  mainNavItems: readonly NavItem[];
  resolvedTheme: "dark" | "light";
  /** Backend-reported app version; `null` until it has been loaded. */
  appVersion: string | null;
  installedModelsCount: number;
  activeDownloadsCount: number;
  runtimeState: RuntimeState;
  apiServerStatus: Pick<ApiServerStatus, "port" | "running">;
  lanWebStatus: Pick<LanWebStatus, "port" | "running">;
  offlineMode: boolean;
  resource: SidebarResource;
  onNavigate: (route: NavRouteId) => void;
  onOpenCommandPalette: () => void;
  onToggleOfflineMode: () => void;
}

const RESOURCE_RING_RADIUS = 11;
const RESOURCE_RING_CIRCUMFERENCE = 2 * Math.PI * RESOURCE_RING_RADIUS;

/** Main window sidebar: brand header, navigation, live service status, and resource ring. */
export function AppSidebar({
  activeRoute,
  mainNavItems,
  resolvedTheme,
  appVersion,
  installedModelsCount,
  activeDownloadsCount,
  runtimeState,
  apiServerStatus,
  lanWebStatus,
  offlineMode,
  resource,
  onNavigate,
  onOpenCommandPalette,
  onToggleOfflineMode,
}: AppSidebarProps) {
  const { t } = useTranslation();
  const resourceRingRadius = RESOURCE_RING_RADIUS;
  const resourceRingCircumference = RESOURCE_RING_CIRCUMFERENCE;
  const resourceRingOffset =
    resource.percent !== null
      ? resourceRingCircumference -
        (resource.percent / 100) * resourceRingCircumference
      : resourceRingCircumference;

  return (
    <aside className="nb-glass-sidebar flex w-[264px] shrink-0 flex-col justify-between overflow-hidden rounded-[20px] select-none">
      <div className="flex min-h-0 flex-1 flex-col px-3 pt-3">
        {/* Brand Header Row */}
        <div
          data-tauri-drag-region
          className="mb-6 flex shrink-0 items-center justify-between gap-2 px-1"
        >
          <button
            type="button"
            onClick={() => onNavigate("overview")}
            title={t("brand.name")}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] shadow-xs ${
                resolvedTheme === "dark"
                  ? "bg-[#133930]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
              }`}
            >
              <img
                src={
                  resolvedTheme === "dark"
                    ? "/brand/mark-dark.svg"
                    : "/brand/mark-light.svg"
                }
                alt={t("brand.name")}
                className="h-5 w-5 object-contain"
              />
            </span>
            <span className="flex min-w-0 flex-col leading-none">
              <span className="font-display truncate text-[15px] font-bold tracking-[0.06em] text-[var(--text-primary)]">
                TARKON
              </span>
              <span className="mt-0.5 truncate text-[10px] font-medium tracking-wide text-[var(--text-muted)]">
                by NidusByte
              </span>
            </span>
          </button>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label={t("nav.downloads")}
              title={t("nav.downloads")}
              onClick={() => onNavigate("downloads")}
              className="relative flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {activeDownloadsCount > 0 ? (
                <span
                  className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-rose-500"
                  aria-hidden="true"
                />
              ) : null}
            </button>

            <button
              type="button"
              aria-label={t("commandPalette.triggerLabel")}
              title={`${t("commandPalette.triggerLabel")} (Ctrl+K)`}
              onClick={() => onOpenCommandPalette()}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Primary Top Actions: Full-Width Overview & Quick Chat */}
        <div className="mb-3 shrink-0 space-y-0.5">
          <button
            type="button"
            aria-label={t("nav.overview")}
            aria-current={activeRoute === "overview" ? "page" : undefined}
            onClick={() => onNavigate("overview")}
            className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-left text-[13.5px] font-medium transition-colors ${
              activeRoute === "overview"
                ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Home className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
            <span className="truncate">{t("nav.overview")}</span>
          </button>

          <button
            type="button"
            aria-label={t("nav.playground")}
            aria-current={activeRoute === "playground" ? "page" : undefined}
            onClick={() => onNavigate("playground")}
            className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-left text-[13.5px] font-medium transition-colors ${
              activeRoute === "playground"
                ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
            <span className="truncate">{t("sidebar.quickAsk")}</span>
          </button>
        </div>

        {/* Scrollable Navigation + Spaces */}
        <nav
          aria-label={t("nav.ariaLabel")}
          className="flex-1 space-y-4 overflow-y-auto pr-0.5"
        >
          {/* Primary Nav List */}
          <ul className="space-y-0.5">
            {mainNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              const badgeCount =
                item.id === "models" && installedModelsCount > 0
                  ? installedModelsCount
                  : item.id === "downloads" && activeDownloadsCount > 0
                    ? activeDownloadsCount
                    : null;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={t(item.labelKey)}
                    aria-current={active ? "page" : undefined}
                    onClick={() => onNavigate(item.id)}
                    className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-left text-[13.5px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className="h-4 w-4 shrink-0 opacity-80"
                        aria-hidden="true"
                      />
                      <span className="truncate">{t(item.labelKey)}</span>
                    </span>

                    {badgeCount !== null ? (
                      <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {badgeCount}
                      </span>
                    ) : item.id === "discover" ? (
                      <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                        HF
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Spaces & Live Services (Opens Dedicated Pages) */}
          <div>
            <p className="mb-1.5 px-3 text-xs font-medium text-[var(--text-muted)]">
              {t("sidebar.sectionSpaces")}
            </p>
            <ul className="space-y-0.5" aria-label={t("sidebar.sectionSpaces")}>
              <li>
                <button
                  type="button"
                  aria-label={t("nav.aiEngine")}
                  aria-current={
                    activeRoute === "aiEngine" ? "page" : undefined
                  }
                  onClick={() => onNavigate("aiEngine")}
                  className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                    activeRoute === "aiEngine"
                      ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                      <Play className="ml-0.5 h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    </span>
                    <span className="truncate">
                      {t("sidebar.runtimeEngine")}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      runtimeState === "running"
                        ? "font-semibold text-[var(--status-live-fg)]"
                        : runtimeState === "not_installed"
                          ? "text-[var(--status-warn-fg)]"
                          : "text-[var(--accent-primary)]"
                    }`}
                  >
                    {runtimeState === "running"
                      ? t("sidebar.liveTag")
                      : runtimeState === "not_installed"
                        ? t("sidebar.setupTag")
                        : t("sidebar.readyTag")}
                  </span>
                </button>
              </li>

              <li>
                <button
                  type="button"
                  aria-label={t("nav.apiServer")}
                  aria-current={
                    activeRoute === "apiServer" ? "page" : undefined
                  }
                  onClick={() => onNavigate("apiServer")}
                  className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                    activeRoute === "apiServer"
                      ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-xs">
                      <Server className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate">
                      {t("sidebar.localApi")} · {apiServerStatus.port}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      apiServerStatus.running
                        ? "font-semibold text-[var(--status-live-fg)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {apiServerStatus.running
                      ? t("sidebar.liveTag")
                      : t("sidebar.offTag")}
                  </span>
                </button>
              </li>

              <li>
                <button
                  type="button"
                  aria-label={t("nav.lanWeb")}
                  aria-current={activeRoute === "lanWeb" ? "page" : undefined}
                  onClick={() => onNavigate("lanWeb")}
                  className={`flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium transition-colors ${
                    activeRoute === "lanWeb"
                      ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-lime-600 to-emerald-700 text-white shadow-xs">
                      <Globe className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate">
                      {t("sidebar.lanWeb")} · {lanWebStatus.port}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      lanWebStatus.running
                        ? "font-semibold text-[var(--status-live-fg)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {lanWebStatus.running
                      ? t("sidebar.liveTag")
                      : t("sidebar.offTag")}
                  </span>
                </button>
              </li>

              <li>
                <button
                  type="button"
                  role="switch"
                  aria-checked={offlineMode}
                  onClick={onToggleOfflineMode}
                  className="flex h-9 w-full items-center justify-between rounded-full px-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white shadow-xs ${
                        offlineMode
                          ? "bg-gradient-to-br from-amber-500 to-orange-600"
                          : "bg-gradient-to-br from-purple-500 to-violet-600"
                      }`}
                    >
                      <Shield className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate">{t("status.offlineOn")}</span>
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      offlineMode
                        ? "text-[var(--status-warn-fg)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {offlineMode
                      ? t("sidebar.onTag")
                      : t("sidebar.offTag")}
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      {/* Bottom Block: Real Hardware Donut Card + Utility Links */}
      <div className="shrink-0 space-y-2 px-3 pt-2 pb-2.5">
        <button
          type="button"
          onClick={() => onNavigate("hardware")}
          className="flex w-full items-center justify-between gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)]"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <svg
              className="h-6 w-6 shrink-0 -rotate-90"
              viewBox="0 0 28 28"
              aria-hidden="true"
            >
              <circle
                cx="14"
                cy="14"
                r={resourceRingRadius}
                fill="none"
                stroke="var(--ring-track)"
                strokeWidth="3.2"
              />
              {resource.percent !== null ? (
                <circle
                  cx="14"
                  cy="14"
                  r={resourceRingRadius}
                  fill="none"
                  stroke="var(--accent-primary)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={resourceRingCircumference}
                  strokeDashoffset={resourceRingOffset}
                  className="transition-all duration-300"
                />
              ) : null}
            </svg>
            <span className="truncate text-xs font-medium text-[var(--text-primary)]">
              {resource.label}
            </span>
          </span>
          <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {resource.percent !== null
              ? `${resource.percent}%`
              : "—"}
          </span>
        </button>

        {/* Compact Utility Links (Oval Pill Style) */}
        <div className="space-y-0.5">
          <button
            type="button"
            aria-label={t("nav.settings")}
            aria-current={activeRoute === "settings" ? "page" : undefined}
            onClick={() => onNavigate("settings")}
            className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
              activeRoute === "settings"
                ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <SettingsIcon className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
            <span className="truncate">{t("nav.settings")}</span>
          </button>

          <button
            type="button"
            aria-label={t("nav.about")}
            aria-current={activeRoute === "about" ? "page" : undefined}
            onClick={() => onNavigate("about")}
            className={`flex h-9 w-full items-center gap-2.5 rounded-full px-3 text-[13px] font-medium transition-colors ${
              activeRoute === "about"
                ? "bg-[var(--bg-pill-active)] font-semibold text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Info className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
            <span className="truncate">{t("nav.about")}</span>
          </button>
        </div>
      </div>

      {/* Flush Bottom Version Footer (Aligned pixel-for-pixel with workspace footer) */}
      <div className="flex h-10 shrink-0 items-center justify-center border-t border-[var(--border-subtle)] px-3">
        <span
          title={t("brand.stageBadge")}
          className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)]"
        >
          {appVersion ? `v${appVersion}` : "—"}
        </span>
      </div>
    </aside>
  );
}
