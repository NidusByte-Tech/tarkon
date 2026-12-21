//! System tray labels, read from the same locale catalogs the UI uses so no user-facing
//! string is hardcoded in Rust.

use crate::domain::Language;

const CATALOG_EN: &str = include_str!("../../../src/locales/en/common.json");
const CATALOG_TR: &str = include_str!("../../../src/locales/tr/common.json");

/// Translated texts of the tray icon and its context menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayLabels {
    pub show: String,
    pub hide: String,
    pub quit: String,
    pub tooltip: String,
}

/// Returns the tray labels for `language`, falling back to English for a missing key.
pub fn tray_labels(language: Language) -> TrayLabels {
    let english = parse_tray_section(CATALOG_EN);
    let localized = match language {
        Language::En => None,
        Language::Tr => Some(parse_tray_section(CATALOG_TR)),
    };
    let pick = |key: &str| -> String {
        localized
            .as_ref()
            .and_then(|section| section.get(key))
            .or_else(|| english.get(key))
            .and_then(|value| value.as_str())
            .unwrap_or(key)
            .to_string()
    };
    TrayLabels {
        show: pick("show"),
        hide: pick("hide"),
        quit: pick("quit"),
        tooltip: pick("tooltip"),
    }
}

fn parse_tray_section(catalog: &str) -> serde_json::Map<String, serde_json::Value> {
    serde_json::from_str::<serde_json::Value>(catalog)
        .ok()
        .and_then(|root| root.get("tray").and_then(|tray| tray.as_object().cloned()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_languages_provide_every_tray_label() {
        for language in [Language::En, Language::Tr] {
            let labels = tray_labels(language);
            for (key, value) in [
                ("show", &labels.show),
                ("hide", &labels.hide),
                ("quit", &labels.quit),
                ("tooltip", &labels.tooltip),
            ] {
                assert!(!value.trim().is_empty(), "{language:?} {key}");
                assert_ne!(value, key, "{language:?} is missing tray.{key}");
            }
        }
        assert_ne!(
            tray_labels(Language::Tr).quit,
            tray_labels(Language::En).quit
        );
    }
}
