# Contributing to Tarkon (by NidusByte)

Thank you for your interest in contributing to **Tarkon** (*Awaken Intelligence.*), built by **NidusByte**.

---

## 1. Before You Start

Please review the project's technical specification and core rules before opening a Pull Request:

- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Architecture, security boundaries, and roadmap
- [`docs/adr/`](docs/adr/) — Architecture Decision Records
- [`docs/support-matrix.md`](docs/support-matrix.md) — Honest platform & backend verification status
- [`MODEL_LICENSE_POLICY.md`](MODEL_LICENSE_POLICY.md) — Model vs. application licensing boundaries

### Non-Negotiable Principles

- **Zero Telemetry & Local First:** Never add analytics, remote fonts, remote scripts, or cloud inference calls.
- **Strict Architecture Boundaries:** Network calls, filesystem operations, process supervision, and secret storage stay strictly in the Rust backend (`src-tauri/src/`). UI communicates only via typed Tauri IPC (`src/lib/ipc/`).
- **No Fake Production Behavior:** Mocks and fixtures belong strictly in tests.
- **Localization Required:** All user-facing UI strings must be added to both `src/locales/tr/` and `src/locales/en/`.
- **No Secrets or Model Weights in Git:** Never commit tokens, credentials, `.gguf`, `.safetensors`, `.bin`, or `.sqlite` files.

---

## 2. Development Setup & Quality Checks

Prerequisites: **Node.js 24+**, **pnpm 12+** (via `corepack enable`), **Rust stable**, and Tauri 2 OS prerequisites.

```bash
corepack enable
pnpm install --frozen-lockfile
```

Before submitting a PR, ensure **all** checks pass locally:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm audit:licenses
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

If you add or update dependencies, also regenerate notices and SBOM:

```bash
pnpm generate:notices
pnpm generate:sbom
```

---

## 3. Licensing of Contributions (Apache-2.0)

Tarkon is licensed under the **Apache License, Version 2.0** (`LICENSE`).

Under Apache-2.0 Section 5, unless you explicitly state otherwise, any Contribution intentionally submitted for inclusion in Tarkon by you shall be under the terms and conditions of the Apache License, Version 2.0, without any additional terms or conditions.

By submitting a Pull Request, you certify that:

1. You have the legal right to submit the contribution under the Apache-2.0 license.
2. Any new third-party dependencies you introduce are compatible with Apache-2.0 and pass `pnpm audit:licenses`.

---

## 4. Reporting Bugs & Security Issues

- **General bugs & feature requests:** https://github.com/NidusByte-Tech/tarkon/issues
- **Security vulnerabilities:** Follow [`SECURITY.md`](SECURITY.md) (use private GitHub Security Advisories, never public issues).
