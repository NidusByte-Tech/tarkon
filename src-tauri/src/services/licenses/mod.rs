//! NidusByte License Manager — Local License Acceptance Registry & Compliance Classification.
//! Stores user license acceptances strictly on-device (`license_acceptances.json`, zero cloud).
//! Enforces revision-bound SHA-256 license hashing, pre-download verification, and strict
//! offline export redistribution controls.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::{AppError, ErrorCode, InstalledModelManifest};

pub const ACCEPTANCE_TEXT_VERSION: &str = "1.1";
const REGISTRY_FILE: &str = "license_acceptances.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RedistributionPolicy {
    Allowed,
    Restricted,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LicensePermission {
    Allowed,
    Conditional,
    Prohibited,
    Unknown,
}

/// Structured legal classification of a model's upstream license, kept distinct from
/// NidusByte's conservative product export policy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelLicensePolicy {
    pub commercial_use: LicensePermission,
    pub personal_use: LicensePermission,
    pub redistribution: LicensePermission,
    pub modification: LicensePermission,
    pub fine_tuning: LicensePermission,
    pub attribution_required: bool,
    pub share_alike_required: bool,
    pub acceptable_use_policy_required: bool,
    pub gated_access: bool,
    pub license_id: String,
    pub license_url: String,
    pub model_revision: String,
    pub license_text_sha256: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseAcceptanceRecord {
    pub model_id: String,
    pub provider: String,
    pub publisher: Option<String>,
    pub model_revision: String,
    pub license_type: String,
    pub license_url: String,
    #[serde(default)]
    pub license_text_sha256: Option<String>,
    #[serde(default)]
    pub gated: bool,
    pub license_hash: String,
    pub accepted_at: String,
    pub accepted: bool,
    pub acceptance_text_version: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordLicenseAcceptanceInput {
    pub model_id: String,
    pub publisher: Option<String>,
    pub model_revision: String,
    pub license_type: String,
    pub license_url: String,
    #[serde(default)]
    pub license_text: Option<String>,
    #[serde(default)]
    pub gated: bool,
}

fn registry_path(root: &Path) -> PathBuf {
    root.join(REGISTRY_FILE)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn is_unspecified_license(license_type: &str) -> bool {
    let norm = license_type.trim().to_ascii_lowercase();
    norm.is_empty()
        || matches!(
            norm.as_str(),
            "unknown" | "unspecified" | "none" | "n/a" | "null"
        )
}

/// Computes the SHA-256 digest of optional verbatim license text (normalized whitespace).
pub fn compute_license_text_sha256(license_text: Option<&str>) -> Option<String> {
    license_text
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|t| sha256_hex(t.as_bytes()))
}

/// Computes a revision-bound SHA-256 hash tying together model ID, exact revision,
/// license identifier, license URL, and optional license text digest.
pub fn compute_license_hash(
    model_id: &str,
    model_revision: &str,
    license_type: &str,
    license_url: &str,
    license_text_sha256: Option<&str>,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(model_id.trim().to_ascii_lowercase().as_bytes());
    hasher.update(b"|");
    hasher.update(model_revision.trim().as_bytes());
    hasher.update(b"|");
    hasher.update(license_type.trim().to_ascii_lowercase().as_bytes());
    hasher.update(b"|");
    hasher.update(license_url.trim().as_bytes());
    hasher.update(b"|");
    hasher.update(license_text_sha256.unwrap_or("").trim().as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Builds a granular `ModelLicensePolicy` separating commercial use, personal use,
/// redistribution, modification, fine-tuning, ShareAlike, AUP, and gated-access metadata.
pub fn classify_model_license_policy(
    license_type: &str,
    license_url: &str,
    model_revision: &str,
    license_text_sha256: Option<String>,
    gated: bool,
) -> ModelLicensePolicy {
    let norm = license_type.trim().to_ascii_lowercase();
    let base = |commercial, personal, redist, modif, ft, attr, sa, aup| ModelLicensePolicy {
        commercial_use: commercial,
        personal_use: personal,
        redistribution: redist,
        modification: modif,
        fine_tuning: ft,
        attribution_required: attr,
        share_alike_required: sa,
        acceptable_use_policy_required: aup,
        gated_access: gated,
        license_id: license_type.trim().to_string(),
        license_url: license_url.trim().to_string(),
        model_revision: model_revision.trim().to_string(),
        license_text_sha256,
    };

    if is_unspecified_license(&norm) {
        return base(
            LicensePermission::Unknown,
            LicensePermission::Unknown,
            LicensePermission::Unknown,
            LicensePermission::Unknown,
            LicensePermission::Unknown,
            false,
            false,
            false,
        );
    }

    // Public-domain equivalent permissive licenses (no attribution required)
    if matches!(
        norm.as_str(),
        "cc0-1.0" | "cc0" | "unlicense" | "0bsd" | "wtfpl"
    ) {
        return base(
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            false,
            false,
            false,
        );
    }

    // Standard permissive open-source / open-data licenses (attribution required, no ShareAlike/AUP)
    if matches!(
        norm.as_str(),
        "apache-2.0"
            | "apache 2.0"
            | "apache-2"
            | "mit"
            | "bsd-2-clause"
            | "bsd-3-clause"
            | "bsd-3-clause-clear"
            | "bsd"
            | "isc"
            | "zlib"
            | "bsl-1.0"
            | "cc-by-4.0"
            | "cc-by-3.0"
    ) {
        return base(
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            true,
            false,
            false,
        );
    }

    // ShareAlike / weak copyleft licenses (derivatives carry reciprocity obligations)
    if matches!(norm.as_str(), "cc-by-sa-4.0" | "cc-by-sa-3.0" | "mpl-2.0") {
        return base(
            LicensePermission::Allowed,
            LicensePermission::Allowed,
            LicensePermission::Conditional,
            LicensePermission::Conditional,
            LicensePermission::Conditional,
            true,
            true,
            false,
        );
    }

    // Non-commercial / research-only licenses
    if norm.contains("-nc") || norm.contains("non-commercial") || norm.contains("research") {
        return base(
            LicensePermission::Prohibited,
            LicensePermission::Allowed,
            LicensePermission::Conditional,
            LicensePermission::Conditional,
            LicensePermission::Conditional,
            true,
            norm.contains("-sa"),
            true,
        );
    }

    // Community / AUP-governed / custom / RAIL licenses (e.g. llama*, gemma*, openrail*, other)
    base(
        LicensePermission::Conditional,
        LicensePermission::Allowed,
        LicensePermission::Conditional,
        LicensePermission::Conditional,
        LicensePermission::Conditional,
        true,
        false,
        true,
    )
}

/// Classifies NidusByte's conservative product export policy from the structured legal policy.
/// Only unconditionally redistributable, non-gated, non-ShareAlike, non-AUP licenses are allowed
/// for offline bundle export.
pub fn classify_redistribution_policy(license_type: &str, gated: bool) -> RedistributionPolicy {
    let policy = classify_model_license_policy(license_type, "", "", None, gated);
    if policy.redistribution == LicensePermission::Unknown {
        return RedistributionPolicy::Unknown;
    }
    if !policy.gated_access
        && policy.redistribution == LicensePermission::Allowed
        && !policy.share_alike_required
        && !policy.acceptable_use_policy_required
    {
        RedistributionPolicy::Allowed
    } else {
        RedistributionPolicy::Restricted
    }
}

pub fn list_license_acceptances(root: &Path) -> Vec<LicenseAcceptanceRecord> {
    let path = registry_path(root);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<LicenseAcceptanceRecord>>(&raw).unwrap_or_default()
}

/// Persists a user's explicit model license acceptance atomically to `license_acceptances.json`.
pub fn record_license_acceptance(
    root: &Path,
    input: RecordLicenseAcceptanceInput,
) -> Result<LicenseAcceptanceRecord, AppError> {
    let model_id = input.model_id.trim().to_string();
    let model_revision = input.model_revision.trim().to_string();
    let license_type = input.license_type.trim().to_string();
    let license_url = input.license_url.trim().to_string();

    if model_id.is_empty() {
        return Err(AppError::invalid_input("Model ID cannot be empty."));
    }
    if model_revision.is_empty() {
        return Err(AppError::invalid_input(
            "Model revision cannot be empty when recording license acceptance.",
        ));
    }
    if is_unspecified_license(&license_type) {
        return Err(AppError::invalid_input(
            "Cannot accept or download a model with an unspecified license.",
        ));
    }
    if license_url.is_empty() {
        return Err(AppError::invalid_input(
            "License URL cannot be empty when recording license acceptance.",
        ));
    }

    let license_text_sha256 = compute_license_text_sha256(input.license_text.as_deref());
    let license_hash = compute_license_hash(
        &model_id,
        &model_revision,
        &license_type,
        &license_url,
        license_text_sha256.as_deref(),
    );

    let record = LicenseAcceptanceRecord {
        model_id,
        provider: "huggingface".to_string(),
        publisher: input
            .publisher
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty()),
        model_revision,
        license_type,
        license_url,
        license_text_sha256,
        gated: input.gated,
        license_hash,
        accepted_at: utc_now_iso8601(),
        accepted: true,
        acceptance_text_version: ACCEPTANCE_TEXT_VERSION.to_string(),
    };

    let mut records = list_license_acceptances(root);
    // Preserve prior revision acceptance history; only deduplicate identical (model, revision, hash).
    records.retain(|r| {
        !(r.model_id.eq_ignore_ascii_case(&record.model_id)
            && r.model_revision == record.model_revision
            && r.license_hash == record.license_hash)
    });
    records.insert(0, record.clone());

    std::fs::create_dir_all(root).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to create app data directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let path = registry_path(root);
    let tmp = root.join("license_acceptances.json.tmp");
    let json = serde_json::to_string_pretty(&records).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize license acceptance registry.".to_string(),
        retryable: false,
        details: None,
    })?;
    std::fs::write(&tmp, json).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write license registry: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp, &path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to commit license registry atomically: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(record)
}

