import type { InstalledModelManifest } from "@/lib/ipc/types";

export interface ComparisonResult {
  modelId: string;
  label: string;
  text: string;
  /** Milliseconds from sending the prompt to the first streamed text. */
  firstTextMs: number | null;
  totalMs: number | null;
  error: string | null;
  done: boolean;
}

export function modelLabel(model: InstalledModelManifest): string {
  return model.quantization
    ? `${model.repoId} · ${model.quantization}`
    : model.repoId;
}

/** Characters per second over the whole answer; null until the run has finished. */
export function charsPerSecond(result: ComparisonResult): number | null {
  if (!result.done || !result.totalMs || result.text.length === 0) return null;
  return Math.round((result.text.length / result.totalMs) * 1000);
}
