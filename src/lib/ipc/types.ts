export type ErrorCode =
  | "NOT_IMPLEMENTED"
  | "INVALID_INPUT"
  | "STATE_LOCK_FAILED"
  | "OFFLINE_BLOCKED"
  | "INTERNAL_ERROR";

export interface AppError {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  details?: string;
}

export type Language = "tr" | "en";
export type ThemeMode = "dark" | "light" | "system";

export interface Settings {
  schemaVersion: number;
  language: Language;
  theme: ThemeMode;
  offlineMode: boolean;
  modelsDir: string | null;
}

export interface SettingsPatch {
  language?: Language;
  theme?: ThemeMode;
  offlineMode?: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  stage: string;
  platform: string;
  arch: string;
}

export interface InstalledModelSummary {
  id: string;
  repoId: string;
  revision: string;
  quantization: string | null;
  sizeBytes: number;
}