/// Verifies that the user has a valid, untampered, revision-matched license acceptance
/// recorded locally for `(model_id, model_revision)`.
pub fn verify_license_acceptance(
    root: &Path,
    model_id: &str,
    model_revision: &str,
) -> Result<LicenseAcceptanceRecord, AppError> {
    let target_model = model_id.trim();
    let target_rev = model_revision.trim();
    if target_model.is_empty() || target_rev.is_empty() {
        return Err(AppError::invalid_input(
            "Model ID and revision are required for license verification.",
        ));
    }

    let records = list_license_acceptances(root);
    let record = records
        .into_iter()
        .find(|r| {
            r.accepted
                && r.model_id.eq_ignore_ascii_case(target_model)
                && r.model_revision == target_rev
        })
        .ok_or_else(|| {
            AppError::invalid_input(format!(
                "No accepted license record found for '{}' at revision '{}'. Please review and accept the model license for this revision first.",
                target_model, target_rev
            ))
        })?;

    if is_unspecified_license(&record.license_type) {
        return Err(AppError::invalid_input(
            "Model license is unspecified (unknown) and cannot be verified.",
        ));
    }

    let expected_hash = compute_license_hash(
        &record.model_id,
        &record.model_revision,
        &record.license_type,
        &record.license_url,
        record.license_text_sha256.as_deref(),
    );
    if !record.license_hash.eq_ignore_ascii_case(&expected_hash) {
        return Err(AppError::invalid_input(format!(
            "License acceptance integrity hash mismatch for '{}' at revision '{}'. Please re-accept the model license.",
            target_model, target_rev
        )));
    }

    Ok(record)
}

