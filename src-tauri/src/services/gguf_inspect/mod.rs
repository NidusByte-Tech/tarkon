//! Real GGUF v2/v3 binary header & metadata inspector (pure Rust, streaming, bounded RAM).

use std::fs::File;
use std::io::{BufReader, Read, Seek};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::domain::compatibility::GgufArchitectureDims;
use crate::domain::downloads::GGUF_MAGIC_BYTES;
use crate::domain::{AppError, ArtifactFormat, ErrorCode, InstalledModelManifest};

const MAX_STRING_LEN: u64 = 128 * 1024;
const MAX_DISPLAY_ENTRIES: usize = 48;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufMetadataEntry {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GgufMetadataReport {
    pub file_path: String,
    pub file_size_bytes: u64,
    pub version: u32,
    pub tensor_count: u64,
    pub kv_count: u64,
    pub architecture: Option<String>,
    pub model_name: Option<String>,
    pub context_length: Option<u64>,
    pub embedding_length: Option<u64>,
    pub block_count: Option<u64>,
    #[serde(default)]
    pub head_count: Option<u64>,
    #[serde(default)]
    pub head_count_kv: Option<u64>,
    #[serde(default)]
    pub key_length: Option<u64>,
    #[serde(default)]
    pub value_length: Option<u64>,
    /// How the model makes one vector of a text: 1 mean, 2 first token, 3 last token, 4 rank.
    #[serde(default)]
    pub pooling_type: Option<u64>,
    pub quantization_version: Option<u64>,
    pub file_type: Option<u64>,
    pub chat_template_present: bool,
    pub entries: Vec<GgufMetadataEntry>,
}

impl GgufMetadataReport {
    /// The dimensions that decide how much memory the model needs.
    pub fn architecture_dims(&self) -> GgufArchitectureDims {
        GgufArchitectureDims {
            block_count: self.block_count.unwrap_or(32),
            head_count: self.head_count,
            head_count_kv: self.head_count_kv,
            key_length: self.key_length,
            value_length: self.value_length,
            embedding_length: self.embedding_length,
            native_context_length: self.context_length,
        }
    }
}

/// Only embedding models name a pooling type. Number 4 is for models that rank texts.
pub fn is_embedding_model(manifest: &InstalledModelManifest) -> bool {
    manifest.format == ArtifactFormat::Gguf
        && manifest
            .files
            .first()
            .and_then(|file| inspect_gguf_file(Path::new(&file.local_path)).ok())
            .and_then(|report| report.pooling_type)
            .is_some_and(|kind| (1..=3).contains(&kind))
}

fn io_err(context: &str, e: std::io::Error) -> AppError {
    AppError {
        code: ErrorCode::InvalidInput,
        message: format!("{context}: {e}"),
        retryable: false,
        details: None,
    }
}

/// Seeking inside the buffer is much faster for the long token lists than reading it again.
fn skip<R: Read + Seek>(r: &mut BufReader<R>, bytes: u64, what: &str) -> Result<(), AppError> {
    i64::try_from(bytes)
        .map_err(|_| AppError::invalid_input(format!("{what}: impossible length.")))
        .and_then(|bytes| r.seek_relative(bytes).map_err(|e| io_err(what, e)))
}

fn read_u32_le<R: Read>(r: &mut R) -> Result<u32, AppError> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b)
        .map_err(|e| io_err("Unexpected EOF reading GGUF u32", e))?;
    Ok(u32::from_le_bytes(b))
}

fn read_u64_le<R: Read>(r: &mut R) -> Result<u64, AppError> {
    let mut b = [0u8; 8];
    r.read_exact(&mut b)
        .map_err(|e| io_err("Unexpected EOF reading GGUF u64", e))?;
    Ok(u64::from_le_bytes(b))
}

