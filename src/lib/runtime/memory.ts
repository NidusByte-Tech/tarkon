import type { AppError, InsufficientMemoryDetails } from "@/lib/ipc/types";

/** Why a model was not started, if memory was the reason. */
export function memoryRefusal(
  error: AppError,
): InsufficientMemoryDetails | null {
  if (error.code !== "INSUFFICIENT_MEMORY" || !error.details) return null;
  try {
    return JSON.parse(error.details) as InsufficientMemoryDetails;
  } catch {
    return null;
  }
}
