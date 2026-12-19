//! Local storage root resolution for app data, settings, installed models, and `.part` downloads.

use std::path::{Path, PathBuf};

use crate::domain::{AppError, ErrorCode, Settings};

#[derive(Debug, Clone)]
pub struct AppStoragePaths {
    pub root: PathBuf,
    pub models_dir: PathBuf,
    pub downloads_dir: PathBuf,
    pub settings_path: PathBuf,
}

impl AppStoragePaths {
    pub fn from_root(root: PathBuf) -> Self {
        let models_dir = root.join("models");
        let downloads_dir = root.join("downloads");
        let settings_path = root.join("settings.json");
        Self {
            root,
            models_dir,
            downloads_dir,
            settings_path,
        }
    }

    pub fn platform_default() -> Self {
        let base = dirs::data_local_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."));
        let tarkon_dir = base.join("tarkon");
        let legacy_dir = base.join("nidusbyte");
        if !tarkon_dir.exists() && legacy_dir.exists() {
            return Self::from_root(legacy_dir);
        }
        Self::from_root(tarkon_dir)
    }

    pub fn models_dir_or_override(&self, custom: Option<&str>) -> PathBuf {
        match custom.map(str::trim).filter(|s| !s.is_empty()) {
            Some(dir) => PathBuf::from(dir),
            None => self.models_dir.clone(),
        }
    }

    pub fn ensure_dirs(&self, models_override: Option<&Path>) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.root)?;
        std::fs::create_dir_all(models_override.unwrap_or(&self.models_dir))?;
        std::fs::create_dir_all(&self.downloads_dir)?;
        Ok(())
    }

    /// Loads persisted settings from `settings.json`, returning defaults if not yet created.
    pub fn load_settings(&self) -> Settings {
        let Ok(raw) = std::fs::read_to_string(&self.settings_path) else {
            return Settings::default();
        };
        serde_json::from_str::<Settings>(&raw).unwrap_or_default()
    }

    /// Atomically persists settings to `settings.json` (never stores secrets or tokens).
    pub fn save_settings_atomic(&self, settings: &Settings) -> Result<(), AppError> {
        std::fs::create_dir_all(&self.root).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Unable to create app-data directory: {e}"),
            retryable: false,
            details: None,
        })?;

        let tmp = self.root.join("settings.json.tmp");
        let serialized = serde_json::to_string_pretty(settings).map_err(|_| AppError {
            code: ErrorCode::InternalError,
            message: "Failed to serialize settings.".to_string(),
            retryable: false,
            details: None,
        })?;

        std::fs::write(&tmp, serialized).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to write temporary settings file: {e}"),
            retryable: false,
            details: None,
        })?;
        std::fs::rename(&tmp, &self.settings_path).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to commit settings atomically: {e}"),
            retryable: false,
            details: None,
        })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Language, ThemeMode};

    #[test]
    fn persists_and_reloads_settings_atomically() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = AppStoragePaths::from_root(tmp.path().to_path_buf());

        let mut settings = storage.load_settings();
        assert_eq!(settings.language, Language::En);

        settings.language = Language::Tr;
        settings.theme = ThemeMode::Light;
        settings.offline_mode = true;
        settings.models_dir = Some("D:\\MyModels".to_string());

        storage.save_settings_atomic(&settings).unwrap();
        let reloaded = storage.load_settings();
        assert_eq!(reloaded, settings);
    }
}
