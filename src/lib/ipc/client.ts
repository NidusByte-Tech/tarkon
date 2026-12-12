import { invoke } from "@tauri-apps/api/core";

import type {
  AppError,
  AppInfo,
  HardwareSnapshot,
  InstalledModelSummary,
  Settings,
  SettingsPatch,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function normalizeIpcError(error: unknown): AppError {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    "message" in error &&
    "retryable" in error
  ) {
    return error as AppError;
  }

  return {
    code: "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error),
    retryable: false,
  };
}

let previewSettings: Settings = {
  schemaVersion: 1,
  language: "en",
  theme: "dark",
  offlineMode: false,
  modelsDir: null,
};

async function invokeTyped<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw normalizeIpcError(error);
  }
}

export const ipcClient = {
  async appInfo(): Promise<AppInfo> {
    if (!isTauriRuntime()) {
      return {
        name: "NidusByte",
        version: "0.1.0",
        stage: "stage-1-hardware",
        platform: "browser-preview",
        arch: "unknown",
      };
    }
    return invokeTyped<AppInfo>("app_info");
  },

  async settingsGet(): Promise<Settings> {
    if (!isTauriRuntime()) {
      return { ...previewSettings };
    }
    return invokeTyped<Settings>("settings_get");
  },

  async settingsUpdate(patch: SettingsPatch): Promise<Settings> {
    if (!isTauriRuntime()) {
      previewSettings = {
        ...previewSettings,
        ...(patch.language !== undefined ? { language: patch.language } : {}),
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.offlineMode !== undefined
          ? { offlineMode: patch.offlineMode }
          : {}),
      };
      return { ...previewSettings };
    }
    return invokeTyped<Settings>("settings_update", { patch });
  },

  async hardwareScan(force = false): Promise<HardwareSnapshot> {
    if (!isTauriRuntime()) {
      throw {
        code: "NOT_IMPLEMENTED",
        message:
          "Live hardware scanning requires the native NidusByte desktop runtime (Tauri).",
        retryable: false,
      } satisfies AppError;
    }
    return invokeTyped<HardwareSnapshot>("hardware_scan", { force });
  },

  async modelsList(): Promise<InstalledModelSummary[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invokeTyped<InstalledModelSummary[]>("models_list");
  },
};
