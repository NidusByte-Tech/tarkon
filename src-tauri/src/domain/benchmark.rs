use serde::{Deserialize, Serialize};

use crate::domain::AccelerationBackend;

pub const DEFAULT_BENCHMARK_PROMPT: &str =
    "Explain why local AI inference improves privacy in three concise bullet points.";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkRunSample {
    pub run_index: u32,
    pub is_warmup: bool,
    pub ttft_ms: u64,
    pub total_duration_ms: u64,
    pub generated_tokens: u32,
    pub tokens_per_sec: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkResult {
    pub id: String,
    pub timestamp: String,
    pub model_id: String,
    pub backend: AccelerationBackend,
    pub context_size: u32,
    pub gpu_layers: u32,
    pub hardware_snapshot_id: Option<String>,
    pub warmup_runs: u32,
    pub measured_runs: u32,
    pub max_tokens: u32,
    pub median_ttft_ms: u64,
    pub median_tokens_per_sec: f64,
    pub token_count_estimated: bool,
    pub samples: Vec<BenchmarkRunSample>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkProgressEvent {
    pub seq: u64,
    pub stage: String,
    pub current_run: u32,
    pub total_runs: u32,
}

/// Computes the median of a non-empty slice of `u64`.
pub fn median_u64(values: &[u64]) -> u64 {
    if values.is_empty() {
        return 0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        (sorted[mid - 1] + sorted[mid]) / 2
    }
}

/// Computes the median of a non-empty slice of `f64`, rounded to 2 decimal places.
pub fn median_f64(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mid = sorted.len() / 2;
    let raw = if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    };
    (raw * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_medians_accurately() {
        assert_eq!(median_u64(&[300, 120, 200]), 200);
        assert_eq!(median_u64(&[100, 200, 300, 400]), 250);
        assert!((median_f64(&[12.5, 45.2, 30.1]) - 30.1).abs() < 0.01);
        assert!((median_f64(&[10.0, 20.0, 30.0, 40.0]) - 25.0).abs() < 0.01);
    }
}
