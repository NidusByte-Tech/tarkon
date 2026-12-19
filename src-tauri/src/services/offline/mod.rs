//! Verified Offline Export/Import Bundles.
//! - Exports selected model GGUF files + SHA-256 manifest + redistribution notice.
//! - NEVER exports tokens, chat transcripts, settings, or logs.
//! - Imports completely offline while strictly validating schema version, safe relative paths,
//!   GGUF magic header, expected size, and SHA-256 digests.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::downloads::MANIFEST_SCHEMA_VERSION;
use crate::domain::{
    AppError, ErrorCode, InstalledFileRecord, InstalledModelManifest, ModelProvenance,
};
use crate::security::safe_join;
use crate::services::licenses::{
    classify_model_license_policy, verify_offline_export_allowed, ModelLicensePolicy,
};
use crate::services::models::{
    compute_file_sha256_and_check_gguf, list_installed_models, write_manifest_atomic,
};

pub const BUNDLE_SCHEMA_VERSION: u32 = 1;
const BUNDLE_MANIFEST_NAME: &str = "bundle-manifest.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineBundleFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineBundleManifest {
    pub schema_version: u32,
    pub bundle_id: String,
    pub exported_at: String,
    pub source_platform: String,
    pub source_arch: String,
    pub repo_id: String,
    pub commit_sha: String,
    pub group_id: String,
    pub quantization: Option<String>,
    #[serde(default)]
    pub license_type: Option<String>,
    #[serde(default)]
    pub license_url: Option<String>,
    #[serde(default)]
    pub license_hash: Option<String>,
    #[serde(default)]
    pub license_policy: Option<ModelLicensePolicy>,
    pub files: Vec<OfflineBundleFileEntry>,
    pub redistribution_notice: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineExportResult {
    pub bundle_id: String,
    pub bundle_dir: String,
    pub total_bytes: u64,
    pub file_count: usize,
    pub redistribution_notice: String,
}

