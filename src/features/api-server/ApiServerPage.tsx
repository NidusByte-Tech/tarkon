import { useState } from "react";
import { Eye, EyeOff, KeyRound, Play, RefreshCw, Shield, Square } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ApiServerStartConfig, ApiServerStatus } from "@/lib/ipc/types";

interface ApiServerPageProps {
  status: ApiServerStatus;
  onStart: (config: ApiServerStartConfig) => Promise<void>;
  onStop: () => Promise<void>;
  onRotateKey: () => Promise<void>;
}

export function ApiServerPage({
  status,
  onStart,
  onStop,
  onRotateKey,
}: ApiServerPageProps) {
  const { t } = useTranslation();
  const [port, setPort] = useState(status.port);
  const [rateLimit, setRateLimit] = useState(status.rateLimitPerMin);
  const [originsInput, setOriginsInput] = useState(
    status.allowedOrigins.join(", "),
  );
  const [showKey, setShowKey] = useState(false);

  const parsedOrigins = originsInput
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");

  const curlExample = `curl http://${status.host}:${status.port}/v1/models \\\n  -H "Authorization: Bearer ${showKey ? status.apiKey : "<YOUR_API_KEY>"}"`;

  return (
    <div className="space-y-6">
      {/* Status & Toggle Card */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
              aria-hidden="true"
            >
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  {t("pages.apiServer.gatewayTitle")}
                </h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                    status.running
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--status-muted-bg)] text-[var(--text-muted)]"
                  }`}
                >
                  {status.running
                    ? t("pages.apiServer.running")
                    : t("pages.apiServer.stopped")}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {t("pages.apiServer.loopbackNotice")}
              </p>
            </div>
          </div>

          {status.running ? (
            <button
              type="button"
              onClick={() => void onStop()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-4 py-2 text-xs font-semibold text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.apiServer.stopAction")}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                void onStart({
                  port,
                  rateLimitPerMin: rateLimit,
                  allowedOrigins: parsedOrigins,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.apiServer.startAction")}</span>
            </button>
          )}
        </div>

        {/* Configuration Fields */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-5 md:grid-cols-3">
          <label className="block text-xs">
            <span className="text-[var(--text-muted)]">
              {t("pages.apiServer.portLabel")} (127.0.0.1)
            </span>
            <input
              type="number"
              min={1024}
              max={65535}
              disabled={status.running}
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="mt-1.5 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] disabled:opacity-60"
            />
          </label>

          <label className="block text-xs">
            <span className="text-[var(--text-muted)]">
              {t("pages.apiServer.rateLimitLabel")}
            </span>
            <input
              type="number"
              min={5}
              max={600}
              disabled={status.running}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="mt-1.5 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] disabled:opacity-60"
            />
          </label>

          <label className="block text-xs">
            <span className="text-[var(--text-muted)]">
              {t("pages.apiServer.corsLabel")}
            </span>
            <input
              type="text"
              disabled={status.running}
              value={originsInput}
              onChange={(e) => setOriginsInput(e.target.value)}
              placeholder="http://localhost:3000"
              className="mt-1.5 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] disabled:opacity-60"
            />
          </label>
        </div>
      </section>

      {/* Bearer API Key & Usage */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--text-primary)]">
            <KeyRound
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <span>{t("pages.apiServer.apiKeyTitle")}</span>
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {showKey ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {showKey
                  ? t("pages.apiServer.hideKey")
                  : t("pages.apiServer.showKey")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void onRotateKey()}
              className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.apiServer.rotateKey")}</span>
            </button>
          </div>
        </div>

        <p className="mt-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
          {showKey ? status.apiKey : "nb-••••••••••••••••••••••••••••••••"}
        </p>

        <div className="mt-4">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t("pages.apiServer.exampleTitle")}
          </p>
          <pre className="mt-1.5 overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs text-[var(--text-secondary)]">
            {curlExample}
          </pre>
        </div>
      </section>
    </div>
  );
}
