import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Code2,
  Cpu,
  Eye,
  Feather,
  Globe2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatBytes } from "@/lib/format/bytes";
import type {
  HardwareSnapshot,
  Language,
  Settings,
  SettingsPatch,
  ThemeMode,
} from "@/lib/ipc/types";

interface OnboardingModalProps {
  settings: Settings;
  resolvedTheme: "dark" | "light";
  hardwareSnapshot: HardwareSnapshot | null;
  isScanningHardware: boolean;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onScanHardware: (force: boolean) => Promise<void>;
  onComplete: (initialDiscoverQuery?: string) => void;
  onSkip: () => void;
}

type GoalKey = "chat" | "coding" | "reasoning" | "turkish" | "lightweight" | "vision";

const GOALS: ReadonlyArray<{
  key: GoalKey;
  icon: typeof MessageSquare;
  disabled?: boolean;
}> = [
  { key: "chat", icon: MessageSquare },
  { key: "coding", icon: Code2 },
  { key: "reasoning", icon: Brain },
  { key: "turkish", icon: Globe2 },
  { key: "lightweight", icon: Feather },
  { key: "vision", icon: Eye, disabled: true },
];

export function OnboardingModal({
  settings,
  resolvedTheme,
  hardwareSnapshot,
  isScanningHardware,
  onUpdateSettings,
  onScanHardware,
  onComplete,
  onSkip,
}: OnboardingModalProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedGoal, setSelectedGoal] = useState<GoalKey>("chat");

  const languages: readonly Language[] = ["tr", "en"];
  const themes: readonly ThemeMode[] = ["dark", "light"];

  const handleFinish = () => {
    const query = t(`onboarding.goals.${selectedGoal}.query`);
    onComplete(query || undefined);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)]"
        style={{ boxShadow: "var(--shadow-modal)" }}
      >
        {/* Top Progress Bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-[var(--text-muted)]">
              {t("onboarding.stepLabel", { current: step, total: 3 })}
            </span>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={`h-1.5 rounded-full transition-all ${
                    n <= step
                      ? "w-6 bg-[var(--accent-primary)]"
                      : "w-2 bg-[var(--border-strong)]"
                  }`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
          >
            <span>{t("onboarding.skip")}</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Step Body */}
        <div className="min-h-[340px] px-7 py-6">
          {step === 1 ? (
            <div className="space-y-6">
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <img
                  src={
                    resolvedTheme === "dark"
                      ? "/brand/primary-dark.svg"
                      : "/brand/primary-light.svg"
                  }
                  alt={t("brand.name")}
                  className="h-14 w-auto object-contain"
                />
              </div>

              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[var(--text-primary)]"
                >
                  {t("onboarding.step1Title")}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {t("onboarding.step1Body")}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {t("pages.settings.languageLabel")}
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {languages.map((lang) => {
                      const active = settings.language === lang;
                      return (
                        <button
                          key={lang}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            void onUpdateSettings({ language: lang })
                          }
                          className={`rounded-[var(--radius-sm)] border py-2 text-xs font-medium transition-colors ${
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t(`language.${lang}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {t("pages.settings.themeLabel")}
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {themes.map((theme) => {
                      const active = resolvedTheme === theme;
                      return (
                        <button
                          key={theme}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void onUpdateSettings({ theme })}
                          className={`rounded-[var(--radius-sm)] border py-2 text-xs font-medium transition-colors ${
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t(`theme.${theme}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{t("status.privacyNote")}</span>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="onboarding-title"
                    className="font-display text-xl font-bold text-[var(--text-primary)]"
                  >
                    {t("onboarding.step2Title")}
                  </h2>
                  <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                    {t("onboarding.step2Body")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isScanningHardware}
                  onClick={() => void onScanHardware(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isScanningHardware ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{t("pages.hardware.rescan")}</span>
                </button>
              </div>

              {hardwareSnapshot ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {t("pages.hardware.cpuModel")}
                    </p>
                    <p className="mt-1 truncate font-mono text-xs font-medium text-[var(--text-primary)]">
                      {hardwareSnapshot.cpu.name ?? unknown}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      {hardwareSnapshot.cpu.physicalCores ?? unknown} /{" "}
                      {hardwareSnapshot.cpu.logicalCores ?? unknown} cores
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {t("pages.hardware.totalRam")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {formatBytes(hardwareSnapshot.memory.totalBytes, unknown)}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      {t("pages.hardware.availableRam")}:{" "}
                      {formatBytes(
                        hardwareSnapshot.memory.availableBytes,
                        unknown,
                      )}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {t("pages.hardware.backendLabel")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold uppercase text-[var(--accent-primary)]">
                      {hardwareSnapshot.capabilities.recommendedBackend}
                    </p>
                    <p className="mt-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {hardwareSnapshot.gpus[0]?.name ??
                        t("pages.hardware.noGpuDetected")}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {t("pages.hardware.freeSpace")}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {formatBytes(
                        hardwareSnapshot.targetDisk.availableBytes,
                        unknown,
                      )}
                    </p>
                    <p className="mt-1 truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {hardwareSnapshot.targetDisk.targetPath}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5">
                  <Cpu
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <p className="text-sm text-[var(--text-secondary)]">
                    {t("onboarding.step2NoScan")}
                  </p>
                </div>
              )}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-5">
              <div>
                <h2
                  id="onboarding-title"
                  className="font-display text-xl font-bold text-[var(--text-primary)]"
                >
                  {t("onboarding.step3Title")}
                </h2>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                  {t("onboarding.step3Body")}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {GOALS.map(({ key, icon: Icon, disabled }) => {
                  const active = selectedGoal === key && !disabled;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      onClick={() => setSelectedGoal(key)}
                      className={`flex items-start gap-3 rounded-[var(--radius-md)] border p-3.5 text-left transition-colors ${
                        disabled
                          ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-canvas)] opacity-55"
                          : active
                            ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          active
                            ? "text-[var(--accent-primary)]"
                            : "text-[var(--text-muted)]"
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                          {t(`onboarding.goals.${key}.title`)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {t(`onboarding.goals.${key}.desc`)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-6 py-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("onboarding.back")}</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
              >
                <span>{t("onboarding.next")}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onComplete(undefined)}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {t("onboarding.finishOverview")}
                </button>
                <button
                  type="button"
                  onClick={handleFinish}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                >
                  <span>{t("onboarding.finish")}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
