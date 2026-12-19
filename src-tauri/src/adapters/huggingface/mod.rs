//! Official Hugging Face Hub API client.
//! - Uses only official Hub API endpoints (no HTML scraping).
//! - Never forwards Authorization headers to untrusted redirect hosts.
//! - Distinguishes 401 (AuthRequired), 403 (GatedAccessRequired), and 429 (RateLimited).

use std::time::Duration;

use reqwest::header::{HeaderMap, AUTHORIZATION, LINK, LOCATION, RETRY_AFTER, USER_AGENT};
use reqwest::{Client, Response, StatusCode};
use serde::Deserialize;
use url::Url;

use crate::adapters::platform::utc_now_iso8601;
use crate::domain::catalog::{
    classify_artifact_format, parse_gguf_quantization, parse_shard_info, sanitize_model_card,
    validate_repo_id,
};
use crate::domain::{
    AppError, ArtifactFormat, CatalogArtifactFile, CatalogModelDetails, CatalogModelSummary,
    CatalogSearchRequest, CatalogSearchResponse, CatalogSort, ErrorCode,
};

pub const DEFAULT_HF_BASE_URL: &str = "https://huggingface.co";
const MAX_REDIRECTS: usize = 5;
const MAX_RATE_LIMIT_RETRIES: usize = 2;
const MAX_CARD_EXCERPT_CHARS: usize = 1200;

#[derive(Debug, Clone)]
pub struct HuggingFaceClient {
    base_url: Url,
    http: Client,
    retry_base_delay_ms: u64,
}

#[derive(Debug, Deserialize)]
struct HfModelApiItem {
    id: Option<String>,
    #[serde(rename = "modelId")]
    model_id: Option<String>,
    author: Option<String>,
    sha: Option<String>,
    pipeline_tag: Option<String>,
    downloads: Option<u64>,
    likes: Option<u64>,
    #[serde(default)]
    gated: serde_json::Value,
    #[serde(default)]
    private: bool,
    #[serde(rename = "lastModified")]
    last_modified: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(rename = "cardData")]
    card_data: Option<serde_json::Value>,
    #[serde(default)]
    siblings: Vec<HfSiblingItem>,
}

#[derive(Debug, Clone, Deserialize)]
struct HfSiblingItem {
    rfilename: String,
    size: Option<u64>,
    lfs: Option<HfLfsInfo>,
}

#[derive(Debug, Clone, Deserialize)]
struct HfLfsInfo {
    oid: Option<String>,
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct HfTreeItem {
    #[serde(rename = "type")]
    item_type: Option<String>,
    path: String,
    size: Option<u64>,
    lfs: Option<HfLfsInfo>,
}

impl HuggingFaceClient {
    pub fn new(base_url: &str) -> Result<Self, AppError> {
        let parsed = Url::parse(base_url)
            .map_err(|_| AppError::invalid_input("Invalid Hugging Face base URL configuration."))?;
        let http = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| AppError {
                code: ErrorCode::InternalError,
                message: "Failed to initialize HTTP client.".to_string(),
                retryable: false,
                details: None,
            })?;

        Ok(Self {
            base_url: parsed,
            http,
            retry_base_delay_ms: 500,
        })
    }

    pub fn with_retry_delay_ms(mut self, delay_ms: u64) -> Self {
        self.retry_base_delay_ms = delay_ms;
        self
    }

    fn is_trusted_auth_host(&self, target: &Url) -> bool {
        let same_origin = target.host_str() == self.base_url.host_str()
            && target.port_or_known_default() == self.base_url.port_or_known_default();
        if same_origin {
            return true;
        }
        matches!(target.host_str(), Some("huggingface.co")) && target.scheme() == "https"
    }

