//! Reproducible local benchmark runner (warmup + measured runs, local persistence only).

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use reqwest::Client;

use crate::adapters::llama_cpp::stream_chat_completion;
use crate::adapters::platform::utc_now_iso8601;
use crate::domain::benchmark::{median_f64, median_u64, DEFAULT_BENCHMARK_PROMPT};
use crate::domain::{
    AccelerationBackend, AppError, BenchmarkProgressEvent, BenchmarkResult, BenchmarkRunSample,
    ChatMessage, ErrorCode, InferenceOptions,
};

#[derive(Debug, Clone)]
pub struct BenchmarkRunParams {
    pub port: u16,
    pub model_id: String,
    pub backend: AccelerationBackend,
    pub context_size: u32,
    pub gpu_layers: u32,
    pub hardware_snapshot_id: Option<String>,
    pub warmup_runs: u32,
    pub measured_runs: u32,
    pub max_tokens: u32,
}

/// Runs a standardized local benchmark against an already-running loopback `llama-server`.
pub async fn run_local_benchmark<F>(
    params: &BenchmarkRunParams,
    on_progress: F,
) -> Result<BenchmarkResult, AppError>
where
    F: Fn(BenchmarkProgressEvent) + Send + Sync,
{
    if params.port == 0 {
        return Err(AppError::invalid_input(
            "No local model is currently running. Start a model in Playground before running a benchmark.",
        ));
    }

    let warmup_runs = params.warmup_runs.min(3);
    let measured_runs = params.measured_runs.clamp(1, 10);
    let max_tokens = params.max_tokens.clamp(16, 512);
    let total_runs = warmup_runs + measured_runs;

    let http = Client::builder().build().map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to create loopback HTTP client for benchmark.".to_string(),
        retryable: false,
        details: None,
    })?;

    let messages = vec![ChatMessage {
        role: "user".to_string(),
        content: DEFAULT_BENCHMARK_PROMPT.to_string(),
        images: Vec::new(),
    }];
    let options = InferenceOptions {
        temperature: Some(0.0),
        top_p: Some(1.0),
        max_tokens: Some(max_tokens),
        enable_thinking: Some(false),
    };

    let cancel = AtomicBool::new(false);
    let mut samples = Vec::new();
    let mut seq = 0u64;

    for idx in 0..total_runs {
        let is_warmup = idx < warmup_runs;
        seq += 1;
        on_progress(BenchmarkProgressEvent {
            seq,
            stage: if is_warmup {
                "warmup".to_string()
            } else {
                "measured".to_string()
            },
            current_run: idx + 1,
            total_runs,
        });

        let started = Instant::now();
        let mut first_token_ms: Option<u64> = None;
        let mut chunk_count = 0u32;

        stream_chat_completion(&http, params.port, &messages, &options, &cancel, |_delta| {
            if first_token_ms.is_none() {
                first_token_ms = Some(started.elapsed().as_millis() as u64);
            }
            chunk_count = chunk_count.saturating_add(1);
        })
        .await?;

        let total_ms = started.elapsed().as_millis().max(1) as u64;
        let ttft_ms = first_token_ms.unwrap_or(total_ms);
        let decode_ms = total_ms.saturating_sub(ttft_ms).max(1);
        let tokens_per_sec = if chunk_count > 0 {
            let rate = (f64::from(chunk_count) * 1000.0) / (decode_ms as f64);
            (rate * 100.0).round() / 100.0
        } else {
            0.0
        };

        samples.push(BenchmarkRunSample {
            run_index: idx + 1,
            is_warmup,
            ttft_ms,
            total_duration_ms: total_ms,
            generated_tokens: chunk_count,
            tokens_per_sec,
        });
    }

    let measured: Vec<&BenchmarkRunSample> = samples.iter().filter(|s| !s.is_warmup).collect();
    let ttfts: Vec<u64> = measured.iter().map(|s| s.ttft_ms).collect();
    let speeds: Vec<f64> = measured.iter().map(|s| s.tokens_per_sec).collect();

    seq += 1;
    on_progress(BenchmarkProgressEvent {
        seq,
        stage: "done".to_string(),
        current_run: total_runs,
        total_runs,
    });

    let epoch_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    Ok(BenchmarkResult {
        id: format!("bench-{epoch_ms}"),
        timestamp: utc_now_iso8601(),
        model_id: params.model_id.clone(),
        backend: params.backend,
        context_size: params.context_size,
        gpu_layers: params.gpu_layers,
        hardware_snapshot_id: params.hardware_snapshot_id.clone(),
        warmup_runs,
        measured_runs,
        max_tokens,
        median_ttft_ms: median_u64(&ttfts),
        median_tokens_per_sec: median_f64(&speeds),
        // SSE delta chunks approximate tokens when llama-server usage stats are not returned in stream.
        token_count_estimated: true,
        samples,
    })
}

pub fn load_benchmarks(root: &Path) -> Vec<BenchmarkResult> {
    let path = root.join("benchmarks.json");
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<BenchmarkResult>>(&raw).unwrap_or_default()
}

pub fn save_benchmark_atomic(root: &Path, result: &BenchmarkResult) -> Result<(), AppError> {
    std::fs::create_dir_all(root).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Unable to create app-data directory: {e}"),
        retryable: false,
        details: None,
    })?;

    let mut all = load_benchmarks(root);
    all.insert(0, result.clone());
    all.truncate(100);

    let tmp = root.join("benchmarks.json.tmp");
    let final_path = root.join("benchmarks.json");
    let serialized = serde_json::to_string_pretty(&all).map_err(|_| AppError {
        code: ErrorCode::InternalError,
        message: "Failed to serialize benchmark results.".to_string(),
        retryable: false,
        details: None,
    })?;
    std::fs::write(&tmp, serialized).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to write temporary benchmark file: {e}"),
        retryable: false,
        details: None,
    })?;
    std::fs::rename(&tmp, &final_path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to commit benchmark results atomically: {e}"),
        retryable: false,
        details: None,
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    #[tokio::test]
    async fn runs_warmup_and_measured_runs_and_persists_locally() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        tokio::spawn(async move {
            for _ in 0..4 {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 4096];
                    let _ = socket.read(&mut buf).await;
                    let body = concat!(
                        "data: {\"choices\":[{\"delta\":{\"content\":\"One \"}}]}\n\n",
                        "data: {\"choices\":[{\"delta\":{\"content\":\"two \"}}]}\n\n",
                        "data: {\"choices\":[{\"delta\":{\"content\":\"three\"}}]}\n\n",
                        "data: [DONE]\n\n"
                    );
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        let result = run_local_benchmark(
            &BenchmarkRunParams {
                port,
                model_id: "hf-demo".to_string(),
                backend: AccelerationBackend::Cpu,
                context_size: 4096,
                gpu_layers: 0,
                hardware_snapshot_id: Some("hw-1".to_string()),
                warmup_runs: 1,
                measured_runs: 3,
                max_tokens: 64,
            },
            |_| {},
        )
        .await
        .expect("benchmark should succeed");

        assert_eq!(result.samples.len(), 4);
        assert!(result.samples[0].is_warmup);
        assert!(!result.samples[1].is_warmup);
        assert!(result.token_count_estimated);
        assert!(result.median_tokens_per_sec > 0.0);

        let tmp = tempfile::tempdir().unwrap();
        save_benchmark_atomic(tmp.path(), &result).unwrap();
        let loaded = load_benchmarks(tmp.path());
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, result.id);
    }
}
