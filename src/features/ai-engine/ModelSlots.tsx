import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Play, Square } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  BUTTON_DANGER_SM,
  BUTTON_PRIMARY_SM,
} from "@/components/controlStyles";
import { ThemedSelect } from "@/components/ThemedSelect";
import { formatBytes } from "@/lib/format/bytes";
import { ipcClient } from "@/lib/ipc/client";
import type {
  InstalledModelManifest,
  MemoryPool,
  ModelSlot,
  SlotStatus,
} from "@/lib/ipc/types";

/** The model that each slot is starting right now. */
export type StartingModels = Partial<Record<ModelSlot, string>>;

interface ModelSlotsProps {
  slots: SlotStatus[];
  chatModels: InstalledModelManifest[];
  embeddingModels: InstalledModelManifest[];
  starting: StartingModels;
  onStart: (slot: ModelSlot, modelId: string) => void;
  onStop: (slot: ModelSlot) => void;
}

const MEASURE_EVERY_MS = 5000;

const SLOT_COLOR: Record<ModelSlot, string> = {
  chat: "var(--slot-chat)",
  second: "var(--slot-second)",
  embedding: "var(--slot-embedding)",
};
const OTHER_COLOR = "var(--slot-other)";
const FREE_COLOR = "var(--ring-track)";