    /// Sends a GET request following up to `MAX_REDIRECTS` redirects while stripping
    /// `Authorization` whenever redirected to an untrusted host.
    async fn get_with_safe_redirects(
        &self,
        initial_url: Url,
        token: Option<&str>,
    ) -> Result<Response, AppError> {
        let mut attempt = 0;

        loop {
            let mut current_url = initial_url.clone();
            let mut redirect_count = 0;

            let response = loop {
                let mut req = self
                    .http
                    .get(current_url.clone())
                    .header(USER_AGENT, format!("Tarkon/{}", env!("CARGO_PKG_VERSION")));

                if let Some(secret) = token {
                    if self.is_trusted_auth_host(&current_url) {
                        req = req.header(AUTHORIZATION, format!("Bearer {secret}"));
                    }
                }

                let resp = req.send().await.map_err(|e| AppError {
                    code: ErrorCode::NetworkError,
                    message: "Unable to reach Hugging Face Hub.".to_string(),
                    retryable: true,
                    details: Some(if e.is_timeout() {
                        "Request timed out.".to_string()
                    } else {
                        "Network connection failed.".to_string()
                    }),
                })?;

                if resp.status().is_redirection() {
                    if redirect_count >= MAX_REDIRECTS {
                        return Err(AppError {
                            code: ErrorCode::NetworkError,
                            message: "Too many redirects from Hugging Face Hub.".to_string(),
                            retryable: false,
                            details: None,
                        });
                    }
                    let Some(loc) = resp.headers().get(LOCATION).and_then(|v| v.to_str().ok())
                    else {
                        break resp;
                    };
                    let next_url = current_url.join(loc).map_err(|_| AppError {
                        code: ErrorCode::NetworkError,
                        message: "Received invalid redirect URL.".to_string(),
                        retryable: false,
                        details: None,
                    })?;
                    current_url = next_url;
                    redirect_count += 1;
                    continue;
                }

                break resp;
            };

            if response.status() == StatusCode::TOO_MANY_REQUESTS
                && attempt < MAX_RATE_LIMIT_RETRIES
            {
                let delay_ms = parse_retry_after_ms(response.headers())
                    .unwrap_or_else(|| self.retry_base_delay_ms * (1u64 << attempt))
                    .min(5_000);
                tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                attempt += 1;
                continue;
            }

            return map_http_status(response).await;
        }
    }