/// Exports an installed model into a self-contained, SHA-256 verified offline bundle directory.
/// Strictly blocks models whose license is unspecified (`unknown`), unverified for the installed
/// revision, gated, or redistribution-restricted.
pub fn export_offline_bundle(
    models_root: &Path,
    exports_root: &Path,
    app_data_root: &Path,
    model_id: &str,
    custom_target_dir: Option<&str>,
) -> Result<OfflineExportResult, AppError> {
    let manifests = list_installed_models(models_root)?;
    let model = manifests
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| AppError {
            code: ErrorCode::NotFound,
            message: "Selected model was not found in local library.".to_string(),
            retryable: false,
            details: None,
        })?;

    // Strict license & redistribution gate BEFORE creating directories or copying weights.
    let verified_license = verify_offline_export_allowed(app_data_root, &model)?;

    if model.files.is_empty() {
        return Err(AppError::invalid_input(
            "Selected model has no GGUF files to export.",
        ));
    }

    let bundle_id = format!(
        "bundle-{}-{}",
        model.id.replace(['/', '\\'], "_"),
        model.commit_sha.chars().take(8).collect::<String>()
    );

    let bundle_dir = match custom_target_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(dir) => {
            if dir.contains("..") {
                return Err(AppError::invalid_input(
                    "Export target directory cannot contain parent traversal segments.",
                ));
            }
            PathBuf::from(dir).join(&bundle_id)
        }
        None => safe_join(exports_root, Path::new(&bundle_id))?,
    };

    let files_dir = bundle_dir.join("files");
    std::fs::create_dir_all(&files_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Unable to create offline bundle directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let mut entries = Vec::new();
    let mut total_bytes = 0u64;

    for file in &model.files {
        let src = Path::new(&file.local_path);
        if !src.is_file() {
            return Err(AppError::invalid_input(format!(
                "Model file '{}' is missing from disk.",
                file.relative_path
            )));
        }

        let dest = safe_join(&files_dir, Path::new(&file.relative_path))?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Unable to create bundle subdirectory: {e}"),
                retryable: false,
                details: None,
            })?;
        }

        std::fs::copy(src, &dest).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to copy model file into offline bundle: {e}"),
            retryable: false,
            details: None,
        })?;

        let (sha256, actual_size, valid_magic) = compute_file_sha256_and_check_gguf(&dest)?;
        if !valid_magic {
            let _ = std::fs::remove_dir_all(&bundle_dir);
            return Err(AppError::invalid_input(
                "Export aborted: model file failed GGUF header verification.",
            ));
        }

        total_bytes = total_bytes.saturating_add(actual_size);
        entries.push(OfflineBundleFileEntry {
            relative_path: file.relative_path.clone(),
            size_bytes: actual_size,
            sha256,
        });
    }

    let license_policy = classify_model_license_policy(
        &verified_license.license_type,
        &verified_license.license_url,
        &verified_license.model_revision,
        verified_license.license_text_sha256.clone(),
        verified_license.gated,
    );

    // Populate `legal/` inside the offline bundle with model license notice, attribution,
    // and any upstream legal documents present in the installed model directory.
    let legal_dir = bundle_dir.join("legal");
    std::fs::create_dir_all(&legal_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Unable to create offline bundle legal directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let model_license_txt = format!(
        "Model Repository: {}\nPublisher: {}\nRevision: {}\nLicense ID: {}\nLicense URL: {}\nLicense Hash (SHA-256): {}\nAccepted At (UTC): {}\nAttribution Required: {}\nShareAlike Required: {}\nAcceptable Use Policy Required: {}\n\nNotice: Model weights remain governed exclusively by their upstream license.\nHugging Face Hub license tags are informational and do not independently warrant upstream ownership.\n",
        model.repo_id,
        verified_license.publisher.as_deref().unwrap_or("Unknown"),
        verified_license.model_revision,
        verified_license.license_type,
        verified_license.license_url,
        verified_license.license_hash,
        verified_license.accepted_at,
        license_policy.attribution_required,
        license_policy.share_alike_required,
        license_policy.acceptable_use_policy_required,
    );
    std::fs::write(legal_dir.join("MODEL_LICENSE.txt"), model_license_txt).map_err(|e| {
        AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to write legal/MODEL_LICENSE.txt: {e}"),
            retryable: false,
            details: None,
        }
    })?;

    let attribution_md = format!(
        "# Model Attribution & Provenance\n\n- **Model ID:** `{}`\n- **Publisher:** `{}`\n- **Revision:** `{}`\n- **Declared License:** `{}`\n- **Upstream URL:** {}\n\n> This bundle was exported by Tarkon (by NidusByte) for verified offline transfer. Tarkon's Apache-2.0 license applies only to the Tarkon application and never to AI model weights.\n",
        model.repo_id,
        verified_license.publisher.as_deref().unwrap_or("Unknown"),
        verified_license.model_revision,
        verified_license.license_type,
        verified_license.license_url,
    );
    std::fs::write(legal_dir.join("ATTRIBUTION.md"), attribution_md).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write legal/ATTRIBUTION.md: {e}"),
        retryable: false,
        details: None,
    })?;

    // Copy any upstream legal/card files present in the model's install directory.
    let install_root = Path::new(&model.install_dir);
    if let Ok(entries_iter) = std::fs::read_dir(install_root) {
        for ent in entries_iter.flatten() {
            let path = ent.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let upper = name.to_ascii_uppercase();
            if upper.starts_with("LICENSE")
                || upper.starts_with("NOTICE")
                || upper == "README.MD"
                || upper == "MODEL_CARD.MD"
                || upper.contains("USE_POLICY")
                || upper.contains("ACCEPTABLE_USE")
            {
                let dest_name = if upper == "README.MD" {
                    "MODEL_CARD.md"
                } else {
                    name
                };
                let _ = std::fs::copy(&path, legal_dir.join(dest_name));
            }
        }
    }

    let redistribution_notice = format!(
        "Model weights remain governed by their original upstream license ({} — {}). See legal/MODEL_LICENSE.txt and legal/ATTRIBUTION.md before sharing this bundle outside your own devices.",
        verified_license.license_type, verified_license.license_url
    );

    let manifest = OfflineBundleManifest {
        schema_version: BUNDLE_SCHEMA_VERSION,
        bundle_id: bundle_id.clone(),
        exported_at: utc_now_iso8601(),
        source_platform: std::env::consts::OS.to_string(),
        source_arch: std::env::consts::ARCH.to_string(),
        repo_id: model.repo_id,
        commit_sha: model.commit_sha,
        group_id: model.group_id,
        quantization: model.quantization,
        license_type: Some(verified_license.license_type),
        license_url: Some(verified_license.license_url),
        license_hash: Some(verified_license.license_hash),
        license_policy: Some(license_policy),
        files: entries,
        redistribution_notice: redistribution_notice.clone(),
    };

    let manifest_tmp = bundle_dir.join("bundle-manifest.json.tmp");
    let manifest_final = bundle_dir.join(BUNDLE_MANIFEST_NAME);
    let serialized = serde_json::to_string_pretty(&manifest).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize offline bundle manifest.".to_string(),
        retryable: false,
        details: None,
    })?;
    std::fs::write(&manifest_tmp, serialized).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write bundle manifest: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&manifest_tmp, &manifest_final).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to finalize bundle manifest: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(OfflineExportResult {
        bundle_id,
        bundle_dir: bundle_dir.to_string_lossy().to_string(),
        total_bytes,
        file_count: manifest.files.len(),
        redistribution_notice,
    })
}

