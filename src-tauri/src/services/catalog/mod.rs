use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::adapters::huggingface::{HuggingFaceClient, DEFAULT_HF_BASE_URL};
use crate::domain::{
    AppError, CatalogModelDetails, CatalogSearchRequest, CatalogSearchResponse, ErrorCode,
};

const SEARCH_CACHE_TTL: Duration = Duration::from_secs(15 * 60);
const DETAILS_CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone)]
struct CacheEntry<T> {
    value: T,
    stored_at: Instant,
    authenticated: bool,
}

pub struct CatalogService {
    client: HuggingFaceClient,
    search_cache: Mutex<HashMap<String, CacheEntry<CatalogSearchResponse>>>,
    details_cache: Mutex<HashMap<String, CacheEntry<CatalogModelDetails>>>,
}

impl CatalogService {
    pub fn new(base_url: &str) -> Result<Self, AppError> {
        Ok(Self {
            client: HuggingFaceClient::new(base_url)?,
            search_cache: Mutex::new(HashMap::new()),
            details_cache: Mutex::new(HashMap::new()),
        })
    }

    pub fn default_hub() -> Self {
        Self::new(DEFAULT_HF_BASE_URL).expect("default Hugging Face URL must be valid")
    }

    pub fn with_client(client: HuggingFaceClient) -> Self {
        Self {
            client,
            search_cache: Mutex::new(HashMap::new()),
            details_cache: Mutex::new(HashMap::new()),
        }
    }

    /// Clears all cache entries fetched while authenticated (called when HF token is removed).
    pub fn clear_authenticated_cache(&self) {
        if let Ok(mut guard) = self.search_cache.lock() {
            guard.retain(|_, entry| !entry.authenticated);
        }
        if let Ok(mut guard) = self.details_cache.lock() {
            guard.retain(|_, entry| !entry.authenticated);
        }
    }

    /// Clears all local catalog search and details caches on user request.
    pub fn clear_all_cache(&self) {
        if let Ok(mut guard) = self.search_cache.lock() {
            guard.clear();
        }
        if let Ok(mut guard) = self.details_cache.lock() {
            guard.clear();
        }
    }

    pub async fn search(
        &self,
        request: &CatalogSearchRequest,
        offline_mode: bool,
        token: Option<&str>,
    ) -> Result<CatalogSearchResponse, AppError> {
        let authenticated = token.is_some();
        let force_refresh = request.force_refresh.unwrap_or(false);
        let cache_key = build_search_cache_key(request, authenticated);

        if offline_mode {
            if let Some(cached) = self.lookup_search_cache(&cache_key, true) {
                return Ok(cached);
            }
            return Err(AppError {
                code: ErrorCode::OfflineBlocked,
                message: "Offline Mode is enabled and no cached catalog results are available for this query."
                    .to_string(),
                retryable: false,
                details: None,
            });
        }

        if !force_refresh {
            if let Some(cached) = self.lookup_search_cache(&cache_key, false) {
                return Ok(cached);
            }
        }

        let response = self.client.search_models(request, token).await?;
        if let Ok(mut guard) = self.search_cache.lock() {
            guard.insert(
                cache_key,
                CacheEntry {
                    value: response.clone(),
                    stored_at: Instant::now(),
                    authenticated,
                },
            );
        }
        Ok(response)
    }

    pub async fn details(
        &self,
        repo_id: &str,
        revision: Option<&str>,
        force_refresh: bool,
        offline_mode: bool,
        token: Option<&str>,
    ) -> Result<CatalogModelDetails, AppError> {
        let authenticated = token.is_some();
        let rev_key = revision.unwrap_or("main");
        let cache_key = format!("{}|{}|{}", repo_id.trim(), rev_key.trim(), authenticated);

        if offline_mode {
            if let Some(cached) = self.lookup_details_cache(&cache_key, true) {
                return Ok(cached);
            }
            return Err(AppError {
                code: ErrorCode::OfflineBlocked,
                message:
                    "Offline Mode is enabled and this model's details are not available in local cache."
                        .to_string(),
                retryable: false,
                details: None,
            });
        }

        if !force_refresh {
            if let Some(cached) = self.lookup_details_cache(&cache_key, false) {
                return Ok(cached);
            }
        }

        let details = self
            .client
            .get_model_details(repo_id, revision, token)
            .await?;
        if let Ok(mut guard) = self.details_cache.lock() {
            guard.insert(
                cache_key,
                CacheEntry {
                    value: details.clone(),
                    stored_at: Instant::now(),
                    authenticated,
                },
            );
        }
        Ok(details)
    }

    fn lookup_search_cache(&self, key: &str, allow_stale: bool) -> Option<CatalogSearchResponse> {
        let guard = self.search_cache.lock().ok()?;
        let entry = guard.get(key)?;
        if allow_stale || entry.stored_at.elapsed() <= SEARCH_CACHE_TTL {
            let mut value = entry.value.clone();
            value.from_cache = true;
            return Some(value);
        }
        None
    }

