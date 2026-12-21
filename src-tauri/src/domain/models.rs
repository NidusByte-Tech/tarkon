use serde::{Deserialize, Serialize};

pub const SETTINGS_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    Tr,
    En,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub schema_version: u32,
    pub language: Language,
    pub theme: ThemeMode,
    pub offline_mode: bool,
    pub models_dir: Option<String>,
    #[serde(default)]
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub launch_at_login: bool,
    #[serde(default)]
    pub chat_widget_enabled: bool,
    /// System-wide shortcut that toggles the floating widget; empty means no shortcut.
    #[serde(default = "default_widget_shortcut")]
    pub widget_shortcut: String,
    /// How many downloads run at the same time (1-4); the rest wait in the queue.
    #[serde(default = "default_max_concurrent_downloads")]
    pub max_concurrent_downloads: u8,
    /// Total download speed limit in kB/s across all running downloads; 0 means unlimited.
    #[serde(default)]
    pub download_speed_limit_kbps: u32,
}

fn default_max_concurrent_downloads() -> u8 {
    2
}

/// Shortcuts the user can choose for the floating widget.
pub const WIDGET_SHORTCUT_CHOICES: [&str; 3] =
    ["Ctrl+Shift+Space", "Ctrl+Alt+Space", "Ctrl+Shift+K"];

fn default_widget_shortcut() -> String {
    WIDGET_SHORTCUT_CHOICES[0].to_string()
}

/// True for an empty value (shortcut off) or one of `WIDGET_SHORTCUT_CHOICES`.
pub fn is_valid_widget_shortcut(value: &str) -> bool {
    value.is_empty() || WIDGET_SHORTCUT_CHOICES.contains(&value)
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            language: Language::En,
            theme: ThemeMode::Dark,
            offline_mode: false,
            models_dir: None,
            minimize_to_tray: false,
            launch_at_login: false,
            chat_widget_enabled: false,
            widget_shortcut: default_widget_shortcut(),
            max_concurrent_downloads: default_max_concurrent_downloads(),
            download_speed_limit_kbps: 0,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub language: Option<Language>,
    pub theme: Option<ThemeMode>,
    pub offline_mode: Option<bool>,
    /// `Some("")` clears custom directory back to default; `Some("/path")` sets custom directory.
    pub models_dir: Option<String>,
    pub minimize_to_tray: Option<bool>,
    pub launch_at_login: Option<bool>,
    pub chat_widget_enabled: Option<bool>,
    /// `Some("")` turns the widget shortcut off.
    pub widget_shortcut: Option<String>,
    pub max_concurrent_downloads: Option<u8>,
    pub download_speed_limit_kbps: Option<u32>,
}

impl Settings {
    pub fn apply_patch(&mut self, patch: SettingsPatch) {
        if let Some(language) = patch.language {
            self.language = language;
        }
        if let Some(theme) = patch.theme {
            self.theme = theme;
        }
        if let Some(offline_mode) = patch.offline_mode {
            self.offline_mode = offline_mode;
        }
        if let Some(models_dir) = patch.models_dir {
            let trimmed = models_dir.trim();
            self.models_dir = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            };
        }
        if let Some(minimize_to_tray) = patch.minimize_to_tray {
            self.minimize_to_tray = minimize_to_tray;
        }
        if let Some(launch_at_login) = patch.launch_at_login {
            self.launch_at_login = launch_at_login;
        }
        if let Some(chat_widget_enabled) = patch.chat_widget_enabled {
            self.chat_widget_enabled = chat_widget_enabled;
        }
        if let Some(widget_shortcut) = patch.widget_shortcut {
            self.widget_shortcut = widget_shortcut.trim().to_string();
        }
        if let Some(max_concurrent_downloads) = patch.max_concurrent_downloads {
            self.max_concurrent_downloads = max_concurrent_downloads.clamp(1, 4);
        }
        if let Some(download_speed_limit_kbps) = patch.download_speed_limit_kbps {
            self.download_speed_limit_kbps = download_speed_limit_kbps;
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub stage: String,
    pub platform: String,
    pub arch: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModelSummary {
    pub id: String,
    pub repo_id: String,
    pub revision: String,
    pub quantization: Option<String>,
    pub size_bytes: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_patch_updates_only_provided_fields() {
        let mut settings = Settings::default();
        assert_eq!(settings.language, Language::En);
        assert_eq!(settings.theme, ThemeMode::Dark);
        assert!(!settings.offline_mode);

        settings.apply_patch(SettingsPatch {
            language: Some(Language::Tr),
            theme: None,
            offline_mode: Some(true),
            models_dir: Some("D:\\Models".to_string()),
            minimize_to_tray: Some(true),
            launch_at_login: Some(false),
            chat_widget_enabled: Some(true),
            widget_shortcut: Some(" Ctrl+Alt+Space ".to_string()),
            max_concurrent_downloads: Some(9),
            download_speed_limit_kbps: Some(5120),
        });

        assert_eq!(
            settings.max_concurrent_downloads, 4,
            "clamped to the maximum"
        );
        assert_eq!(settings.download_speed_limit_kbps, 5120);

        assert_eq!(settings.widget_shortcut, "Ctrl+Alt+Space");
        assert!(is_valid_widget_shortcut(&settings.widget_shortcut));
        assert!(is_valid_widget_shortcut(""));
        assert!(!is_valid_widget_shortcut("Ctrl+C"));
        // Settings saved before the shortcut existed get the default one.
        let legacy: Settings = serde_json::from_str(
            r#"{"schemaVersion":1,"language":"en","theme":"dark","offlineMode":false,"modelsDir":null}"#,
        )
        .expect("legacy settings parse");
        assert_eq!(legacy.widget_shortcut, WIDGET_SHORTCUT_CHOICES[0]);
        assert_eq!(legacy.max_concurrent_downloads, 2);
        assert_eq!(legacy.download_speed_limit_kbps, 0);
        assert_eq!(settings.language, Language::Tr);
        assert_eq!(settings.theme, ThemeMode::Dark);
        assert!(settings.offline_mode);
        assert!(settings.chat_widget_enabled);
        assert_eq!(settings.models_dir.as_deref(), Some("D:\\Models"));
        assert_eq!(settings.schema_version, SETTINGS_SCHEMA_VERSION);
    }
}
