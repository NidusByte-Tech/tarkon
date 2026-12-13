use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CatalogSort {
    Downloads,
    Likes,
    LastModified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ArtifactFormat {
    Gguf,
    Safetensors,
    Onnx,
    Mlx,
    Other,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchFilters {
    pub gguf_only: Option<bool>,
    pub format: Option<ArtifactFormat>,
    pub task: Option<String>,
    pub sort: Option<CatalogSort>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchRequest {
    pub query: Option<String>,
    pub filters: Option<CatalogSearchFilters>,
    pub cursor: Option<String>,
    pub force_refresh: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModelSummary {
    pub repo_id: String,
    pub author: Option<String>,
    pub model_name: String,
    pub pipeline_tag: Option<String>,
    pub license: Option<String>,
    pub downloads: Option<u64>,
    pub likes: Option<u64>,
    pub gated: bool,
    pub private: bool,
    pub last_modified: Option<String>,
    pub tags: Vec<String>,
    pub has_gguf: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchResponse {
    pub items: Vec<CatalogModelSummary>,
    pub next_cursor: Option<String>,
    pub cached_at: String,
    pub from_cache: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogArtifactFile {
    pub path: String,
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
    pub format: ArtifactFormat,
    pub quantization: Option<String>,
    pub shard_index: Option<u32>,
    pub shard_total: Option<u32>,
    pub installable_in_mvp: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModelDetails {
    pub summary: CatalogModelSummary,
    pub commit_sha: Option<String>,
    pub files: Vec<CatalogArtifactFile>,
    pub sanitized_card_excerpt: Option<String>,
    pub hub_url: String,
    pub cached_at: String,
    pub from_cache: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfTokenStatus {
    pub configured: bool,
}

/// Validates a Hugging Face `repo_id` (e.g. `org/model-name` or `model-name`) against path traversal or URL injection.
pub fn validate_repo_id(repo_id: &str) -> Result<String, String> {
    let trimmed = repo_id.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err("Repository ID must be between 1 and 200 characters.".to_string());
    }
    if trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('@')
        || trimmed.starts_with('/')
        || trimmed.ends_with('/')
    {
        return Err("Repository ID contains invalid path or URL characters.".to_string());
    }
    let parts: Vec<&str> = trimmed.split('/').collect();
    if parts.len() > 2 || parts.iter().any(|p| p.is_empty()) {
        return Err("Repository ID must be in `owner/model` or `model` format.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'))
    {
        return Err("Repository ID contains unsupported characters.".to_string());
    }
    Ok(trimmed.to_string())
}

/// Detects artifact file format from its path.
pub fn classify_artifact_format(path: &str) -> ArtifactFormat {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".gguf") {
        ArtifactFormat::Gguf
    } else if lower.ends_with(".safetensors") {
        ArtifactFormat::Safetensors
    } else if lower.ends_with(".onnx") || lower.ends_with(".onnx_data") {
        ArtifactFormat::Onnx
    } else {
        ArtifactFormat::Other
    }
}

/// Detects split shard info like `model-Q4_K_M-00001-of-00003.gguf` or `model-00001-of-00004.safetensors`.
pub fn parse_shard_info(path: &str) -> Option<(u32, u32)> {
    let lower = path.to_ascii_lowercase();
    let stem = lower
        .strip_suffix(".gguf")
        .or_else(|| lower.strip_suffix(".safetensors"))?;
    let of_pos = stem.rfind("-of-")?;
    let total_str = &stem[of_pos + 4..];
    let prefix = &stem[..of_pos];
    let idx_pos = prefix.rfind('-')?;
    let idx_str = &prefix[idx_pos + 1..];

    if idx_str.len() < 4 || total_str.len() < 4 {
        return None;
    }
    let index = idx_str.parse::<u32>().ok()?;
    let total = total_str.parse::<u32>().ok()?;
    if index >= 1 && total >= 2 && index <= total {
        Some((index, total))
    } else {
        None
    }
}

/// Detects split GGUF shard info like `model-Q4_K_M-00001-of-00003.gguf`.
pub fn parse_gguf_shard_info(path: &str) -> Option<(u32, u32)> {
    if !path.to_ascii_lowercase().ends_with(".gguf") {
        return None;
    }
    parse_shard_info(path)
}

/// Extracts common GGUF quantization tokens (e.g. `Q4_K_M`, `Q8_0`, `IQ4_XS`, `F16`, `BF16`) from a filename.
pub fn parse_gguf_quantization(path: &str) -> Option<String> {
    let filename = path.rsplit('/').next().unwrap_or(path);
    let upper = filename.to_ascii_uppercase();
    let stem = upper.strip_suffix(".GGUF").unwrap_or(&upper);

    for token in stem.split(['-', '.']) {
        if is_quantization_token(token) {
            return Some(token.to_string());
        }
    }
    None
}

fn is_quantization_token(token: &str) -> bool {
    if matches!(token, "F16" | "FP16" | "BF16" | "F32" | "FP32") {
        return true;
    }
    let bytes = token.as_bytes();
    // Q2_K, Q3_K_S, Q4_0, Q4_K_M, Q5_K_L, Q6_K, Q8_0
    if bytes.len() >= 3
        && bytes[0] == b'Q'
        && bytes[1].is_ascii_digit()
        && bytes[2] == b'_'
        && token
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
    {
        return true;
    }
    // IQ1_S, IQ2_XXS, IQ3_M, IQ4_XS, IQ4_NL
    if bytes.len() >= 4
        && token.starts_with("IQ")
        && bytes[2].is_ascii_digit()
        && bytes[3] == b'_'
        && token
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
    {
        return true;
    }
    false
}

/// Sanitizes untrusted model card Markdown/HTML:
/// - Strips `<script>`, `<iframe>`, `<object>`, `<embed>`, `<style>` blocks
/// - Strips raw HTML tags (including `<img>` to prevent automatic external image tracking)
/// - Neutralizes `javascript:` / `data:` URLs and Markdown image embeds `![alt](url)`
/// - Truncates to a safe display length
pub fn sanitize_model_card(raw: &str, max_chars: usize) -> String {
    let mut text = raw.to_string();

    for tag in ["script", "iframe", "object", "embed", "style"] {
        text = strip_html_block(&text, tag);
    }

    // Remove remaining HTML tags (also blocks <img>, <svg>, inline onerror=, etc.)
    let mut no_html = String::with_capacity(text.len());
    let mut in_tag = false;
    for ch in text.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => no_html.push(ch),
            _ => {}
        }
    }

    // Strip Markdown remote images ![alt](url) and neutralize javascript:/data: links
    let mut cleaned_lines = Vec::new();
    for line in no_html.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("![") && trimmed.contains("](") {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        let safe_line = if lower.contains("javascript:") || lower.contains("data:text/html") {
            trimmed
                .replace("javascript:", "")
                .replace("JAVASCRIPT:", "")
                .replace("data:text/html", "")
        } else {
            trimmed.to_string()
        };
        if !safe_line.is_empty() {
            cleaned_lines.push(safe_line);
        }
    }

    let joined = cleaned_lines.join("\n");
    if joined.chars().count() > max_chars {
        let truncated: String = joined.chars().take(max_chars).collect();
        format!("{truncated}...")
    } else {
        joined
    }
}

fn strip_html_block(input: &str, tag: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut result = String::with_capacity(input.len());
    let mut cursor = 0;

    while cursor < input.len() {
        if let Some(rel_start) = lower[cursor..].find(&open) {
            let start = cursor + rel_start;
            result.push_str(&input[cursor..start]);
            if let Some(rel_end) = lower[start..].find(&close) {
                cursor = start + rel_end + close.len();
            } else {
                break;
            }
        } else {
            result.push_str(&input[cursor..]);
            break;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_repo_id_and_rejects_traversal() {
        assert_eq!(
            validate_repo_id("bartowski/Qwen2.5-7B-Instruct-GGUF").unwrap(),
            "bartowski/Qwen2.5-7B-Instruct-GGUF"
        );
        assert!(validate_repo_id("../etc/passwd").is_err());
        assert!(validate_repo_id("org/model?token=123").is_err());
        assert!(validate_repo_id("a/b/c").is_err());
    }

    #[test]
    fn parses_gguf_quantization_and_shards() {
        assert_eq!(
            parse_gguf_quantization("Qwen2.5-7B-Instruct-Q4_K_M.gguf").as_deref(),
            Some("Q4_K_M")
        );
        assert_eq!(
            parse_gguf_quantization("sub/model-IQ4_XS-00001-of-00003.gguf").as_deref(),
            Some("IQ4_XS")
        );
        assert_eq!(
            parse_gguf_shard_info("sub/model-IQ4_XS-00001-of-00003.gguf"),
            Some((1, 3))
        );
        assert_eq!(parse_gguf_shard_info("single-Q4_K_M.gguf"), None);
    }

    #[test]
    fn sanitizes_malicious_model_card_markdown() {
        let dirty = "\
# Safe Title
<script>alert('xss')</script>
<iframe src='https://evil.example'></iframe>
<img src='https://tracker.example/pixel.png' onerror='alert(1)' />
![remote banner](https://evil.example/img.png)
[click](javascript:alert(1))
Normal model description.
";
        let clean = sanitize_model_card(dirty, 500);
        assert!(!clean.contains("<script"));
        assert!(!clean.contains("alert('xss')"));
        assert!(!clean.contains("iframe"));
        assert!(!clean.contains("tracker.example"));
        assert!(!clean.contains("remote banner"));
        assert!(!clean.to_ascii_lowercase().contains("javascript:"));
        assert!(clean.contains("Safe Title"));
        assert!(clean.contains("Normal model description."));
    }
}