fn read_gguf_string<R: Read + Seek>(r: &mut BufReader<R>) -> Result<String, AppError> {
    let len = read_u64_le(r)?;
    if len > MAX_STRING_LEN {
        skip(r, len, "Failed skipping oversized GGUF string")?;
        return Ok(format!("<string {len} bytes>"));
    }
    let mut buf = vec![0u8; len as usize];
    r.read_exact(&mut buf)
        .map_err(|e| io_err("Unexpected EOF reading GGUF string", e))?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn scalar_size(val_type: u32) -> Option<u64> {
    match val_type {
        0 | 1 | 7 => Some(1), // uint8, int8, bool
        2 | 3 => Some(2),     // uint16, int16
        4..=6 => Some(4),     // uint32, int32, float32
        10..=12 => Some(8),   // uint64, int64, float64
        _ => None,
    }
}

fn read_gguf_value<R: Read + Seek>(
    r: &mut BufReader<R>,
    val_type: u32,
) -> Result<(String, Option<u64>), AppError> {
    match val_type {
        0 => {
            let mut b = [0u8; 1];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((b[0].to_string(), Some(u64::from(b[0]))))
        }
        1 => {
            let mut b = [0u8; 1];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok(((b[0] as i8).to_string(), None))
        }
        2 => {
            let mut b = [0u8; 2];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            let v = u16::from_le_bytes(b);
            Ok((v.to_string(), Some(u64::from(v))))
        }
        3 => {
            let mut b = [0u8; 2];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((i16::from_le_bytes(b).to_string(), None))
        }
        4 => {
            let v = read_u32_le(r)?;
            Ok((v.to_string(), Some(u64::from(v))))
        }
        5 => {
            let mut b = [0u8; 4];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((i32::from_le_bytes(b).to_string(), None))
        }
        6 => {
            let mut b = [0u8; 4];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((format!("{:.4}", f32::from_le_bytes(b)), None))
        }
        7 => {
            let mut b = [0u8; 1];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok(((b[0] != 0).to_string(), None))
        }
        8 => {
            let s = read_gguf_string(r)?;
            let preview = if s.chars().count() > 140 {
                let truncated: String = s.chars().take(140).collect();
                format!("{truncated}…")
            } else {
                s
            };
            Ok((preview, None))
        }
        9 => {
            // Array: element_type (u32) + count (u64)
            let elem_type = read_u32_le(r)?;
            let count = read_u64_le(r)?;
            if let Some(sz) = scalar_size(elem_type) {
                let bytes = count.saturating_mul(sz);
                skip(r, bytes, "Failed skipping GGUF scalar array")?;
            } else if elem_type == 8 {
                for _ in 0..count {
                    let slen = read_u64_le(r)?;
                    skip(r, slen, "Failed skipping GGUF string array element")?;
                }
            } else {
                return Err(AppError::invalid_input(format!(
                    "Unsupported nested GGUF array element type {elem_type}."
                )));
            }
            Ok((format!("[array of {count} items]"), None))
        }
        10 => {
            let v = read_u64_le(r)?;
            Ok((v.to_string(), Some(v)))
        }
        11 => {
            let mut b = [0u8; 8];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((i64::from_le_bytes(b).to_string(), None))
        }
        12 => {
            let mut b = [0u8; 8];
            r.read_exact(&mut b).map_err(|e| io_err("EOF", e))?;
            Ok((format!("{:.4}", f64::from_le_bytes(b)), None))
        }
        other => Err(AppError::invalid_input(format!(
            "Unknown GGUF metadata value type {other}."
        ))),
    }
}

/// Inspects a real GGUF v2/v3 file header without loading tensor weights into memory.
pub fn inspect_gguf_file(path: &Path) -> Result<GgufMetadataReport, AppError> {
    let meta =
        std::fs::metadata(path).map_err(|e| io_err("Unable to read GGUF file metadata", e))?;
    let file = File::open(path).map_err(|e| io_err("Unable to open GGUF file", e))?;
    let mut reader = BufReader::new(file);

    let mut magic = [0u8; 4];
    reader
        .read_exact(&mut magic)
        .map_err(|e| io_err("File is too small to be a valid GGUF file", e))?;
    if magic != GGUF_MAGIC_BYTES {
        return Err(AppError::invalid_input(
            "File does not have a valid GGUF magic header.",
        ));
    }

    let version = read_u32_le(&mut reader)?;
    if !(2..=3).contains(&version) {
        return Err(AppError::invalid_input(format!(
            "Unsupported GGUF format version {version} (expected 2 or 3)."
        )));
    }

    let tensor_count = read_u64_le(&mut reader)?;
    let kv_count = read_u64_le(&mut reader)?;

    let mut architecture = None;
    let mut model_name = None;
    let mut context_length = None;
    let mut embedding_length = None;
    let mut block_count = None;
    let mut head_count = None;
    let mut head_count_kv = None;
    let mut key_length = None;
    let mut value_length = None;
    let mut pooling_type = None;
    let mut quantization_version = None;
    let mut file_type = None;
    let mut chat_template_present = false;
    let mut entries = Vec::new();

    let safe_kv_limit = kv_count.min(4096);
    for _ in 0..safe_kv_limit {
        let key = read_gguf_string(&mut reader)?;
        let val_type = read_u32_le(&mut reader)?;
        let (value_str, num_val) = read_gguf_value(&mut reader, val_type)?;

        if key == "general.architecture" {
            architecture = Some(value_str.clone());
        } else if key == "general.name" {
            model_name = Some(value_str.clone());
        } else if key == "general.quantization_version" {
            quantization_version = num_val;
        } else if key == "general.file_type" {
            file_type = num_val;
        } else if key == "tokenizer.chat_template" {
            chat_template_present = true;
        } else if key.ends_with(".context_length") && context_length.is_none() {
            context_length = num_val;
        } else if key.ends_with(".embedding_length") && embedding_length.is_none() {
            embedding_length = num_val;
        } else if key.ends_with(".block_count") && block_count.is_none() {
            block_count = num_val;
        } else if key.ends_with(".attention.head_count") && head_count.is_none() {
            head_count = num_val;
        } else if key.ends_with(".attention.head_count_kv") && head_count_kv.is_none() {
            head_count_kv = num_val;
        } else if key.ends_with(".attention.key_length") && key_length.is_none() {
            key_length = num_val;
        } else if key.ends_with(".attention.value_length") && value_length.is_none() {
            value_length = num_val;
        } else if key.ends_with(".pooling_type") && pooling_type.is_none() {
            pooling_type = num_val;
        }

        if entries.len() < MAX_DISPLAY_ENTRIES && !key.starts_with("tokenizer.ggml.tokens") {
            entries.push(GgufMetadataEntry {
                key,
                value: value_str,
            });
        }
    }

    Ok(GgufMetadataReport {
        file_path: path.to_string_lossy().to_string(),
        file_size_bytes: meta.len(),
        version,
        tensor_count,
        kv_count,
        architecture,
        model_name,
        context_length,
        embedding_length,
        block_count,
        head_count,
        head_count_kv,
        key_length,
        value_length,
        pooling_type,
        quantization_version,
        file_type,
        chat_template_present,
        entries,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push_str(buf: &mut Vec<u8>, s: &str) {
        buf.extend_from_slice(&(s.len() as u64).to_le_bytes());
        buf.extend_from_slice(s.as_bytes());
    }

    #[test]
    fn parses_real_gguf_v3_binary_header_and_metadata() {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes()); // version 3
        bytes.extend_from_slice(&128u64.to_le_bytes()); // tensor_count
        bytes.extend_from_slice(&6u64.to_le_bytes()); // kv_count

        // 1: general.architecture = "qwen2"
        push_str(&mut bytes, "general.architecture");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        push_str(&mut bytes, "qwen2");

        // 2: general.name = "Qwen2.5-7B-Instruct"
        push_str(&mut bytes, "general.name");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        push_str(&mut bytes, "Qwen2.5-7B-Instruct");

        // 3: qwen2.context_length = 32768 (u32)
        push_str(&mut bytes, "qwen2.context_length");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&32768u32.to_le_bytes());

        // A list that is longer than the read buffer, and a value behind it.
        push_str(&mut bytes, "tokenizer.ggml.tokens");
        bytes.extend_from_slice(&9u32.to_le_bytes());
        bytes.extend_from_slice(&8u32.to_le_bytes());
        bytes.extend_from_slice(&5000u64.to_le_bytes());
        for n in 0..5000 {
            push_str(&mut bytes, &format!("token {n}"));
        }
        push_str(&mut bytes, "qwen2.pooling_type");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&3u32.to_le_bytes());

        // 4: tokenizer.chat_template = "{% for m in messages %}..."
        push_str(&mut bytes, "tokenizer.chat_template");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        push_str(
            &mut bytes,
            "{% for m in messages %}{{ m.content }}{% endfor %}",
        );

        let tmp = std::env::temp_dir().join("nidusbyte-test-gguf-inspect.gguf");
        std::fs::write(&tmp, &bytes).expect("write temp gguf");

        let report = inspect_gguf_file(&tmp).expect("inspect gguf");
        let _ = std::fs::remove_file(&tmp);

        assert_eq!(report.version, 3);
        assert_eq!(report.tensor_count, 128);
        assert_eq!(report.kv_count, 6);
        assert_eq!(report.pooling_type, Some(3));
        assert_eq!(report.architecture.as_deref(), Some("qwen2"));
        assert_eq!(report.model_name.as_deref(), Some("Qwen2.5-7B-Instruct"));
        assert_eq!(report.context_length, Some(32768));
        assert!(report.chat_template_present);
        assert_eq!(report.entries.len(), 5);
    }
}