/** A card for every model slot, and the memory that they share. */
export function ModelSlots({
  slots,
  chatModels,
  embeddingModels,
  starting,
  onStart,
  onStop,
}: ModelSlotsProps) {
  const { t } = useTranslation();
  const [pools, setPools] = useState<MemoryPool[]>([]);
  const running = slots.map((s) => `${s.state} ${s.activeModelId}`).join();

  // Other programs change the free memory too, so it is measured while the page is open.
  useEffect(() => {
    let active = true;
    const measure = () => {
      if (document.hidden) return;
      void ipcClient
        .runtimeMemory()
        .then((measured) => {
          if (active) setPools(measured);
        })
        .catch(() => {});
    };
    measure();
    const timer = window.setInterval(measure, MEASURE_EVERY_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [running]);

  return (
    <section
      aria-label={t("pages.aiEngine.modelsTitle")}
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
        {t("pages.aiEngine.modelsTitle")}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
        {t("pages.aiEngine.modelsBody")}
      </p>

      {pools.length > 0 ? (
        <div className="mt-4 space-y-3">
          {pools.map((pool) => (
            <MemoryBar key={pool.place} pool={pool} slots={slots} />
          ))}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            {slots
              .filter((status) => status.need)
              .map(({ slot }) => (
                <LegendEntry
                  key={slot}
                  color={SLOT_COLOR[slot]}
                  label={t(`pages.aiEngine.slots.${slot}.title`)}
                />
              ))}
            <LegendEntry
              color={OTHER_COLOR}
              label={t("pages.aiEngine.memoryOther")}
            />
            <LegendEntry
              color={FREE_COLOR}
              label={t("pages.aiEngine.memoryFree")}
            />
          </div>
        </div>
      ) : null}

      <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {slots.map((status) => {
          const inOtherSlots = slots
            .filter((other) => other.slot !== status.slot)
            .map((other) => starting[other.slot] ?? other.activeModelId);
          const models =
            status.slot === "embedding" ? embeddingModels : chatModels;
          return (
            <SlotCard
              key={status.slot}
              status={status}
              models={models}
              choices={models.filter((m) => !inOtherSlots.includes(m.id))}
              startingId={starting[status.slot] ?? null}
              onStart={(modelId) => onStart(status.slot, modelId)}
              onStop={() => onStop(status.slot)}
            />
          );
        })}
      </ul>
    </section>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
      style={{ background: color }}
    />
  );
}

function LegendEntry({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Swatch color={color} />
      {label}
    </span>
  );
}

function MemoryBar({ pool, slots }: { pool: MemoryPool; slots: SlotStatus[] }) {
  const { t } = useTranslation();
  const size = (bytes: number) => formatBytes(bytes, t("common.unknown"));
  const models = slots
    .map(({ slot, need }) => ({
      key: slot,
      label: t(`pages.aiEngine.slots.${slot}.title`),
      bytes: (pool.place === "gpu" ? need?.gpuBytes : need?.ramBytes) ?? 0,
      color: SLOT_COLOR[slot],
    }))
    .filter((part) => part.bytes > 0);
  const byModels = models.reduce((sum, part) => sum + part.bytes, 0);
  const parts = [
    ...models,
    {
      key: "other",
      label: t("pages.aiEngine.memoryOther"),
      bytes: Math.max(0, pool.totalBytes - byModels - pool.usableBytes),
      color: OTHER_COLOR,
    },
    {
      key: "free",
      label: t("pages.aiEngine.memoryFree"),
      bytes: pool.usableBytes,
      color: FREE_COLOR,
    },
  ]
    .filter((part) => part.bytes > 0)
    .map((part) => ({ ...part, text: `${part.label}: ${size(part.bytes)}` }));
  const name = t(
    pool.place === "gpu"
      ? "pages.aiEngine.memoryGpu"
      : "pages.aiEngine.memoryRam",
  );

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-medium text-[var(--text-primary)]">{name}</span>
        <span className="text-[var(--text-secondary)]">
          {t(
            pool.estimated
              ? "pages.aiEngine.memoryUsableEstimate"
              : "pages.aiEngine.memoryUsable",
            { usable: size(pool.usableBytes), total: size(pool.totalBytes) },
          )}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${name}. ${parts.map((part) => part.text).join(", ")}`}
        className="mt-1.5 flex h-3 gap-0.5 overflow-hidden rounded"
      >
        {parts.map((part) => (
          <span
            key={part.key}
            title={part.text}
            className="min-w-0.5 basis-0 transition-[flex-grow]"
            style={{ flexGrow: part.bytes, background: part.color }}
          />
        ))}
      </div>
    </div>
  );
}

interface SlotCardProps {
  status: SlotStatus;
  models: InstalledModelManifest[];
  /** Models that no other slot uses. */
  choices: InstalledModelManifest[];
  startingId: string | null;
  onStart: (modelId: string) => void;
  onStop: () => void;
}

function SlotCard({
  status,
  models,
  choices,
  startingId,
  onStart,
  onStop,
}: SlotCardProps) {
  const { t } = useTranslation();
  const [chosenId, setChosenId] = useState("");

  const title = t(`pages.aiEngine.slots.${status.slot}.title`);
  const isRunning = status.state === "running";
  const isLoading =
    startingId !== null ||
    status.state === "starting" ||
    status.state === "loading";
  const currentId = startingId ?? status.activeModelId;
  const current = models.find((m) => m.id === currentId);
  const choice = choices.find((m) => m.id === chosenId) ?? choices[0];
  const size = (bytes: number) => formatBytes(bytes, t("common.unknown"));
  const notes = [
    status.lastError && !isLoading ? status.lastError : null,
    status.preflightMemoryWarning && currentId
      ? status.preflightMemoryWarning
      : null,
  ].filter((note) => note !== null);

  const badge = isLoading
    ? {
        label: t("pages.playground.states.loading"),
        cls: "bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]",
      }
    : isRunning
      ? {
          label: t("pages.playground.states.running"),
          cls: "bg-[var(--status-live-bg)] text-[var(--status-live-fg)]",
        }
      : status.state === "error"
        ? {
            label: t("pages.playground.states.error"),
            cls: "bg-[var(--status-error-bg)] text-[var(--status-error-fg)]",
          }
        : {
            label: t("pages.aiEngine.slotEmpty"),
            cls: "bg-[var(--status-muted-bg)] text-[var(--text-muted)]",
          };
  const stopLabel = t(
    isLoading ? "pages.playground.cancelStart" : "pages.playground.stopModel",
  );
  const startLabel = t("pages.playground.startModel");

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
      <div>
        <div className="flex items-center gap-2">
          <Swatch color={SLOT_COLOR[status.slot]} />
          <h3 className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.cls}`}
          >
            {badge.label}
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
          {t(`pages.aiEngine.slots.${status.slot}.body`)}
        </p>
      </div>

      <div className="mt-auto space-y-3">
        {currentId ? (
          <div className="min-w-0">
            <p
              title={current?.repoId ?? currentId}
              className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]"
            >
              {current?.repoId ?? currentId}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {[
                current?.quantization,
                status.need?.gpuBytes
                  ? t("pages.aiEngine.needGpu", {
                      size: size(status.need.gpuBytes),
                    })
                  : null,
                status.need?.ramBytes
                  ? t("pages.aiEngine.needRam", {
                      size: size(status.need.ramBytes),
                    })
                  : null,
              ]
                .filter(Boolean)
                .join(" • ")}
            </p>
          </div>
        ) : choice ? (
          <ThemedSelect
            ariaLabel={`${t("pages.playground.selectModel")}: ${title}`}
            value={choice.id}
            onChange={setChosenId}
            options={choices.map((m) => ({
              value: m.id,
              label: m.repoId,
              meta: m.quantization ?? undefined,
            }))}
          />
        ) : (
          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
            {t(
              status.slot === "embedding"
                ? "pages.aiEngine.noEmbeddingModel"
                : "pages.aiEngine.noChatModel",
            )}
          </p>
        )}

        {notes.map((note) => (
          <p
            key={note}
            className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--status-warn-fg)]"
          >
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">{note}</span>
          </p>
        ))}

        {isLoading || isRunning ? (
          <button
            type="button"
            aria-label={`${stopLabel}: ${title}`}
            onClick={onStop}
            className={BUTTON_DANGER_SM}
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            )}
            <span>{stopLabel}</span>
          </button>
        ) : choice ? (
          <button
            type="button"
            aria-label={`${startLabel}: ${title}`}
            onClick={() => onStart(choice.id)}
            className={BUTTON_PRIMARY_SM}
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>{startLabel}</span>
          </button>
        ) : null}
      </div>
    </li>
  );
}