    fn lookup_details_cache(&self, key: &str, allow_stale: bool) -> Option<CatalogModelDetails> {
        let guard = self.details_cache.lock().ok()?;
        let entry = guard.get(key)?;
        if allow_stale || entry.stored_at.elapsed() <= DETAILS_CACHE_TTL {
            let mut value = entry.value.clone();
            value.from_cache = true;
            return Some(value);
        }
        None
    }
}

fn build_search_cache_key(request: &CatalogSearchRequest, authenticated: bool) -> String {
    let filters = request.filters.clone().unwrap_or_default();
    format!(
        "q={}|gguf={:?}|format={:?}|task={:?}|sort={:?}|limit={:?}|cursor={:?}|auth={}",
        request.query.as_deref().unwrap_or("").trim().to_lowercase(),
        filters.gguf_only,
        filters.format,
        filters.task,
        filters.sort,
        filters.limit,
        request.cursor,
        authenticated
    )
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;
    use crate::domain::{ArtifactFormat, CatalogSearchFilters};

    async fn spawn_mock_server<F>(handler: F) -> String
    where
        F: Fn(String) -> String + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind loopback mock server");
        let addr = listener.local_addr().expect("local addr");
        let handler = Arc::new(handler);

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let h = Arc::clone(&handler);
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 8192];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let resp = h(req);
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        format!("http://127.0.0.1:{}", addr.port())
    }

    fn http_response(status: &str, headers: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{headers}Connection: close\r\n\r\n{body}",
            body.len()
        )
    }

    #[tokio::test]
    async fn search_supports_pagination_cache_and_offline_mode() {
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = Arc::clone(&hits);

        let base = spawn_mock_server(move |req| {
            hits_clone.fetch_add(1, Ordering::SeqCst);
            let body = r#"[
                {
                    "id": "bartowski/Qwen2.5-7B-Instruct-GGUF",
                    "pipeline_tag": "text-generation",
                    "downloads": 50000,
                    "likes": 420,
                    "gated": false,
                    "tags": ["gguf", "license:apache-2.0"]
                },
                {
                    "id": "minimal/Missing-Metadata-Model"
                }
            ]"#;
            if req.starts_with("GET /api/models?") {
                http_response(
                    "200 OK",
                    "Link: <https://huggingface.co/api/models?cursor=abc123>; rel=\"next\"\r\n",
                    body,
                )
            } else {
                http_response("404 Not Found", "", "{}")
            }
        })
        .await;

        let service = CatalogService::new(&base).expect("service");
        let req = CatalogSearchRequest {
            query: Some("qwen".to_string()),
            filters: Some(CatalogSearchFilters {
                gguf_only: Some(true),
                ..Default::default()
            }),
            cursor: None,
            force_refresh: Some(false),
        };

        let first = service
            .search(&req, false, None)
            .await
            .expect("first search");
        assert_eq!(first.items.len(), 2);
        assert!(!first.from_cache);
        assert_eq!(
            first.next_cursor.as_deref(),
            Some("https://huggingface.co/api/models?cursor=abc123")
        );
        assert_eq!(first.items[0].license.as_deref(), Some("apache-2.0"));
        assert_eq!(first.items[1].downloads, None);
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        // Second call serves from cache without hitting network.
        let second = service
            .search(&req, false, None)
            .await
            .expect("cached search");
        assert!(second.from_cache);
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        // Offline mode still serves cached query.
        let offline_cached = service
            .search(&req, true, None)
            .await
            .expect("offline cached");
        assert!(offline_cached.from_cache);

        // Uncached query in offline mode returns OFFLINE_BLOCKED.
        let uncached_req = CatalogSearchRequest {
            query: Some("uncached-query".to_string()),
            ..Default::default()
        };
        let err = service
            .search(&uncached_req, true, None)
            .await
            .expect_err("offline must block uncached");
        assert_eq!(err.code, ErrorCode::OfflineBlocked);
    }

    #[tokio::test]
    async fn distinguishes_401_403_and_retries_429() {
        let retry_counter = Arc::new(AtomicUsize::new(0));
        let retry_clone = Arc::clone(&retry_counter);

        let base = spawn_mock_server(move |req| {
            if req.contains("search=unauth") {
                http_response("401 Unauthorized", "", r#"{"error":"Unauthorized"}"#)
            } else if req.contains("search=gated") {
                http_response("403 Forbidden", "", r#"{"error":"Gated repo"}"#)
            } else if req.contains("search=ratelimit") {
                let count = retry_clone.fetch_add(1, Ordering::SeqCst);
                if count == 0 {
                    http_response("429 Too Many Requests", "Retry-After: 0\r\n", "{}")
                } else {
                    http_response("200 OK", "", "[]")
                }
            } else {
                http_response("200 OK", "", "[]")
            }
        })
        .await;

        let client = HuggingFaceClient::new(&base)
            .expect("client")
            .with_retry_delay_ms(10);
        let service = CatalogService::with_client(client);

        let err_401 = service
            .search(
                &CatalogSearchRequest {
                    query: Some("unauth".to_string()),
                    ..Default::default()
                },
                false,
                None,
            )
            .await
            .expect_err("401");
        assert_eq!(err_401.code, ErrorCode::AuthRequired);

        let err_403 = service
            .search(
                &CatalogSearchRequest {
                    query: Some("gated".to_string()),
                    ..Default::default()
                },
                false,
                None,
            )
            .await
            .expect_err("403");
        assert_eq!(err_403.code, ErrorCode::GatedAccessRequired);

        let ok_429 = service
            .search(
                &CatalogSearchRequest {
                    query: Some("ratelimit".to_string()),
                    ..Default::default()
                },
                false,
                None,
            )
            .await
            .expect("429 should retry and succeed");
        assert!(ok_429.items.is_empty());
        assert_eq!(retry_counter.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn does_not_leak_authorization_header_across_untrusted_redirects() {
        let leaked_auth = Arc::new(AtomicUsize::new(0));
        let leaked_clone = Arc::clone(&leaked_auth);

        // Untrusted secondary server on a different port/origin.
        let untrusted = spawn_mock_server(move |req| {
            if req.to_ascii_lowercase().contains("authorization:") {
                leaked_clone.fetch_add(1, Ordering::SeqCst);
            }
            http_response("200 OK", "", "[]")
        })
        .await;

        let redirect_target = format!("{untrusted}/final");
        let primary = spawn_mock_server(move |_req| {
            http_response("302 Found", &format!("Location: {redirect_target}\r\n"), "")
        })
        .await;

        let service = CatalogService::new(&primary).expect("service");
        let resp = service
            .search(
                &CatalogSearchRequest::default(),
                false,
                Some("hf_secret_123"),
            )
            .await
            .expect("redirected request should succeed");
        assert!(resp.items.is_empty());
        assert_eq!(
            leaked_auth.load(Ordering::SeqCst),
            0,
            "Authorization header must never be sent to an untrusted redirect target"
        );
    }

    #[tokio::test]
    async fn details_fetches_tree_and_sanitizes_readme() {
        let base = spawn_mock_server(|req| {
            if req.starts_with("GET /api/models/org/demo-gguf/tree/") {
                http_response(
                    "200 OK",
                    "",
                    r#"[
                        {"type":"file","path":"demo-Q4_K_M.gguf","size":4200000000,"lfs":{"oid":"abc123","size":4200000000}},
                        {"type":"file","path":"mmproj-f16.gguf","size":600000000},
                        {"type":"file","path":"model.safetensors","size":9000000000}
                    ]"#,
                )
            } else if req.starts_with("GET /api/models/org/demo-gguf ") {
                http_response(
                    "200 OK",
                    "",
                    r#"{
                        "id": "org/demo-gguf",
                        "sha": "deadbeef1234",
                        "pipeline_tag": "text-generation",
                        "downloads": 1234,
                        "likes": 56,
                        "gated": false,
                        "tags": ["gguf", "license:mit"]
                    }"#,
                )
            } else if req.starts_with("GET /org/demo-gguf/raw/") {
                http_response(
                    "200 OK",
                    "",
                    "# Demo Model\n<script>evil()</script>\nSafe text for users.",
                )
            } else {
                http_response("404 Not Found", "", "{}")
            }
        })
        .await;

        let service = CatalogService::new(&base).expect("service");
        let details = service
            .details("org/demo-gguf", None, false, false, None)
            .await
            .expect("details");

        assert_eq!(details.commit_sha.as_deref(), Some("deadbeef1234"));
        assert_eq!(details.files.len(), 3);
        assert_eq!(details.files[0].format, ArtifactFormat::Gguf);
        assert_eq!(details.files[0].quantization.as_deref(), Some("Q4_K_M"));
        assert!(details.files[0].installable_in_mvp);
        assert!(!details.files[1].installable_in_mvp); // mmproj excluded standalone
        assert_eq!(details.files[2].format, ArtifactFormat::Safetensors);
        assert!(details.files[2].installable_in_mvp); // v0.5.0 multi-format support

        let excerpt = details.sanitized_card_excerpt.expect("excerpt");
        assert!(excerpt.contains("Safe text for users."));
        assert!(!excerpt.contains("script"));
        assert!(!excerpt.contains("evil()"));
    }

    #[test]
    fn search_cache_key_distinguishes_artifact_formats() {
        let make_req = |format: Option<ArtifactFormat>| CatalogSearchRequest {
            query: Some("qwen".to_string()),
            filters: Some(CatalogSearchFilters {
                gguf_only: Some(false),
                format,
                task: None,
                sort: None,
                limit: Some(20),
            }),
            cursor: None,
            force_refresh: Some(false),
        };
        let key_st = build_search_cache_key(&make_req(Some(ArtifactFormat::Safetensors)), false);
        let key_mlx = build_search_cache_key(&make_req(Some(ArtifactFormat::Mlx)), false);
        let key_all = build_search_cache_key(&make_req(None), false);
        assert_ne!(key_st, key_mlx);
        assert_ne!(key_st, key_all);
        assert_ne!(key_mlx, key_all);
    }
}