/// Imports a verified offline bundle completely offline.
/// Rejects path traversal attacks, unknown schema versions, invalid GGUF headers, size mismatches,
/// and SHA-256 hash mismatches.
pub fn import_offline_bundle(
    models_root: &Path,
    bundle_dir_str: &str,
) -> Result<InstalledModelManifest, AppError> {
    let trimmed = bundle_dir_str.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input(
            "Offline bundle directory path cannot be empty.",
        ));
    }

    let bundle_dir = PathBuf::from(trimmed);
    let manifest_path = bundle_dir.join(BUNDLE_MANIFEST_NAME);
    if !manifest_path.is_file() {
        return Err(AppError::invalid_input(
            "Selected directory does not contain a valid bundle-manifest.json.",
        ));
    }

    let raw = std::fs::read_to_string(&manifest_path).map_err(|e| AppError {
        code: ErrorCode::InvalidInput,
        message: format!("Unable to read bundle manifest: {e}"),
        retryable: false,
        details: None,
    })?;
    let bundle: OfflineBundleManifest = serde_json::from_str(&raw).map_err(|_| {
        AppError::invalid_input("Offline bundle manifest is malformed or unreadable.")
    })?;

    if bundle.schema_version != BUNDLE_SCHEMA_VERSION {
        return Err(AppError::invalid_input(format!(
            "Unsupported offline bundle schema version: {}.",
            bundle.schema_version
        )));
    }
    if bundle.files.is_empty() {
        return Err(AppError::invalid_input(
            "Offline bundle manifest lists no model files.",
        ));
    }
    if bundle.commit_sha.contains("..")
        || bundle.commit_sha.contains('/')
        || bundle.commit_sha.contains('\\')
    {
        return Err(AppError::invalid_input(
            "Offline bundle contains an invalid commit SHA.",
        ));
    }

    let files_src_root = bundle_dir.join("files");
    let safe_repo = bundle.repo_id.replace(['/', '\\', ':'], "__");
    if safe_repo.contains("..") {
        return Err(AppError::invalid_input(
            "Offline bundle contains an unsafe repository identifier.",
        ));
    }

    let install_dir = safe_join(
        models_root,
        Path::new(&format!("offline__{safe_repo}/{}", bundle.commit_sha)),
    )?;
    std::fs::create_dir_all(&install_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to create target model directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let mut installed_files = Vec::new();
    let mut total_size = 0u64;

    for entry in &bundle.files {
        // Strict path traversal guard on both source and destination!
        let src_path = match safe_join(&files_src_root, Path::new(&entry.relative_path)) {
            Ok(p) => p,
            Err(err) => {
                let _ = std::fs::remove_dir_all(&install_dir);
                return Err(err);
            }
        };
        let dest_path = match safe_join(&install_dir, Path::new(&entry.relative_path)) {
            Ok(p) => p,
            Err(err) => {
                let _ = std::fs::remove_dir_all(&install_dir);
                return Err(err);
            }
        };

        if !src_path.is_file() {
            let _ = std::fs::remove_dir_all(&install_dir);
            return Err(AppError::invalid_input(format!(
                "Bundle file '{}' is missing.",
                entry.relative_path
            )));
        }

        let (actual_sha, actual_size, valid_magic) = compute_file_sha256_and_check_gguf(&src_path)?;
        if !valid_magic {
            let _ = std::fs::remove_dir_all(&install_dir);
            return Err(AppError::invalid_input(format!(
                "Bundle file '{}' failed GGUF magic header check.",
                entry.relative_path
            )));
        }
        if actual_size != entry.size_bytes {
            let _ = std::fs::remove_dir_all(&install_dir);
            return Err(AppError::invalid_input(format!(
                "Bundle file '{}' size mismatch (expected {}, got {}).",
                entry.relative_path, entry.size_bytes, actual_size
            )));
        }
        if !actual_sha.eq_ignore_ascii_case(&entry.sha256) {
            let _ = std::fs::remove_dir_all(&install_dir);
            return Err(AppError::invalid_input(format!(
                "Bundle file '{}' failed SHA-256 integrity verification; tampered bundle rejected.",
                entry.relative_path
            )));
        }

        if let Some(parent) = dest_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to create destination subdirectory: {e}"),
                retryable: false,
                details: None,
            })?;
        }
        std::fs::copy(&src_path, &dest_path).map_err(|e| {
            let _ = std::fs::remove_dir_all(&install_dir);
            AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to install verified bundle file: {e}"),
                retryable: false,
                details: None,
            }
        })?;

        total_size = total_size.saturating_add(actual_size);
        installed_files.push(InstalledFileRecord {
            relative_path: entry.relative_path.clone(),
            local_path: dest_path.to_string_lossy().to_string(),
            size_bytes: actual_size,
            sha256: actual_sha,
            source_hash_verified: true,
        });
    }

    let inferred_format = installed_files
        .first()
        .map(|f| crate::domain::catalog::classify_artifact_format(&f.relative_path))
        .unwrap_or(crate::domain::ArtifactFormat::Gguf);

    let manifest = InstalledModelManifest {
        schema_version: MANIFEST_SCHEMA_VERSION,
        id: format!(
            "offline-{}-{}",
            safe_repo,
            bundle.commit_sha.chars().take(12).collect::<String>()
        ),
        repo_id: bundle.repo_id,
        commit_sha: bundle.commit_sha,
        group_id: bundle.group_id,
        format: inferred_format,
        quantization: bundle.quantization,
        provenance: ModelProvenance::Local,
        install_dir: install_dir.to_string_lossy().to_string(),
        files: installed_files,
        total_size_bytes: total_size,
        installed_at: utc_now_iso8601(),
        status: "installed".to_string(),
    };

    write_manifest_atomic(&install_dir, &manifest)?;
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::licenses::{record_license_acceptance, RecordLicenseAcceptanceInput};
    use crate::services::models::import_local_gguf;

    fn accept_license(
        app_data_root: &Path,
        model: &InstalledModelManifest,
        license_type: &str,
        gated: bool,
    ) {
        record_license_acceptance(
            app_data_root,
            RecordLicenseAcceptanceInput {
                model_id: model.repo_id.clone(),
                publisher: Some("test-org".to_string()),
                model_revision: model.commit_sha.clone(),
                license_type: license_type.to_string(),
                license_url: format!("https://huggingface.co/{}", model.repo_id),
                license_text: None,
                gated,
            },
        )
        .unwrap();
    }

    #[test]
    fn exports_and_imports_offline_bundle_completely_offline() {
        let tmp = tempfile::tempdir().unwrap();
        let app_data = tmp.path().join("app_data");
        let src_models = tmp.path().join("src_models");
        let exports = tmp.path().join("exports");
        let dst_models = tmp.path().join("dst_models");
        std::fs::create_dir_all(&src_models).unwrap();
        std::fs::create_dir_all(&dst_models).unwrap();

        let gguf = tmp.path().join("tiny-Q4_K_M.gguf");
        std::fs::write(&gguf, [b"GGUF".as_slice(), &[11u8; 508]].concat()).unwrap();
        let imported = import_local_gguf(&src_models, gguf.to_str().unwrap()).unwrap();
        accept_license(&app_data, &imported, "apache-2.0", false);

        let exported = export_offline_bundle(&src_models, &exports, &app_data, &imported.id, None)
            .expect("export with permissive accepted license should succeed");
        assert_eq!(exported.file_count, 1);

        let manifest_raw =
            std::fs::read_to_string(PathBuf::from(&exported.bundle_dir).join(BUNDLE_MANIFEST_NAME))
                .unwrap();
        let manifest: OfflineBundleManifest = serde_json::from_str(&manifest_raw).unwrap();
        assert_eq!(manifest.license_type.as_deref(), Some("apache-2.0"));
        assert!(manifest.license_hash.is_some());
        assert!(manifest.license_policy.is_some());
        assert!(PathBuf::from(&exported.bundle_dir)
            .join("legal")
            .join("MODEL_LICENSE.txt")
            .is_file());
        assert!(PathBuf::from(&exported.bundle_dir)
            .join("legal")
            .join("ATTRIBUTION.md")
            .is_file());

        let restored = import_offline_bundle(&dst_models, &exported.bundle_dir)
            .expect("offline import should succeed");
        assert_eq!(restored.files.len(), 1);
        assert!(restored.files[0].source_hash_verified);
        assert_eq!(list_installed_models(&dst_models).unwrap().len(), 1);
    }

    #[test]
    fn blocks_offline_export_for_unknown_or_restricted_or_gated_licenses() {
        let tmp = tempfile::tempdir().unwrap();
        let app_data = tmp.path().join("app_data");
        let src_models = tmp.path().join("src_models");
        let exports = tmp.path().join("exports");
        std::fs::create_dir_all(&src_models).unwrap();

        let gguf = tmp.path().join("restricted-Q4_K_M.gguf");
        std::fs::write(&gguf, [b"GGUF".as_slice(), &[33u8; 252]].concat()).unwrap();
        let imported = import_local_gguf(&src_models, gguf.to_str().unwrap()).unwrap();

        // 1. Missing / unknown license -> blocked
        let err_unknown =
            export_offline_bundle(&src_models, &exports, &app_data, &imported.id, None)
                .expect_err("model with unknown/missing license must be blocked");
        assert_eq!(err_unknown.code, ErrorCode::InvalidInput);
        assert!(err_unknown.message.contains("Offline export blocked"));

        // 2. Restricted license (llama3) -> blocked
        accept_license(&app_data, &imported, "llama3", false);
        let err_restricted =
            export_offline_bundle(&src_models, &exports, &app_data, &imported.id, None)
                .expect_err("model with restricted license must be blocked");
        assert_eq!(err_restricted.code, ErrorCode::InvalidInput);
        assert!(err_restricted.message.contains("restricted"));

        // 3. Gated model even with apache-2.0 -> blocked
        let app_data_gated = tmp.path().join("app_data_gated");
        accept_license(&app_data_gated, &imported, "apache-2.0", true);
        let err_gated =
            export_offline_bundle(&src_models, &exports, &app_data_gated, &imported.id, None)
                .expect_err("gated model must be blocked from offline export");
        assert_eq!(err_gated.code, ErrorCode::InvalidInput);
        assert!(err_gated.message.contains("gated"));
    }

    #[test]
    fn rejects_tampered_sha256_bundle() {
        let tmp = tempfile::tempdir().unwrap();
        let app_data = tmp.path().join("app_data");
        let src_models = tmp.path().join("src_models");
        let exports = tmp.path().join("exports");
        let dst_models = tmp.path().join("dst_models");
        std::fs::create_dir_all(&src_models).unwrap();
        std::fs::create_dir_all(&dst_models).unwrap();

        let gguf = tmp.path().join("tamper-Q4_K_M.gguf");
        std::fs::write(&gguf, [b"GGUF".as_slice(), &[22u8; 252]].concat()).unwrap();
        let imported = import_local_gguf(&src_models, gguf.to_str().unwrap()).unwrap();
        accept_license(&app_data, &imported, "mit", false);
        let exported =
            export_offline_bundle(&src_models, &exports, &app_data, &imported.id, None).unwrap();

        // Tamper 1 byte inside the exported GGUF file.
        let exported_file = PathBuf::from(&exported.bundle_dir)
            .join("files")
            .join("tamper-Q4_K_M.gguf");
        let mut bytes = std::fs::read(&exported_file).unwrap();
        bytes[10] ^= 0xFF;
        std::fs::write(&exported_file, bytes).unwrap();

        let err = import_offline_bundle(&dst_models, &exported.bundle_dir)
            .expect_err("tampered bundle must be rejected");
        assert_eq!(err.code, ErrorCode::InvalidInput);
        assert!(list_installed_models(&dst_models).unwrap().is_empty());
    }

    #[test]
    fn rejects_path_traversal_attack_in_bundle_manifest() {
        let tmp = tempfile::tempdir().unwrap();
        let bundle_dir = tmp.path().join("malicious_bundle");
        let dst_models = tmp.path().join("dst_models");
        std::fs::create_dir_all(bundle_dir.join("files")).unwrap();
        std::fs::create_dir_all(&dst_models).unwrap();

        let evil_manifest = OfflineBundleManifest {
            schema_version: BUNDLE_SCHEMA_VERSION,
            bundle_id: "evil".to_string(),
            exported_at: utc_now_iso8601(),
            source_platform: "linux".to_string(),
            source_arch: "x86_64".to_string(),
            repo_id: "org/model".to_string(),
            commit_sha: "abc123".to_string(),
            group_id: "evil.gguf".to_string(),
            quantization: None,
            license_type: None,
            license_url: None,
            license_hash: None,
            license_policy: None,
            files: vec![OfflineBundleFileEntry {
                relative_path: "../../escape.gguf".to_string(),
                size_bytes: 16,
                sha256: "deadbeef".to_string(),
            }],
            redistribution_notice: String::new(),
        };
        std::fs::write(
            bundle_dir.join(BUNDLE_MANIFEST_NAME),
            serde_json::to_string(&evil_manifest).unwrap(),
        )
        .unwrap();

        let err = import_offline_bundle(&dst_models, bundle_dir.to_str().unwrap())
            .expect_err("path traversal bundle must be rejected");
        assert_eq!(err.code, ErrorCode::InvalidInput);
    }
}
