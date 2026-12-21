//! Local Model Store: manifest persistence, local GGUF import, and safe deletion.

use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::catalog::{classify_artifact_format, parse_gguf_quantization};
use crate::domain::downloads::{
    has_valid_gguf_magic, has_valid_safetensors_header, MANIFEST_SCHEMA_VERSION,
};
use crate::domain::{
    AppError, ArtifactFormat, ErrorCode, InstalledFileRecord, InstalledModelManifest,
    ModelProvenance,
};
use crate::security::safe_join;

const HASH_BUFFER_SIZE: usize = 64 * 1024;

/// Computes SHA-256 of a file using streaming 64 KiB reads and validates format-specific header.
pub fn compute_file_sha256_and_validate_format(
    path: &Path,
    format: ArtifactFormat,
) -> Result<(String, u64, bool), AppError> {
    let file = File::open(path).map_err(|e| AppError {
        code: ErrorCode::InvalidInput,
        message: format!("Unable to open model file: {e}"),
        retryable: false,
        details: None,
    })?;
    let mut reader = BufReader::with_capacity(HASH_BUFFER_SIZE, file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; HASH_BUFFER_SIZE];
    let mut total_bytes = 0u64;
    let mut header = Vec::with_capacity(16);

    loop {
        let n = reader.read(&mut buf).map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed while reading model file: {e}"),
            retryable: false,
            details: None,
        })?;
        if n == 0 {
            break;
        }
        if header.len() < 16 {
            let need = (16 - header.len()).min(n);
            header.extend_from_slice(&buf[..need]);
        }
        hasher.update(&buf[..n]);
        total_bytes = total_bytes.saturating_add(n as u64);
    }

    let digest = hasher.finalize();
    let hex = digest
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let valid_format = match format {
        ArtifactFormat::Gguf => has_valid_gguf_magic(&header),
        ArtifactFormat::Safetensors | ArtifactFormat::Mlx => has_valid_safetensors_header(&header),
        ArtifactFormat::Onnx => total_bytes > 0,
        ArtifactFormat::Other => total_bytes > 0,
    };
    Ok((hex, total_bytes, valid_format))
}

/// Computes SHA-256 of a file using streaming 64 KiB reads (never loads full model into RAM).
pub fn compute_file_sha256_and_check_gguf(path: &Path) -> Result<(String, u64, bool), AppError> {
    compute_file_sha256_and_validate_format(path, ArtifactFormat::Gguf)
}

/// Atomically writes a `manifest.json` inside `install_dir`.
pub fn write_manifest_atomic(
    install_dir: &Path,
    manifest: &InstalledModelManifest,
) -> Result<(), AppError> {
    std::fs::create_dir_all(install_dir).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Unable to create model directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let tmp_path = install_dir.join("manifest.json.tmp");
    let final_path = install_dir.join("manifest.json");
    let serialized = serde_json::to_string_pretty(manifest).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize model manifest.".to_string(),
        retryable: false,
        details: None,
    })?;

    std::fs::write(&tmp_path, serialized).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write temporary manifest: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp_path, &final_path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to commit manifest atomically: {e}"),
        retryable: false,
        details: None,
    })?;
    Ok(())
}

/// Lists all valid installed model manifests under `models_root`.
pub fn list_installed_models(models_root: &Path) -> Result<Vec<InstalledModelManifest>, AppError> {
    if !models_root.exists() {
        return Ok(Vec::new());
    }

    let mut manifests = Vec::new();
    collect_manifests(models_root, 0, &mut manifests);
    manifests.sort_by(|a, b| b.installed_at.cmp(&a.installed_at));
    Ok(manifests)
}

fn collect_manifests(dir: &Path, depth: usize, out: &mut Vec<InstalledModelManifest>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_manifests(&path, depth + 1, out);
        } else if path.file_name().and_then(|n| n.to_str()) == Some("manifest.json") {
            if let Ok(raw) = std::fs::read_to_string(&path) {
                if let Ok(manifest) = serde_json::from_str::<InstalledModelManifest>(&raw) {
                    out.push(manifest);
                }
            }
        }
    }
}

