//! Local storage root resolution for app data, installed models, and `.part` downloads.

use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct AppStoragePaths {
    pub root: PathBuf,
    pub models_dir: PathBuf,
    pub downloads_dir: PathBuf,
}

impl AppStoragePaths {
    pub fn from_root(root: PathBuf) -> Self {
        let models_dir = root.join("models");
        let downloads_dir = root.join("downloads");
        Self {
            root,
            models_dir,
            downloads_dir,
        }
    }

    pub fn platform_default() -> Self {
        let base = dirs::data_local_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."));
        Self::from_root(base.join("nidusbyte"))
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
}
