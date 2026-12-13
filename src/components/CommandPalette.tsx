import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Box,
  Compass,
  CornerDownLeft,
  Cpu,
  Download,
  Info,
  Moon,
  Search,
  Server,
  Settings,
  Sun,
  Terminal,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NavRouteId } from "@/app/navigation";
import { formatBytes } from "@/lib/format/bytes";
import type { InstalledModelManifest } from "@/lib/ipc/types";

interface CommandItem {
  id: string;
  group: "models" | "actions";
  title: string;
  subtitle: string;
  badge?: string;
  shortcut?: string;
  icon: typeof Search;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  models: InstalledModelManifest[];
  resolvedTheme: "dark" | "light";
  offlineMode: boolean;
  onClose: () => void;
  onNavigate: (route: NavRouteId) => void;
  onToggleTheme: () => void;
  onToggleOffline: () => void;
}

export function CommandPalette({
  open,
  models,
  resolvedTheme,
  offlineMode,
  onClose,
  onNavigate,
  onToggleTheme,
  onToggleOffline,
}: CommandPaletteProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setQuery("");
      setActiveIndex(0);
      inputRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const modelItems: CommandItem[] = models.slice(0, 5).map((m) => ({
      id: `model-${m.id}`,
      group: "models",
      title: m.repoId,
      subtitle: `${formatBytes(m.totalSizeBytes, unknown)} · ${(m.format ?? "gguf").toUpperCase()}${m.quantization ? ` · ${m.quantization}` : ""}`,
      badge: t("commandPalette.localBadge"),
      icon: Box,
      run: () => {
        onNavigate("playground");
        onClose();
      },
    }));

    const actionItems: CommandItem[] = [
      {
        id: "act-discover",
        group: "actions",
        title: t("actions.openDiscover"),
        subtitle: "Hugging Face Hub",
        shortcut: "D",
        icon: Compass,
        run: () => {
          onNavigate("discover");
          onClose();
        },
      },
      {
        id: "act-models",
        group: "actions",
        title: t("nav.models"),
        subtitle: t("pages.models.subtitle"),
        shortcut: "M",
        icon: Box,
        run: () => {
          onNavigate("models");
          onClose();
        },
      },
      {
        id: "act-playground",
        group: "actions",
        title: t("nav.playground"),
        subtitle: t("pages.playground.subtitle"),
        shortcut: "P",
        icon: Terminal,
        run: () => {
          onNavigate("playground");
          onClose();
        },
      },
      {
        id: "act-hardware",
        group: "actions",
        title: t("actions.openHardware"),
        subtitle: t("pages.hardware.subtitle"),
        shortcut: "H",
        icon: Cpu,
        run: () => {
          onNavigate("hardware");
          onClose();
        },
      },
      {
        id: "act-downloads",
        group: "actions",
        title: t("nav.downloads"),
        subtitle: t("pages.downloads.subtitle"),
        icon: Download,
        run: () => {
          onNavigate("downloads");
          onClose();
        },
      },
      {
        id: "act-benchmark",
        group: "actions",
        title: t("nav.benchmark"),
        subtitle: t("pages.benchmark.subtitle"),
        icon: Activity,
        run: () => {
          onNavigate("benchmark");
          onClose();
        },
      },
      {
        id: "act-api",
        group: "actions",
        title: t("nav.apiServer"),
        subtitle: t("pages.apiServer.subtitle"),
        icon: Server,
        run: () => {
          onNavigate("apiServer");
          onClose();
        },
      },
      {
        id: "act-theme",
        group: "actions",
        title: t("commandPalette.toggleTheme"),
        subtitle:
          resolvedTheme === "dark" ? t("theme.light") : t("theme.dark"),
        icon: resolvedTheme === "dark" ? Sun : Moon,
        run: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "act-offline",
        group: "actions",
        title: t("commandPalette.toggleOffline"),
        subtitle: offlineMode ? t("status.offlineOff") : t("status.offlineOn"),
        icon: offlineMode ? Wifi : WifiOff,
        run: () => {
          onToggleOffline();
          onClose();
        },
      },
      {
        id: "act-settings",
        group: "actions",
        title: t("nav.settings"),
        subtitle: t("pages.settings.subtitle"),
        icon: Settings,
        run: () => {
          onNavigate("settings");
          onClose();
        },
      },
      {
        id: "act-about",
        group: "actions",
        title: t("nav.about"),
        subtitle: t("pages.about.subtitle"),
        icon: Info,
        run: () => {
          onNavigate("about");
          onClose();
        },
      },
    ];

    return [...modelItems, ...actionItems];
  }, [
    models,
    offlineMode,
    onClose,
    onNavigate,
    onToggleOffline,
    onToggleTheme,
    resolvedTheme,
    t,
    unknown,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  const safeIndex =
    filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length === 0
            ? 0
            : (prev - 1 + filtered.length) % filtered.length,
        );
      } else if (e.key === "Enter" && filtered[safeIndex]) {
        e.preventDefault();
        filtered[safeIndex].run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtered, onClose, open, safeIndex]);

  if (!open) return null;

  const modelGroup = filtered.filter((i) => i.group === "models");
  const actionGroup = filtered.filter((i) => i.group === "actions");

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("commandPalette.ariaLabel")}
      className="nb-backdrop-enter fixed inset-0 z-80 flex flex-col items-center justify-start bg-black/50 px-4 pt-[11vh] backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="nb-modal-enter nb-glass-modal w-full max-w-xl overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Glass Search Input */}
        <div className="flex items-center gap-3 border-b border-[var(--glass-border)] px-4 py-3.5">
          <Search
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={t("commandPalette.placeholder")}
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              aria-label={t("commandPalette.clearSearch")}
              onClick={() => setQuery("")}
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--glass-pill-bg)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd className="rounded-md border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              Ctrl K
            </kbd>
          )}
        </div>

        {/* Results Area */}
        <div className="max-h-[380px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] text-[var(--text-muted)]">
                <Search className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("commandPalette.noResultsTitle")}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t("commandPalette.noResultsBody")}
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-3 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                {t("commandPalette.clearSearch")}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {modelGroup.length > 0 ? (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t("commandPalette.recentModels")}
                  </p>
                  <ul className="space-y-0.5">
                    {modelGroup.map((item) => {
                      const idx = filtered.indexOf(item);
                      const active = idx === safeIndex;
                      const Icon = item.icon;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={item.run}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                              active
                                ? "nb-glass-nav-active text-[var(--text-primary)]"
                                : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--glass-pill-bg)]"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Icon
                                className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                                  {item.title}
                                </p>
                                <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                                  {item.subtitle}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {item.badge ? (
                                <span className="rounded-md border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                  {item.badge}
                                </span>
                              ) : null}
                              <CornerDownLeft
                                className="h-3 w-3 text-[var(--text-muted)]"
                                aria-hidden="true"
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {actionGroup.length > 0 ? (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t("commandPalette.quickActions")}
                  </p>
                  <ul className="space-y-0.5">
                    {actionGroup.map((item) => {
                      const idx = filtered.indexOf(item);
                      const active = idx === safeIndex;
                      const Icon = item.icon;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={item.run}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                              active
                                ? "nb-glass-nav-active text-[var(--text-primary)]"
                                : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--glass-pill-bg)]"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  active
                                    ? "text-[var(--accent-primary)]"
                                    : "text-[var(--text-muted)]"
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {item.title}
                                </p>
                                <p className="truncate text-[10px] text-[var(--text-muted)]">
                                  {item.subtitle}
                                </p>
                              </div>
                            </div>
                            {item.shortcut ? (
                              <kbd className="shrink-0 rounded-md border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                                {item.shortcut}
                              </kbd>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer Shortcut Legend */}
        <div className="flex items-center justify-between border-t border-[var(--glass-border)] px-4 py-2 text-[10px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1 py-0.5 font-mono">
                ↑↓
              </kbd>
              <span>{t("commandPalette.navigate")}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1 py-0.5 font-mono">
                ↵
              </kbd>
              <span>{t("commandPalette.open")}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--glass-border)] bg-[var(--glass-pill-bg)] px-1 py-0.5 font-mono">
                Esc
              </kbd>
              <span>{t("commandPalette.close")}</span>
            </span>
          </div>
          <span className="font-mono">{filtered.length}</span>
        </div>
      </div>

      <p className="mt-3 font-mono text-[11px] text-white/60">
        {t("brand.motto")}
      </p>
    </div>,
    document.body,
  );
}
