# NidusByte Testing Strategy

This document tracks how NidusByte is verified across stages (see [`docs/PROJECT_SPEC.md`](PROJECT_SPEC.md) §16).

## Test Layers

| Layer | Scope | Tooling | Stage Introduced |
|---|---|---|---|
| Frontend Unit & Component | i18n, theme/tokens, IPC error formatting, navigation & empty states | Vitest + Testing Library | Stage 0 |
| Rust Unit | Domain types, error contracts, memory math, hard gates, scoring, path validation, state machines | `cargo test` | Stage 0+ |
| Static Analysis | Strict TypeScript, ESLint, `cargo fmt`, `cargo clippy -D warnings` | `tsc`, ESLint, Rust toolchain | Stage 0 |
| Integration | Local mock HTTP server (HF API pagination, 429, 401/403, 206 resume, 200 reset, hash mismatch) | Rust integration tests | Stage 2–4 |
| Runtime & Smoke | Fake subprocess crash/timeout/port collision + opt-in small GGUF local smoke test | Rust tests | Stage 5 |
| Security | Path traversal, Markdown XSS, invalid IPC, token leakage, API auth/CORS | Unit + Integration | Stage 2–7 |
| E2E & Offline QA | Clean install → discover → install → offline inference → delete | Real OS builds | Stage 6–9 |

## Running Tests Locally

The translation catalog check uses only the Python 3 standard library. It verifies
that English and Turkish have matching leaf keys and interpolation variable names.

```bash
python3 scripts/test_locale_catalogs.py
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```