    pub async fn search_models(
        &self,
        request: &CatalogSearchRequest,
        token: Option<&str>,
    ) -> Result<CatalogSearchResponse, AppError> {
        let url = if let Some(cursor) = request.cursor.as_deref().filter(|c| !c.trim().is_empty()) {
            let parsed = Url::parse(cursor)
                .map_err(|_| AppError::invalid_input("Invalid pagination cursor URL."))?;
            if !self.is_trusted_auth_host(&parsed) {
                return Err(AppError::invalid_input(
                    "Pagination cursor must point to Hugging Face Hub.",
                ));
            }
            parsed
        } else {
            let mut url = self
                .base_url
                .join("/api/models")
                .map_err(|_| AppError::invalid_input("Failed to build models search URL."))?;
            let filters = request.filters.clone().unwrap_or_default();
            let gguf_only = filters.gguf_only.unwrap_or(true);
            let limit = filters.limit.unwrap_or(20).clamp(1, 50);
            let sort = match filters.sort.unwrap_or(CatalogSort::Downloads) {
                CatalogSort::Downloads => "downloads",
                CatalogSort::Likes => "likes",
                CatalogSort::LastModified => "lastModified",
            };

            {
                let mut pairs = url.query_pairs_mut();
                if let Some(q) = request
                    .query
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    pairs.append_pair("search", q);
                }
                if let Some(fmt) = filters.format {
                    match fmt {
                        ArtifactFormat::Gguf => {
                            pairs.append_pair("filter", "gguf");
                        }
                        ArtifactFormat::Safetensors => {
                            pairs.append_pair("filter", "safetensors");
                        }
                        ArtifactFormat::Onnx => {
                            pairs.append_pair("filter", "onnx");
                        }
                        ArtifactFormat::Mlx => {
                            pairs.append_pair("filter", "mlx");
                        }
                        ArtifactFormat::Other => {}
                    }
                } else if gguf_only {
                    pairs.append_pair("filter", "gguf");
                }
                if let Some(task) = filters
                    .task
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    pairs.append_pair("pipeline_tag", task);
                }
                pairs.append_pair("sort", sort);
                pairs.append_pair("direction", "-1");
                pairs.append_pair("limit", &limit.to_string());
            }
            url
        };

        let response = self.get_with_safe_redirects(url, token).await?;
        let next_cursor = parse_next_link_header(response.headers());
        let raw_items: Vec<HfModelApiItem> = response.json().await.map_err(|_| AppError {
            code: ErrorCode::NetworkError,
            message: "Unexpected response format from Hugging Face Hub.".to_string(),
            retryable: true,
            details: None,
        })?;

        let items = raw_items.into_iter().filter_map(to_model_summary).collect();

        Ok(CatalogSearchResponse {
            items,
            next_cursor,
            cached_at: utc_now_iso8601(),
            from_cache: false,
        })
    }

    pub async fn get_model_details(
        &self,
        repo_id: &str,
        revision: Option<&str>,
        token: Option<&str>,
    ) -> Result<CatalogModelDetails, AppError> {
        let valid_repo = validate_repo_id(repo_id).map_err(AppError::invalid_input)?;
        let rev = revision
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("main");
        if rev.contains("..") || rev.contains('/') || rev.contains('\\') {
            return Err(AppError::invalid_input("Invalid revision identifier."));
        }

        let info_url = self
            .base_url
            .join(&format!("/api/models/{valid_repo}"))
            .map_err(|_| AppError::invalid_input("Failed to build model details URL."))?;
        let info_resp = self.get_with_safe_redirects(info_url, token).await?;
        let raw: HfModelApiItem = info_resp.json().await.map_err(|_| AppError {
            code: ErrorCode::NetworkError,
            message: "Unexpected model details response from Hugging Face Hub.".to_string(),
            retryable: true,
            details: None,
        })?;

        let commit_sha = raw.sha.clone();
        let siblings = raw.siblings.clone();
        let summary = to_model_summary(raw).ok_or_else(|| AppError {
            code: ErrorCode::NetworkError,
            message: "Model metadata missing repository identifier.".to_string(),
            retryable: false,
            details: None,
        })?;

        let is_mlx_repo = summary.tags.iter().any(|t| t.eq_ignore_ascii_case("mlx"))
            || summary
                .repo_id
                .to_ascii_lowercase()
                .starts_with("mlx-community/");

        // Fetch file tree with sizes/LFS info (best-effort; falls back to siblings if tree fails).
        let tree_rev = commit_sha.as_deref().unwrap_or(rev);
        let mut files = Vec::new();
        if let Ok(tree_url) = self
            .base_url
            .join(&format!("/api/models/{valid_repo}/tree/{tree_rev}"))
        {
            if let Ok(tree_resp) = self.get_with_safe_redirects(tree_url, token).await {
                if let Ok(tree_items) = tree_resp.json::<Vec<HfTreeItem>>().await {
                    for item in tree_items {
                        if item.item_type.as_deref() == Some("directory") {
                            continue;
                        }
                        files.push(build_artifact_file(
                            item.path,
                            item.lfs.as_ref().and_then(|l| l.size).or(item.size),
                            item.lfs.and_then(|l| l.oid),
                            is_mlx_repo,
                        ));
                    }
                }
            }
        }

        if files.is_empty() {
            for sibling in siblings {
                files.push(build_artifact_file(
                    sibling.rfilename,
                    sibling.lfs.as_ref().and_then(|l| l.size).or(sibling.size),
                    sibling.lfs.and_then(|l| l.oid),
                    is_mlx_repo,
                ));
            }
        }

        // Best-effort README excerpt, always sanitized.
        let mut sanitized_card_excerpt = None;
        if let Ok(readme_url) = self
            .base_url
            .join(&format!("/{valid_repo}/raw/{tree_rev}/README.md"))
        {
            if let Ok(readme_resp) = self.get_with_safe_redirects(readme_url, token).await {
                if let Ok(raw_md) = readme_resp.text().await {
                    let cleaned = sanitize_model_card(&raw_md, MAX_CARD_EXCERPT_CHARS);
                    if !cleaned.is_empty() {
                        sanitized_card_excerpt = Some(cleaned);
                    }
                }
            }
        }

        let hub_url = format!("{DEFAULT_HF_BASE_URL}/{valid_repo}");

        Ok(CatalogModelDetails {
            summary,
            commit_sha,
            files,
            sanitized_card_excerpt,
            hub_url,
            cached_at: utc_now_iso8601(),
            from_cache: false,
        })
    }
}