/// Imports an existing local GGUF file without copying or deleting the user's external file.
pub fn import_local_gguf(
    models_root: &Path,
    source_path: &str,
) -> Result<InstalledModelManifest, AppError> {
    let trimmed = source_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Source GGUF path cannot be empty."));
    }

    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err(AppError::invalid_input(
            "Specified GGUF file does not exist or is not a regular file.",
        ));
    }

    let format = classify_artifact_format(trimmed);
    if !matches!(
        format,
        ArtifactFormat::Gguf | ArtifactFormat::Safetensors | ArtifactFormat::Onnx
    ) {
        return Err(AppError::invalid_input(
            "Only .gguf, .safetensors, and .onnx model files can be imported.",
        ));
    }

    let canonical = path
        .canonicalize()
        .map_err(|_| AppError::invalid_input("Unable to canonicalize local model path."))?;

    let (sha256, size_bytes, valid_magic) =
        compute_file_sha256_and_validate_format(&canonical, format)?;
    if !valid_magic {
        return Err(AppError::invalid_input(format!(
            "Selected file does not have a valid {format:?} header."
        )));
    }

    let file_name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("local-model.gguf")
        .to_string();
    let quantization = if format == ArtifactFormat::Gguf {
        parse_gguf_quantization(&file_name)
    } else {
        None
    };
    let short_hash = &sha256[..12.min(sha256.len())];
    let id = format!("local-{short_hash}");
    let install_dir = safe_join(models_root, Path::new(&format!("local/{short_hash}")))?;

    let clean_canonical_str = canonical
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_string();

    let manifest = InstalledModelManifest {
        schema_version: MANIFEST_SCHEMA_VERSION,
        id,
        repo_id: format!("local/{file_name}"),
        commit_sha: "local".to_string(),
        group_id: file_name.clone(),
        format,
        quantization,
        provenance: ModelProvenance::Local,
        install_dir: install_dir.to_string_lossy().to_string(),
        files: vec![InstalledFileRecord {
            relative_path: file_name,
            local_path: clean_canonical_str,
            size_bytes,
            sha256,
            source_hash_verified: false,
        }],
        total_size_bytes: size_bytes,
        installed_at: utc_now_iso8601(),
        status: "installed".to_string(),
    };

    write_manifest_atomic(&install_dir, &manifest)?;
    Ok(manifest)
}

