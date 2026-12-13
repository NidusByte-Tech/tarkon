import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Play,
  RefreshCw,
  Shield,
  Square,
  Wifi,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { SegmentedControl } from "@/components/SegmentedControl";
import type {
  ApiServerStartConfig,
  ApiServerStatus,
  LanWebStatus,
} from "@/lib/ipc/types";

type IntegrationTemplate = "curl" | "vscode" | "python" | "node";

const TEMPLATE_OPTIONS: readonly {
  value: IntegrationTemplate;
  label: string;
}[] = [
  { value: "curl", label: "cURL" },
  { value: "vscode", label: "VS Code" },
  { value: "python", label: "Python" },
  { value: "node", label: "Node.js" },
];

interface ApiServerPageProps {
  status: ApiServerStatus;
  lanWebStatus?: LanWebStatus;
  onStart: (config: ApiServerStartConfig) => Promise<void>;
  onStop: () => Promise<void>;
  onRotateKey: () => Promise<void>;
  onStartLanWeb?: (port?: number) => Promise<void>;
  onStopLanWeb?: () => Promise<void>;
  onRotateLanPin?: () => Promise<void>;
}

export function ApiServerPage({
  status,
  lanWebStatus,
  onStart,
  onStop,
  onRotateKey,
  onStartLanWeb,
  onStopLanWeb,
  onRotateLanPin,
}: ApiServerPageProps) {
  const { t } = useTranslation();
  const [port, setPort] = useState(status.port);
  const [rateLimit, setRateLimit] = useState(status.rateLimitPerMin);
  const [originsInput, setOriginsInput] = useState(
    status.allowedOrigins.join(", "),
  );
  const [showKey, setShowKey] = useState(false);
  const [template, setTemplate] = useState<IntegrationTemplate>("curl");
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [lanPort, setLanPort] = useState(lanWebStatus?.port ?? 11436);
  const [copiedLanUrl, setCopiedLanUrl] = useState(false);

  const parsedOrigins = originsInput
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");

  const keyPlaceholder = showKey ? status.apiKey : "<YOUR_API_KEY>";
  const baseUrl = `http://${status.host}:${status.port}/v1`;

  const templateSnippets: Record<IntegrationTemplate, string> = {
    curl: `curl ${baseUrl}/models \\\n  -H "Authorization: Bearer ${keyPlaceholder}"`,
    vscode: `// VS Code Continue (~/.continue/config.json) or Cline\n{\n  "models": [\n    {\n      "title": "NidusByte Local",\n      "provider": "openai",\n      "model": "local-model",\n      "apiBase": "${baseUrl}",\n      "apiKey": "${keyPlaceholder}"\n    }\n  ]\n}`,
    python: `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${baseUrl}",\n    api_key="${keyPlaceholder}",\n)\n\nresp = client.chat.completions.create(\n    model="local-model",\n    messages=[{"role": "user", "content": "Hello from Python!"}],\n)\nprint(resp.choices[0].message.content)`,
    node: `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${baseUrl}",\n  apiKey: "${keyPlaceholder}",\n});\n\nconst resp = await client.chat.completions.create({\n  model: "local-model",\n  messages: [{ role: "user", content: "Hello from Node.js!" }],\n});\nconsole.log(resp.choices[0].message.content);`,
  };
  const activeSnippet = templateSnippets[template];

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

        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {t("pages.apiServer.exampleTitle")}
            </p>
            <div className="flex items-center gap-2">
              <SegmentedControl
                ariaLabel={t("pages.apiServer.exampleTitle")}
                value={template}
                onChange={setTemplate}
                size="xs"
                className="w-[260px]"
                options={TEMPLATE_OPTIONS}
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(activeSnippet);
                  setCopiedTemplate(true);
                  window.setTimeout(() => setCopiedTemplate(false), 1600);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {copiedTemplate ? (
                  <>
                    <Check
                      className="h-3 w-3 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{t("actions.copied")}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>{t("actions.copy")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
          <pre className="mt-2 overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--text-secondary)]">
            {activeSnippet}
          </pre>
        </div>
      </section>

      {/* Opt-In LAN Web UI (Multi-Device Browser Access) */}
      {lanWebStatus && onStartLanWeb && onStopLanWeb ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]"
                aria-hidden="true"
              >
                <Wifi className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    {t("pages.apiServer.lanTitle")}
                  </h2>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                      lanWebStatus.running
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--status-muted-bg)] text-[var(--text-muted)]"
                    }`}
                  >
                    {lanWebStatus.running
                      ? t("pages.apiServer.running")
                      : t("pages.apiServer.stopped")}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {t("pages.apiServer.lanNotice")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!lanWebStatus.running ? (
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={lanPort}
                  onChange={(e) => setLanPort(Number(e.target.value))}
                  aria-label={t("pages.apiServer.portLabel")}
                  className="h-8 w-24 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
                />
              ) : null}
              {lanWebStatus.running ? (
                <button
                  type="button"
                  onClick={() => void onStopLanWeb()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-error-fg)] px-4 text-xs font-semibold text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.apiServer.lanStopAction")}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onStartLanWeb(lanPort)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-transparent bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("pages.apiServer.lanStartAction")}</span>
                </button>
              )}
            </div>
          </div>

          {lanWebStatus.running ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  {t("pages.apiServer.lanUrlLabel")}
                </p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-xs text-[var(--accent-primary)]">
                    {lanWebStatus.url}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${lanWebStatus.url}/?pin=${lanWebStatus.pin}`,
                      );
                      setCopiedLanUrl(true);
                      window.setTimeout(() => setCopiedLanUrl(false), 1600);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {copiedLanUrl ? (
                      <Check className="h-3 w-3 text-[var(--accent-primary)]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>
                      {copiedLanUrl ? t("actions.copied") : t("actions.copy")}
                    </span>
                  </button>
                </div>
              </div>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {t("pages.apiServer.lanPinLabel")}
                  </p>
                  {onRotateLanPin ? (
                    <button
                      type="button"
                      onClick={() => void onRotateLanPin()}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>{t("pages.apiServer.lanRotatePin")}</span>
                    </button>
                  ) : null}
                </div>
                <p className="mt-1.5 font-mono text-lg font-bold tracking-[0.25em] text-[var(--text-primary)]">
                  {lanWebStatus.pin}
                </p>
              </div>
            </div>
          ) : null}

          {lanWebStatus.running && lanWebStatus.activeClients.length > 0 ? (
            <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {t("pages.apiServer.lanClientsLabel")} (
                {lanWebStatus.activeClients.length})
              </p>
              <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
                {lanWebStatus.activeClients.map((c) => (
                  <li key={c.ip} className="flex justify-between">
                    <span>{c.ip}</span>
                    <span>
                      {c.requestCount} req • {c.lastSeen}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