fn build_artifact_file(
    path: String,
    size_bytes: Option<u64>,
    sha256: Option<String>,
    is_mlx_repo: bool,
) -> CatalogArtifactFile {
    let mut format = classify_artifact_format(&path);
    if is_mlx_repo && format == ArtifactFormat::Safetensors {
        format = ArtifactFormat::Mlx;
    }
    let quantization = if format == ArtifactFormat::Gguf {
        parse_gguf_quantization(&path)
    } else {
        None
    };
    let (shard_index, shard_total) = if matches!(
        format,
        ArtifactFormat::Gguf | ArtifactFormat::Safetensors | ArtifactFormat::Mlx
    ) {
        parse_shard_info(&path)
            .map(|(i, t)| (Some(i), Some(t)))
            .unwrap_or((None, None))
    } else {
        (None, None)
    };

    let lower = path.to_ascii_lowercase();
    let is_mmproj = lower.contains("mmproj") || lower.contains("projector");
    let installable_in_mvp = matches!(
        format,
        ArtifactFormat::Gguf
            | ArtifactFormat::Safetensors
            | ArtifactFormat::Onnx
            | ArtifactFormat::Mlx
    ) && !is_mmproj;

    CatalogArtifactFile {
        path,
        size_bytes,
        sha256,
        format,
        quantization,
        shard_index,
        shard_total,
        installable_in_mvp,
    }
}

fn to_model_summary(item: HfModelApiItem) -> Option<CatalogModelSummary> {
    let repo_id = item.id.or(item.model_id)?;
    let (derived_author, model_name) = match repo_id.split_once('/') {
        Some((owner, name)) => (Some(owner.to_string()), name.to_string()),
        None => (None, repo_id.clone()),
    };
    let author = item.author.or(derived_author);

    let license = item
        .tags
        .iter()
        .find_map(|tag| tag.strip_prefix("license:").map(ToOwned::to_owned))
        .or_else(|| {
            item.card_data
                .as_ref()
                .and_then(|c| c.get("license"))
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned)
        });

    let gated = match item.gated {
        serde_json::Value::Bool(b) => b,
        serde_json::Value::String(ref s) => !s.eq_ignore_ascii_case("false") && !s.is_empty(),
        _ => false,
    };

    let has_gguf = item.tags.iter().any(|t| t.eq_ignore_ascii_case("gguf"))
        || item
            .siblings
            .iter()
            .any(|s| s.rfilename.to_ascii_lowercase().ends_with(".gguf"));

    Some(CatalogModelSummary {
        repo_id,
        author,
        model_name,
        pipeline_tag: item.pipeline_tag,
        license,
        downloads: item.downloads,
        likes: item.likes,
        gated,
        private: item.private,
        last_modified: item.last_modified,
        tags: item.tags,
        has_gguf,
    })
}

async fn map_http_status(response: Response) -> Result<Response, AppError> {
    match response.status() {
        s if s.is_success() => Ok(response),
        StatusCode::UNAUTHORIZED => Err(AppError {
            code: ErrorCode::AuthRequired,
            message: "Authentication required. Add a valid Hugging Face access token in Settings."
                .to_string(),
            retryable: false,
            details: None,
        }),
        StatusCode::FORBIDDEN => Err(AppError {
            code: ErrorCode::GatedAccessRequired,
            message: "Access denied. This model may be gated; accept its license terms on Hugging Face first."
                .to_string(),
            retryable: false,
            details: None,
        }),
        StatusCode::NOT_FOUND => Err(AppError {
            code: ErrorCode::NotFound,
            message: "Requested Hugging Face repository or revision was not found.".to_string(),
            retryable: false,
            details: None,
        }),
        StatusCode::TOO_MANY_REQUESTS => Err(AppError {
            code: ErrorCode::RateLimited,
            message: "Hugging Face Hub rate limit reached. Please try again shortly.".to_string(),
            retryable: true,
            details: None,
        }),
        status => Err(AppError {
            code: ErrorCode::NetworkError,
            message: format!("Hugging Face Hub returned HTTP {}.", status.as_u16()),
            retryable: status.is_server_error(),
            details: None,
        }),
    }
}

pub fn parse_retry_after_ms(headers: &HeaderMap) -> Option<u64> {
    let raw = headers.get(RETRY_AFTER)?.to_str().ok()?.trim();
    raw.parse::<u64>()
        .ok()
        .map(|secs| secs.saturating_mul(1000))
}

pub fn parse_next_link_header(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(LINK)?.to_str().ok()?;
    for part in raw.split(',') {
        let trimmed = part.trim();
        if trimmed.contains("rel=\"next\"") || trimmed.contains("rel=next") {
            let start = trimmed.find('<')?;
            let end = trimmed.find('>')?;
            if end > start + 1 {
                return Some(trimmed[start + 1..end].to_string());
            }
        }
    }
    None
}