/// Deletes an installed model record.
/// - Requires explicit `confirm == true`.
/// - For Hugging Face managed installs, deletes the managed install directory inside `models_root`.
/// - For `local` imports, removes ONLY Tarkon's manifest entry and NEVER deletes the external file.
pub fn delete_installed_model(
    models_root: &Path,
    model_id: &str,
    confirm: bool,
) -> Result<bool, AppError> {
    if !confirm {
        return Err(AppError::invalid_input(
            "Model deletion requires explicit confirmation.",
        ));
    }

    let manifests = list_installed_models(models_root)?;
    let Some(target) = manifests.into_iter().find(|m| m.id == model_id) else {
        return Err(AppError {
            code: ErrorCode::NotFound,
            message: "Installed model was not found.".to_string(),
            retryable: false,
            details: None,
        });
    };

    let canonical_root = models_root
        .canonicalize()
        .map_err(|_| AppError::invalid_input("Models root directory does not exist."))?;
    let install_path = PathBuf::from(&target.install_dir);
    let canonical_install = install_path
        .canonicalize()
        .map_err(|_| AppError::invalid_input("Model install directory does not exist."))?;

    if !canonical_install.starts_with(&canonical_root) || canonical_install == canonical_root {
        return Err(AppError::invalid_input(
            "Refusing to delete a path outside the managed models directory.",
        ));
    }

    // Both HuggingFace managed installs and Local import manifests live under `canonical_install`
    // inside `models_root`; external local GGUF files live outside `models_root` and are never touched.
    std::fs::remove_dir_all(&canonical_install).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to delete model directory: {e}"),
        retryable: false,
        details: None,
    })?;

    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Minimal file that passes the GGUF magic check; it is not a loadable model.
    fn write_fake_gguf(path: &Path, payload: &[u8]) {
        let mut bytes = b"GGUF".to_vec();
        bytes.extend_from_slice(payload);
        std::fs::write(path, bytes).unwrap();
    }

    #[test]
    fn hashes_in_streaming_chunks_and_checks_the_format_header() {
        let dir = tempfile::tempdir().unwrap();
        let gguf = dir.path().join("big.gguf");
        // Larger than one 64 KiB read so the multi-chunk path is exercised.
        write_fake_gguf(&gguf, &vec![7u8; HASH_BUFFER_SIZE * 2 + 123]);

        let (sha256, size, valid) = compute_file_sha256_and_check_gguf(&gguf).unwrap();
        let expected = format!("{:x}", Sha256::digest(std::fs::read(&gguf).unwrap()));
        assert_eq!(sha256, expected);
        assert_eq!(size, (HASH_BUFFER_SIZE * 2 + 123 + 4) as u64);
        assert!(valid);

        let not_gguf = dir.path().join("renamed.gguf");
        std::fs::write(&not_gguf, b"PK\x03\x04 definitely a zip").unwrap();
        let (_, _, valid) = compute_file_sha256_and_check_gguf(&not_gguf).unwrap();
        assert!(!valid);

        let empty = dir.path().join("empty.onnx");
        std::fs::write(&empty, b"").unwrap();
        let (_, size, valid) =
            compute_file_sha256_and_validate_format(&empty, ArtifactFormat::Onnx).unwrap();
        assert_eq!(size, 0);
        assert!(!valid);

        let err = compute_file_sha256_and_check_gguf(&dir.path().join("missing.gguf"))
            .expect_err("missing file");
        assert_eq!(err.code, ErrorCode::InvalidInput);
    }

    #[test]
    fn imports_a_local_gguf_in_place_with_local_provenance() {
        let external = tempfile::tempdir().unwrap();
        let models_root = tempfile::tempdir().unwrap();
        let source = external.path().join("tiny-model.Q4_K_M.gguf");
        write_fake_gguf(&source, b"weights");

        let manifest =
            import_local_gguf(models_root.path(), &format!("  {}  ", source.display())).unwrap();

        assert_eq!(manifest.provenance, ModelProvenance::Local);
        assert_eq!(manifest.commit_sha, "local");
        assert_eq!(manifest.repo_id, "local/tiny-model.Q4_K_M.gguf");
        assert_eq!(manifest.format, ArtifactFormat::Gguf);
        assert_eq!(manifest.quantization.as_deref(), Some("Q4_K_M"));
        assert_eq!(manifest.total_size_bytes, 11);
        assert_eq!(manifest.files.len(), 1);
        // A local file was hashed locally; that is not a source-verified hash.
        assert!(!manifest.files[0].source_hash_verified);
        assert_eq!(
            manifest.id,
            format!("local-{}", &manifest.files[0].sha256[..12])
        );

        // The model is referenced where it lives, never copied into the managed store.
        assert!(source.is_file());
        let install_dir = PathBuf::from(&manifest.install_dir);
        assert!(install_dir.starts_with(models_root.path()));
        let stored: Vec<_> = std::fs::read_dir(&install_dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(stored, vec!["manifest.json".to_string()]);

        let listed = list_installed_models(models_root.path()).unwrap();
        assert_eq!(listed, vec![manifest]);
    }

    #[test]
    fn rejects_imports_that_are_missing_mislabelled_or_unsupported() {
        let dir = tempfile::tempdir().unwrap();
        let models_root = tempfile::tempdir().unwrap();

        let fake = dir.path().join("fake.gguf");
        std::fs::write(&fake, b"not a gguf header").unwrap();
        let script = dir.path().join("run.py");
        std::fs::write(&script, b"print('hi')").unwrap();

        for source in [
            String::new(),
            "   ".to_string(),
            dir.path().join("missing.gguf").display().to_string(),
            dir.path().display().to_string(),
            fake.display().to_string(),
            script.display().to_string(),
        ] {
            let err = import_local_gguf(models_root.path(), &source).expect_err(&source);
            assert_eq!(err.code, ErrorCode::InvalidInput, "{source}");
        }
        assert!(list_installed_models(models_root.path())
            .unwrap()
            .is_empty());
    }

    #[test]
    fn listing_skips_corrupt_manifests_and_tolerates_a_missing_root() {
        let dir = tempfile::tempdir().unwrap();
        assert!(list_installed_models(&dir.path().join("never-created"))
            .unwrap()
            .is_empty());

        let external = tempfile::tempdir().unwrap();
        let source = external.path().join("ok.gguf");
        write_fake_gguf(&source, b"ok");
        let manifest = import_local_gguf(dir.path(), &source.display().to_string()).unwrap();

        let broken = dir.path().join("hf").join("broken");
        std::fs::create_dir_all(&broken).unwrap();
        std::fs::write(broken.join("manifest.json"), b"{ truncated").unwrap();
        // A leftover temp file from an interrupted write is not a manifest.
        std::fs::write(broken.join("manifest.json.tmp"), b"{}").unwrap();

        let listed = list_installed_models(dir.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, manifest.id);
    }

    #[test]
    fn deleting_a_local_import_requires_confirmation_and_keeps_the_users_file() {
        let external = tempfile::tempdir().unwrap();
        let models_root = tempfile::tempdir().unwrap();
        let source = external.path().join("keep-me.gguf");
        write_fake_gguf(&source, b"precious");
        let manifest =
            import_local_gguf(models_root.path(), &source.display().to_string()).unwrap();

        let err = delete_installed_model(models_root.path(), &manifest.id, false)
            .expect_err("unconfirmed delete");
        assert_eq!(err.code, ErrorCode::InvalidInput);
        assert_eq!(list_installed_models(models_root.path()).unwrap().len(), 1);

        let err = delete_installed_model(models_root.path(), "no-such-model", true)
            .expect_err("unknown model");
        assert_eq!(err.code, ErrorCode::NotFound);

        assert!(delete_installed_model(models_root.path(), &manifest.id, true).unwrap());
        assert!(list_installed_models(models_root.path())
            .unwrap()
            .is_empty());
        assert!(!PathBuf::from(&manifest.install_dir).exists());
        assert!(
            source.is_file(),
            "external model file must never be deleted"
        );
    }

    #[test]
    fn refuses_to_delete_when_a_manifest_points_outside_the_models_root() {
        // Everything this test could ever delete lives inside `sandbox`: the models root is
        // nested two levels down so that even its parent directories are throwaway folders.
        let sandbox = tempfile::tempdir().unwrap();
        let models_root = sandbox.path().join("level1").join("level2").join("models");
        std::fs::create_dir_all(&models_root).unwrap();
        let outside = sandbox.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        let victim = outside.join("important.txt");
        std::fs::write(&victim, b"do not delete").unwrap();

        let source = sandbox.path().join("m.gguf");
        write_fake_gguf(&source, b"m");
        let mut manifest = import_local_gguf(&models_root, &source.display().to_string()).unwrap();
        let real_install_dir = PathBuf::from(&manifest.install_dir);

        for hostile in [
            outside.clone(),
            models_root.clone(),
            models_root.join("local").join(".."),
            models_root.join(".."),
        ] {
            manifest.install_dir = hostile.to_string_lossy().to_string();
            write_manifest_atomic(&real_install_dir, &manifest).unwrap();

            let err = delete_installed_model(&models_root, &manifest.id, true)
                .expect_err("hostile install_dir");
            assert_eq!(err.code, ErrorCode::InvalidInput, "{}", hostile.display());
            assert!(victim.is_file());
            assert!(real_install_dir.join("manifest.json").is_file());
        }
    }
}