/// Enforces offline bundle export compliance:
/// - Blocks models with unspecified (`unknown`) or unverified licenses (including unattributed local imports).
/// - Blocks gated models and models with restricted / non-redistributable licenses.
/// - Requires an untampered, revision-matched license acceptance record.
pub fn verify_offline_export_allowed(
    root: &Path,
    model: &InstalledModelManifest,
) -> Result<LicenseAcceptanceRecord, AppError> {
    let record = verify_license_acceptance(root, &model.repo_id, &model.commit_sha).map_err(|_| {
        AppError::invalid_input(format!(
            "Offline export blocked: '{}' (revision '{}') does not have a verified license acceptance record. Models with unknown or unverified licenses cannot be exported.",
            model.repo_id, model.commit_sha
        ))
    })?;

    match classify_redistribution_policy(&record.license_type, record.gated) {
        RedistributionPolicy::Allowed => Ok(record),
        RedistributionPolicy::Unknown => Err(AppError::invalid_input(format!(
            "Offline export blocked: '{}' has an unspecified (unknown) license.",
            model.repo_id
        ))),
        RedistributionPolicy::Restricted => Err(AppError::invalid_input(format!(
            "Offline export blocked: '{}' is governed by a gated or redistribution-restricted license ('{}').",
            model.repo_id, record.license_type
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_and_verifies_revision_bound_license_acceptance_and_blocks_unknown() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();

        let err = record_license_acceptance(
            root,
            RecordLicenseAcceptanceInput {
                model_id: "org/mystery".to_string(),
                publisher: Some("org".to_string()),
                model_revision: "abc123".to_string(),
                license_type: "unknown".to_string(),
                license_url: "https://huggingface.co/org/mystery".to_string(),
                license_text: None,
                gated: false,
            },
        )
        .expect_err("unknown license must be blocked");
        assert!(err.message.contains("unspecified license"));

        let empty_rev_err = record_license_acceptance(
            root,
            RecordLicenseAcceptanceInput {
                model_id: "Qwen/Qwen2.5-7B-Instruct".to_string(),
                publisher: Some("Qwen".to_string()),
                model_revision: "   ".to_string(),
                license_type: "apache-2.0".to_string(),
                license_url: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct".to_string(),
                license_text: None,
                gated: false,
            },
        )
        .expect_err("empty revision must be blocked");
        assert!(empty_rev_err.message.contains("revision"));

        let saved = record_license_acceptance(
            root,
            RecordLicenseAcceptanceInput {
                model_id: "Qwen/Qwen2.5-7B-Instruct".to_string(),
                publisher: Some("Qwen".to_string()),
                model_revision: "deadbeef".to_string(),
                license_type: "apache-2.0".to_string(),
                license_url: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct".to_string(),
                license_text: Some("Apache License Version 2.0".to_string()),
                gated: false,
            },
        )
        .expect("record acceptance");
        assert!(saved.accepted);
        assert_eq!(saved.provider, "huggingface");
        assert_eq!(saved.acceptance_text_version, ACCEPTANCE_TEXT_VERSION);
        assert_eq!(saved.license_hash.len(), 64);
        assert!(saved.license_text_sha256.is_some());

        // Exact revision verifies cleanly.
        let verified = verify_license_acceptance(root, "Qwen/Qwen2.5-7B-Instruct", "deadbeef")
            .expect("matching revision must verify");
        assert_eq!(verified.license_hash, saved.license_hash);

        // Different revision MUST fail verification!
        let rev_mismatch = verify_license_acceptance(root, "Qwen/Qwen2.5-7B-Instruct", "cafebabe")
            .expect_err("new revision must require fresh acceptance");
        assert!(rev_mismatch.message.contains("cafebabe"));

        // Different license text produces a different hash.
        let hash_a = compute_license_hash(
            "org/m",
            "rev1",
            "apache-2.0",
            "https://hf.co/org/m",
            Some("aaa"),
        );
        let hash_b = compute_license_hash(
            "org/m",
            "rev1",
            "apache-2.0",
            "https://hf.co/org/m",
            Some("bbb"),
        );
        let hash_c = compute_license_hash(
            "org/m",
            "rev2",
            "apache-2.0",
            "https://hf.co/org/m",
            Some("aaa"),
        );
        assert_ne!(hash_a, hash_b);
        assert_ne!(hash_a, hash_c);
    }

    #[test]
    fn detects_tampered_license_hash_in_registry() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();

        record_license_acceptance(
            root,
            RecordLicenseAcceptanceInput {
                model_id: "Qwen/Qwen2.5-7B-Instruct".to_string(),
                publisher: Some("Qwen".to_string()),
                model_revision: "rev123".to_string(),
                license_type: "apache-2.0".to_string(),
                license_url: "https://huggingface.co/Qwen/Qwen2.5-7B-Instruct".to_string(),
                license_text: None,
                gated: false,
            },
        )
        .unwrap();

        // Tamper licenseType on disk without recomputing hash.
        let path = registry_path(root);
        let raw = std::fs::read_to_string(&path).unwrap();
        let tampered = raw.replace("apache-2.0", "mit");
        std::fs::write(&path, tampered).unwrap();

        let err = verify_license_acceptance(root, "Qwen/Qwen2.5-7B-Instruct", "rev123")
            .expect_err("tampered license record must be rejected");
        assert!(err.message.contains("hash mismatch"));
    }

    #[test]
    fn classifies_redistribution_policies_strictly() {
        assert_eq!(
            classify_redistribution_policy("apache-2.0", false),
            RedistributionPolicy::Allowed
        );
        assert_eq!(
            classify_redistribution_policy("MIT", false),
            RedistributionPolicy::Allowed
        );
        assert_eq!(
            classify_redistribution_policy("bsd-3-clause", false),
            RedistributionPolicy::Allowed
        );
        assert_eq!(
            classify_redistribution_policy("apache-2.0", true),
            RedistributionPolicy::Restricted
        );
        assert_eq!(
            classify_redistribution_policy("llama3", false),
            RedistributionPolicy::Restricted
        );
        assert_eq!(
            classify_redistribution_policy("gemma", false),
            RedistributionPolicy::Restricted
        );
        assert_eq!(
            classify_redistribution_policy("cc-by-nc-4.0", false),
            RedistributionPolicy::Restricted
        );
        assert_eq!(
            classify_redistribution_policy("other", false),
            RedistributionPolicy::Restricted
        );
        assert_eq!(
            classify_redistribution_policy("unknown", false),
            RedistributionPolicy::Unknown
        );
        assert_eq!(
            classify_redistribution_policy("", false),
            RedistributionPolicy::Unknown
        );
    }
}
