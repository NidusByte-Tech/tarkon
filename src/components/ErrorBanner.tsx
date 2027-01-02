import { useTranslation } from "react-i18next";

import { formatBytes } from "@/lib/format/bytes";
import type { AppError, InsufficientMemoryDetails } from "@/lib/ipc/types";
import { memoryRefusal } from "@/lib/runtime/memory";

interface ErrorBannerProps {
  error: AppError;
  modelName: (modelId: string) => string;
  /** Starts the model that was refused for lack of memory again, on the processor. */
  onRunOnProcessor: () => void;
  onDismiss: () => void;
}

const BUTTON = "shrink-0 rounded border border-current px-2 py-0.5 text-xs";

/** The last failed action. A model that does not fit gets an explanation and a way out. */
export function ErrorBanner({
  error,
  modelName,
  onRunOnProcessor,
  onDismiss,
}: ErrorBannerProps) {
  const { t } = useTranslation();
  const refusal = memoryRefusal(error);

  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-fg)]"
    >
      <div>
        <p className="font-semibold">
          {t(refusal ? "errors.memoryTitle" : "errors.ipcTitle")}
        </p>
        {refusal ? (
          <MemoryRefusalText refusal={refusal} modelName={modelName} />
        ) : (
          <p className="mt-0.5 font-mono text-xs">
            [{error.code}] {error.message}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        {refusal?.shortage.fitsOnProcessor ? (
          <button
            type="button"
            onClick={onRunOnProcessor}
            className={`${BUTTON} font-semibold`}
          >
            {t("errors.runOnProcessor")}
          </button>
        ) : null}
        <button type="button" onClick={onDismiss} className={BUTTON}>
          {t("actions.dismiss")}
        </button>
      </div>
    </div>
  );
}

function MemoryRefusalText({
  refusal: { shortage, loadedModels },
  modelName,
}: {
  refusal: InsufficientMemoryDetails;
  modelName: (modelId: string) => string;
}) {
  const { t } = useTranslation();
  const size = (bytes: number | null) =>
    formatBytes(bytes, t("common.unknown"));
  const sizes = {
    need: size(shortage.needBytes),
    usable: size(shortage.usableBytes),
  };
  const sentences = [
    shortage.usableBytes === null
      ? t("errors.memoryUnknown", sizes)
      : shortage.place === "gpu"
        ? t("errors.memoryNeedGpu", sizes)
        : t("errors.memoryNeedRam", sizes),
    loadedModels.length > 0
      ? t("errors.memoryRunning", {
          models: loadedModels
            .map((m) => `${modelName(m.modelId)} (${size(m.needBytes)})`)
            .join(", "),
        })
      : null,
    shortage.fitsOnProcessor
      ? t("errors.memoryProcessor")
      : t("errors.memorySmaller"),
  ];
  return <p className="mt-0.5 text-xs">{sentences.filter(Boolean).join(" ")}</p>;
}
