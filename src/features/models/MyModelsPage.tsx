import { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Archive,
  Box,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FolderPlus,
  PackageCheck,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/EmptyState";
import { formatBytes } from "@/lib/format/bytes";
import { ipcClient } from "@/lib/ipc/client";
import {
  findBackendForFormat,
  shortEngineLabel,
} from "@/lib/runtime/backends";
import type {
  CustomAssistantProfile,
  GgufMetadataReport,
  InstalledModelManifest,
  ModelUpdateCheckResult,
  OfflineExportResult,
  RuntimeBackendInfo,
  TrainingDatasetStatus,
} from "@/lib/ipc/types";

interface MyModelsPageProps {
  models: InstalledModelManifest[];
  backends?: RuntimeBackendInfo[];
  assistants?: CustomAssistantProfile[];
  trainingDataset?: TrainingDatasetStatus;
  offlineMode: boolean;
  onImportLocal: (sourcePath: string) => Promise<void>;
  onImportOfflineBundle?: (bundleDir: string) => Promise<void>;
  onExportOfflineBundle?: (
    modelId: string,
  ) => Promise<OfflineExportResult | null>;
  onCheckUpdate?: (modelId: string) => Promise<ModelUpdateCheckResult | null>;
  onInstallUpdate?: (update: ModelUpdateCheckResult) => Promise<void>;
  onInspectGguf?: (modelId: string) => Promise<GgufMetadataReport | null>;
  onSaveAssistant?: (profile: CustomAssistantProfile) => Promise<void>;
  onDeleteAssistant?: (id: string) => Promise<void>;
  onLaunchAssistant?: (profile: CustomAssistantProfile) => Promise<void>;
  onDeleteModel: (modelId: string) => Promise<void>;
}

export function MyModelsPage({
  models,
  backends = [],
  assistants = [],
  trainingDataset,
  offlineMode,
  onImportLocal,
  onImportOfflineBundle,
  onExportOfflineBundle,
  onCheckUpdate,
  onInstallUpdate,
  onInspectGguf,
  onSaveAssistant,
  onDeleteAssistant,
  onLaunchAssistant,
  onDeleteModel,
}: MyModelsPageProps) {
  const { t } = useTranslation();
  const unknown = t("common.unknown");

  const [localPath, setLocalPath] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [bundlePath, setBundlePath] = useState("");
  const [isImportingBundle, setIsImportingBundle] = useState(false);
  const [lastExport, setLastExport] = useState<OfflineExportResult | null>(
    null,
  );
  const [exportingModelId, setExportingModelId] = useState<string | null>(null);
  const [updateChecks, setUpdateChecks] = useState<
    Record<string, ModelUpdateCheckResult>
  >({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const pendingDeleteModel =
    models.find((m) => m.id === confirmDeleteId) ?? null;
  const [ggufReport, setGgufReport] = useState<GgufMetadataReport | null>(null);
  const [showAssistantForm, setShowAssistantForm] = useState(false);
  const [asstName, setAsstName] = useState("");
  const [asstDesc, setAsstDesc] = useState("");
  const [asstModelId, setAsstModelId] = useState("");
  const [asstLoraPath, setAsstLoraPath] = useState("");
  const [asstSystemPrompt, setAsstSystemPrompt] = useState("");
  const [asstTemp, setAsstTemp] = useState(0.7);
  const [copiedDatasetCmd, setCopiedDatasetCmd] = useState(false);

  async function handleSaveAssistantSubmit(e: React.FormEvent) {
    e.preventDefault();
    const baseId = asstModelId || models[0]?.id || "";
    if (!asstName.trim() || !baseId || !onSaveAssistant) return;
    const slug =
      asstName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32) || `asst-${Date.now()}`;
    await onSaveAssistant({
      id: `${slug}-${Date.now().toString(36)}`,
      name: asstName.trim(),
      description: asstDesc.trim(),
      baseModelId: baseId,
      loraPath: asstLoraPath.trim() || null,
      systemPrompt: asstSystemPrompt.trim(),
      profile: "balanced",
      temperature: asstTemp,
      maxTokens: 1024,
      enableThinking: false,
      createdAt: "",
      updatedAt: "",
    });
    setAsstName("");
    setAsstDesc("");
    setAsstLoraPath("");
    setAsstSystemPrompt("");
    setShowAssistantForm(false);
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!localPath.trim()) return;
    setIsImporting(true);
    try {
      await onImportLocal(localPath.trim());
      setLocalPath("");
    } finally {
      setIsImporting(false);
    }
  }

  async function handleBundleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!bundlePath.trim() || !onImportOfflineBundle) return;
    setIsImportingBundle(true);
    try {
      await onImportOfflineBundle(bundlePath.trim());
      setBundlePath("");
    } finally {
      setIsImportingBundle(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Local GGUF Import Bar (works offline too) */}
        <form
          onSubmit={(e) => void handleImport(e)}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center gap-2">
            <FolderPlus
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {t("pages.models.importTitle")}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t("pages.models.importHint")}
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder={t("pages.models.importPlaceholder")}
              aria-label={t("pages.models.importPlaceholder")}
              className="h-9 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isImporting || !localPath.trim()}
              className="inline-flex h-9 items-center justify-center rounded-full border border-transparent bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {isImporting
                ? t("pages.models.importing")
                : t("pages.models.importAction")}
            </button>
          </div>
        </form>

        {/* Verified Offline Bundle Import (works offline) */}
        <form
          onSubmit={(e) => void handleBundleImport(e)}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center gap-2">
            <PackageCheck
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {t("pages.models.bundleImportTitle")}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t("pages.models.bundleImportHint")}
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={bundlePath}
              onChange={(e) => setBundlePath(e.target.value)}
              placeholder={t("pages.models.bundleImportPlaceholder")}
              aria-label={t("pages.models.bundleImportPlaceholder")}
              className="h-9 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={
                isImportingBundle || !bundlePath.trim() || !onImportOfflineBundle
              }
              className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-4 text-xs font-semibold text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)] disabled:opacity-50"
            >
              {t("pages.models.bundleImportAction")}
            </button>
          </div>
        </form>
      </div>

      {lastExport ? (
        <div
          role="status"
          className="rounded-[var(--radius-md)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-4 py-3 text-xs text-[var(--text-primary)]"
        >
          <p className="font-semibold text-[var(--accent-primary)]">
            {t("pages.models.exportSuccessTitle")}
          </p>
          <p className="mt-0.5 font-mono">{lastExport.bundleDir}</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {lastExport.redistributionNotice}
          </p>
        </div>
      ) : null}

      {models.length === 0 ? (
        <EmptyState
          icon={Box}
          title={t("pages.models.emptyTitle")}
          description={t("pages.models.emptyBody")}
          stageTag={t("pages.models.stageTag")}
        />
      ) : (
        <ul className="space-y-3">
          {models.map((model) => {
            const sourceVerified = model.files.every(
              (f) => f.sourceHashVerified,
            );
            const updateInfo = updateChecks[model.id];

            return (
              <li
                key={model.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {model.provenance === "local" ? (
                        <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]">
                          {t("pages.models.provenanceLocal")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void ipcClient.openExternalUrl(
                              `https://huggingface.co/${model.repoId}`,
                            )
                          }
                          title={`https://huggingface.co/${model.repoId}`}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)]"
                        >
                          <span>{t("pages.models.provenanceHf")}</span>
                          <ExternalLink
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          />
                        </button>
                      )}
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-primary)]">
                        {model.format ?? "gguf"}
                      </span>
                      {(() => {
                        const matched = findBackendForFormat(
                          model.format,
                          backends,
                        );
                        const label = shortEngineLabel(model.format, matched);
                        const ready = matched ? matched.available : true;
                        return (
                          <span
                            title={matched?.installHint}
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                              ready
                                ? "border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]"
                                : "border-[var(--status-warn-fg)] bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)]"
                            }`}
                          >
                            {label}
                          </span>
                        );
                      })()}
                      {model.quantization ? (
                        <span className="rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                          {model.quantization}
                        </span>
                      ) : null}
                      {sourceVerified ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--accent-primary)]">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          <span>SHA-256</span>
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 truncate font-display text-base font-semibold text-[var(--text-primary)]">
                      {model.repoId}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                      {model.groupId} •{" "}
                      {formatBytes(model.totalSizeBytes, unknown)} •{" "}
                      {model.commitSha.slice(0, 12)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(model.format ?? "gguf") === "gguf" && onInspectGguf ? (
                      <button
                        type="button"
                        onClick={() =>
                          void onInspectGguf(model.id).then((rep) => {
                            if (rep) setGgufReport(rep);
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.models.inspectGguf")}</span>
                      </button>
                    ) : null}

                    {onExportOfflineBundle ? (
                      <button
                        type="button"
                        disabled={exportingModelId === model.id}
                        onClick={() => {
                          setExportingModelId(model.id);
                          void onExportOfflineBundle(model.id)
                            .then((res) => {
                              if (res) setLastExport(res);
                            })
                            .finally(() => setExportingModelId(null));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        {exportingModelId === model.id ? (
                          <RefreshCw
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{t("pages.models.exportBundle")}</span>
                      </button>
                    ) : null}

                    {model.provenance === "huggingface" && onCheckUpdate ? (
                      <button
                        type="button"
                        disabled={offlineMode}
                        onClick={() =>
                          void onCheckUpdate(model.id).then((res) => {
                            if (res) {
                              setUpdateChecks((prev) => ({
                                ...prev,
                                [model.id]: res,
                              }));
                            }
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("pages.models.checkUpdate")}</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(model.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--status-error-fg)] transition-colors hover:border-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("pages.models.delete")}</span>
                    </button>
                  </div>
                </div>

                {updateInfo ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                    <span className="font-mono text-[var(--text-secondary)]">
                      {updateInfo.hasUpdate
                        ? t("pages.models.updateAvailable", {
                            sha: (updateInfo.latestCommitSha ?? "").slice(
                              0,
                              12,
                            ),
                          })
                        : t("pages.models.upToDate")}
                    </span>
                    {updateInfo.hasUpdate &&
                    updateInfo.matchingFiles.length > 0 &&
                    onInstallUpdate ? (
                      <button
                        type="button"
                        onClick={() => void onInstallUpdate(updateInfo)}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)]"
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                        <span>{t("pages.models.installNewRevision")}</span>
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Permanent Model Deletion Confirmation Modal */}
      {pendingDeleteModel
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-model-modal-title"
              className="nb-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
              onClick={() => setConfirmDeleteId(null)}
            >
              <div
                className="nb-modal-enter nb-glass-modal w-full max-w-md overflow-hidden rounded-2xl border border-[var(--status-error-fg)]/35"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="p-5">
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-error-bg)] text-[var(--status-error-fg)]"
                      aria-hidden="true"
                    >
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3
                        id="delete-model-modal-title"
                        className="font-display text-base font-semibold text-[var(--text-primary)]"
                      >
                        {t("pages.models.deleteModalTitle")}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t("pages.models.deleteModalWarning")}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5">
                    <p className="truncate font-display text-xs font-semibold text-[var(--text-primary)]">
                      {pendingDeleteModel.repoId}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                      {pendingDeleteModel.groupId} •{" "}
                      {formatBytes(pendingDeleteModel.totalSizeBytes, unknown)}
                    </p>
                  </div>

                  {pendingDeleteModel.provenance === "local" ? (
                    <p className="mt-3 rounded-xl border border-[var(--status-warn-fg)]/40 bg-[var(--status-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--status-warn-fg)]">
                      {t("pages.models.localDeleteNote")}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="inline-flex h-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {t("pages.models.cancelDelete")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = pendingDeleteModel.id;
                      setConfirmDeleteId(null);
                      void onDeleteModel(targetId);
                    }}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[var(--status-error-fg)] px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("pages.models.confirmDelete")}</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Custom Assistants & LoRA Profiles Studio */}
      {onSaveAssistant ? (
        <section
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  {t("pages.models.assistantsTitle")}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t("pages.models.assistantsHint")}
              </p>
            </div>
            <button
              type="button"
              disabled={models.length === 0}
              onClick={() => setShowAssistantForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("pages.models.newAssistant")}</span>
            </button>
          </div>

          {showAssistantForm ? (
            <form
              onSubmit={(e) => void handleSaveAssistantSubmit(e)}
              className="mt-4 space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={asstName}
                  onChange={(e) => setAsstName(e.target.value)}
                  placeholder={t("pages.models.assistantNamePlaceholder")}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <select
                  value={asstModelId || models[0]?.id || ""}
                  onChange={(e) => setAsstModelId(e.target.value)}
                  aria-label={t("pages.models.assistantBaseModel")}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.repoId}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={asstLoraPath}
                  onChange={(e) => setAsstLoraPath(e.target.value)}
                  placeholder={t("pages.models.assistantLoraPlaceholder")}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <input
                  type="text"
                  value={asstDesc}
                  onChange={(e) => setAsstDesc(e.target.value)}
                  placeholder={t("pages.models.assistantDescPlaceholder")}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>
              <textarea
                rows={2}
                value={asstSystemPrompt}
                onChange={(e) => setAsstSystemPrompt(e.target.value)}
                placeholder={t("pages.models.assistantSystemPromptPlaceholder")}
                className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span>Temperature: {asstTemp.toFixed(1)}</span>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.1"
                    value={asstTemp}
                    onChange={(e) => setAsstTemp(Number(e.target.value))}
                    className="accent-[var(--accent-primary)]"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAssistantForm(false)}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                  >
                    {t("pages.models.cancelDelete")}
                  </button>
                  <button
                    type="submit"
                    className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)]"
                  >
                    {t("pages.settings.hfTokenSave")}
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {assistants.length > 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {assistants.map((asst) => (
                <div
                  key={asst.id}
                  className="flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-xs font-semibold text-[var(--text-primary)]">
                        {asst.name}
                      </span>
                      {asst.loraPath ? (
                        <span className="rounded-full border border-[var(--border-accent-soft)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                          LoRA
                        </span>
                      ) : null}
                    </div>
                    {asst.description ? (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {asst.description}
                      </p>
                    ) : null}
                    <p className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                      {asst.baseModelId} • T={asst.temperature.toFixed(1)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {onLaunchAssistant ? (
                      <button
                        type="button"
                        onClick={() => void onLaunchAssistant(asst)}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>{t("pages.models.launchAssistant")}</span>
                      </button>
                    ) : null}
                    {onDeleteAssistant ? (
                      <button
                        type="button"
                        onClick={() => void onDeleteAssistant(asst.id)}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--status-error-fg)] hover:border-[var(--status-error-fg)]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{t("pages.models.delete")}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {trainingDataset ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-xs">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <Database
                  className="h-4 w-4 text-[var(--accent-secondary)]"
                  aria-hidden="true"
                />
                <span>
                  {t("pages.models.datasetSummary", {
                    count: trainingDataset.count,
                  })}
                </span>
              </div>
              {trainingDataset.path ? (
                <button
                  type="button"
                  onClick={() => {
                    const cmd = `llama-finetune -m <base-model.gguf> -f "${trainingDataset.path}" --lora-out custom-lora.gguf`;
                    void navigator.clipboard?.writeText(cmd);
                    setCopiedDatasetCmd(true);
                    window.setTimeout(() => setCopiedDatasetCmd(false), 1800);
                  }}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {copiedDatasetCmd
                    ? t("actions.copied")
                    : t("pages.models.copyLoraTrainCmd")}
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* GGUF Binary Header Inspector Modal */}
      {ggufReport
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("pages.models.ggufModalTitle")}
              className="nb-backdrop-enter fixed inset-0 z-60 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
              onClick={() => setGgufReport(null)}
            >
              <div
                className="nb-modal-enter nb-glass-modal max-h-[82vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5"
                onClick={(e) => e.stopPropagation()}
              >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  {t("pages.models.ggufModalTitle")}
                </h3>
                <p className="font-mono text-[11px] text-[var(--text-muted)]">
                  GGUF v{ggufReport.version} •{" "}
                  {formatBytes(ggufReport.fileSizeBytes, unknown)} •{" "}
                  {ggufReport.tensorCount} tensors
                </p>
              </div>
              <button
                type="button"
                aria-label={t("actions.dismiss")}
                onClick={() => setGgufReport(null)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <p className="text-[10px] uppercase text-[var(--text-muted)]">
                  Arch
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {ggufReport.architecture ?? unknown}
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <p className="text-[10px] uppercase text-[var(--text-muted)]">
                  Context
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {ggufReport.contextLength ?? unknown}
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <p className="text-[10px] uppercase text-[var(--text-muted)]">
                  Layers
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {ggufReport.blockCount ?? unknown}
                </p>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                <p className="text-[10px] uppercase text-[var(--text-muted)]">
                  Chat Template
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {ggufReport.chatTemplatePresent ? "Yes" : "No"}
                </p>
              </div>
            </div>

            <div className="mt-4 max-h-64 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              <table className="w-full text-left font-mono text-[11px]">
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {ggufReport.entries.map((entry) => (
                    <tr key={entry.key}>
                      <td className="px-3 py-1.5 text-[var(--text-muted)]">
                        {entry.key}
                      </td>
                      <td className="break-all px-3 py-1.5 text-[var(--text-primary)]">
                        {entry.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  );
}
