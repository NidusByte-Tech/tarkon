# ADR-0002: Initial Runtime and Model Scope

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** Project Owner

## Context

Local AI ecosystems span multiple model formats (GGUF, Safetensors, MLX, ONNX) and runtimes. Supporting every runtime and modality in MVP would delay delivery and increase surface area for unverified hardware combinations.

## Decision

1. **Model Catalog Source:** Exclusively **Hugging Face Hub** via the official Hub API. No hardcoded production model catalogs and no HTML scraping.
2. **Initial Model Format & Runtime:** **GGUF** executed via a pinned, verified **`llama.cpp`** (`llama-server`) subprocess bound strictly to loopback (`127.0.0.1`).
3. **Runtime Abstraction:** The Rust backend defines a runtime adapter boundary (`src-tauri/src/adapters/llama_cpp/`) so future runtimes can be added without rewriting domain or UI layers.
4. **Initial Modality Scope (MVP):** Text-based instruct/chat models only. Vision, embeddings, multimodal projectors, and multi-runtime execution are deferred to `LATER`.
5. **Safety:** Model repositories are treated as untrusted data. No `trust_remote_code`, no executing scripts from model repos, and no automatic installation of OS GPU drivers.

## Consequences

- Broad cross-platform coverage (CPU fallback + Metal / CUDA / Vulkan where verified) through a single mature runtime.
- Clear MVP boundary that keeps compatibility estimation, download verification, and playground streaming reliable.
