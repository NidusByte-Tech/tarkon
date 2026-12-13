# Changelog

All notable changes to **NidusByte** are documented in this file.

## [0.1.0] — Pre-Release (Stages 0–9 Complete)

### Stage 0 — Foundation
- Established Tauri 2 + React + TypeScript (strict) + Rust + Vite + pnpm architecture with Apache-2.0 license and ADRs (`0001`–`0004`).
- Added NidusByte brand tokens, WCAG 2.2 AA dark/light themes, locally bundled fonts (Space Grotesk, Inter, JetBrains Mono), TR/EN localization, strict CSP, and least-privilege Tauri capabilities.

### Stage 1 — Hardware Scanner
- Added native OS hardware scanning (`sysinfo` + runtime CPU instruction sets + optional `nvidia-smi`, Windows CIM, macOS `system_profiler`, Linux `lspci`) with honest `null` handling for unknown values and unified memory awareness.

### Stage 2 — Hugging Face Catalog
- Implemented official Hugging Face Hub API integration (search, pagination, model details, file tree), TTL caching, OS keychain token storage (`keyring`), cross-host redirect Authorization protection, 401/403/429 handling, and model card Markdown sanitization.

### Stage 3 — Compatibility Engine
- Implemented split GGUF shard grouping, hard-gate validation, RAM/VRAM/unified-memory working-set estimation, explainable 0–100 scoring, and transparent installation planning.

### Stage 4 — Download Manager & Local Model Store
- Implemented resumable `.part` downloads (`206 Partial Content` resume, `200 OK` safe reset), streaming SHA-256 and GGUF header verification, atomic installation manifests, offline local GGUF import, and explicit confirmation delete.

### Stage 5 — Runtime Supervisor & Playground
- Implemented loopback-only (`127.0.0.1`) `llama.cpp` (`llama-server`) supervision, hardware-aware auto-configuration profiles (`Eco`, `Balanced`, `Performance`), OOM detection with CPU fallback suggestion, and streaming Playground chat with cancellation.

### Stage 6 — MVP Polish
- Added atomic `settings.json` persistence, custom models directory setting, catalog cache clearing, active-model delete protection, live Overview status cards, and accessibility improvements.

### Stage 7 — Benchmark & Opt-in Local API
- Added reproducible local benchmarking (warmup + measured runs, median TTFT & tokens/s, local `benchmarks.json` persistence).
- Added opt-in loopback-only (`127.0.0.1`) Local API gateway (disabled by default) with Bearer API key authentication, request size limit, sliding-window rate limiting, and explicit CORS allowlist.

### Stage 8 — Offline Export/Import & Revision Updates
- Added SHA-256 verified offline bundle export/import with strict path-traversal protection and zero secret/chat leakage.
- Added non-destructive Hugging Face revision update checks preserving older revisions for rollback.

### Stage 9 — Release & Packaging Readiness
- Added 3-platform draft release packaging workflow (`Windows x64`, `Linux x64`, `macOS Apple Silicon`) with SHA-256 checksums, CycloneDX SBOM generation (`pnpm sbom`), `THIRD_PARTY_NOTICES.md`, and `docs/release-checklist.md`.
