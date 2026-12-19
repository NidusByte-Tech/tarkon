# AGENTS.md — Tarkon (by NidusByte) AI Development Guidelines

Primary technical specification: [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md).  
Architecture Decision Records: [`docs/adr/`](docs/adr/).

## Core Rules

1. **Read before writing:** Review `docs/PROJECT_SPEC.md`, relevant ADRs, `docs/support-matrix.md`, and current `git status` before making changes. Never revert or overwrite user changes without permission.
2. **Staged delivery:** Follow the phased roadmap in `docs/PROJECT_SPEC.md` §15 (Stage 0 → 9). Keep changes small, reviewable, and verified against each stage's acceptance criteria.
3. **No fake production behavior:** Mocks and fixtures belong strictly in tests. Never ship fake hardware scans, fake model recommendations, fake downloads, or fake inference results.
4. **Architecture boundaries:**
   - The React/TypeScript UI communicates with the Rust core exclusively through typed Tauri IPC commands and events (`src/lib/ipc/` ↔ `src-tauri/src/commands/`).
   - Network calls, filesystem operations, process supervision, and secret storage stay strictly in the Rust backend.
   - Keep `src-tauri/src/domain/` decoupled from OS, HTTP, and database details.
5. **Security & privacy:**
   - No telemetry, remote fonts, remote analytics, or cloud inference.
   - Hugging Face is the sole online model catalog source (official Hub API only; no HTML scraping).
   - Never log prompts, tokens, or secrets. Never bind local inference/API servers to `0.0.0.0`.
   - Never commit secrets, credentials, or model weights (`.gguf`, `.safetensors`, `.bin`, `.sqlite`).
6. **Brand & localization:**
   - All user-facing strings must live in `src/locales/tr/` and `src/locales/en/`. No hardcoded UI strings.
   - Use approved brand assets in `assets/brand/` and tokens in `src/styles/tokens.css`.
   - Motto: `Awaken Intelligence.` (Brand: `TARKON`, Parent: `NidusByte`)
7. **Quality bar:**
   - TypeScript strict mode, ESLint, Vitest, `cargo fmt`, `cargo clippy`, `cargo test`.
   - Report only commands and tests actually executed. Mark untested platform/hardware combinations as `unverified`.
