# NidusByte

> **Native by Nature. Intelligent by Design.**

NidusByte is a free, open-source, cross-platform desktop application for discovering, installing, optimizing, running, and managing local AI models from Hugging Face — without requiring cloud inference, mandatory accounts, or telemetry.

## Current Status

**Stage 0 — Foundation (In Progress / Initialized)**

This repository is under active staged development following [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md).

- **Completed:** Stage 0 Foundation (ADRs, Tauri 2 + React + TypeScript + Rust scaffold, brand tokens & local fonts, TR/EN i18n, typed IPC skeleton, empty-state navigation shell, CI workflow).
- **Upcoming:** Stage 1 (Hardware Scanner) → Stage 2 (Hugging Face Catalog) → Stage 3 (Compatibility Engine) → Stage 4 (Download & Install Manager) → Stage 5 (Runtime Supervisor & Playground) → Stage 6 (MVP Polish).

## Core Principles

- **Hardware First:** Scan local CPU, GPU, RAM, VRAM/unified memory, and disk before recommending models.
- **Local First:** Installed models run offline with no external inference dependencies.
- **Privacy by Design:** No mandatory accounts, no telemetry, no remote fonts or analytics.
- **Hugging Face Ecosystem:** Dynamic catalog via the official Hugging Face Hub API — no hardcoded model lists.
- **Open Source:** Licensed under [Apache-2.0](LICENSE). Model weights remain governed by their respective upstream licenses.

## Target Platforms (Initial Matrix)

- **Windows x64**
- **Linux x64**
- **macOS Apple Silicon** (`aarch64-apple-darwin`)

See [`docs/support-matrix.md`](docs/support-matrix.md) for current verification status.

## Architecture Overview

- **Desktop Shell & Core:** Tauri 2 + Rust (`src-tauri/`)
- **Frontend:** React + TypeScript (strict) + Vite + Tailwind CSS (`src/`)
- **Package Manager:** `pnpm` (via Corepack)
- **IPC:** Typed Tauri commands and events (`src/lib/ipc/` ↔ `src-tauri/src/commands/`)
- **Local Fonts:** Space Grotesk, Inter, JetBrains Mono (bundled locally via `@fontsource/*`, zero CDN calls)
- **Localization:** Turkish (`tr`) and English (`en`)

See [`docs/adr/`](docs/adr/) for Architecture Decision Records.

## Development Prerequisites

> End users will receive packaged native installers and will **not** need Node.js, Rust, Python, Docker, or compilers.

### Common
- Node.js 22+ (with Corepack enabled for `pnpm`)
- Rust stable toolchain (`rustup`, `rustc`, `cargo`)

### Windows x64
- Microsoft Visual Studio C++ Build Tools (Desktop development with C++)
- WebView2 Runtime (pre-installed on Windows 10/11)

### Linux x64 (Debian/Ubuntu example)
- `build-essential`, `curl`, `wget`, `file`, `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libwebkit2gtk-4.1-dev`

### macOS Apple Silicon
- Xcode Command Line Tools (`xcode-select --install`)

## Commands

```bash
# Install frontend dependencies
corepack pnpm install

# Run frontend unit tests
corepack pnpm test

# Lint and typecheck frontend
corepack pnpm lint
corepack pnpm typecheck

# Build frontend
corepack pnpm build

# Run Rust checks and tests
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Run Tauri desktop app in development mode
corepack pnpm tauri dev
```

## Documentation

- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Full product specification and phased plan
- [`docs/adr/`](docs/adr/) — Architecture Decision Records
- [`docs/support-matrix.md`](docs/support-matrix.md) — Platform and backend verification matrix
- [`docs/security.md`](docs/security.md) — Security architecture and threat model
- [`docs/testing.md`](docs/testing.md) — Testing strategy and acceptance criteria

## License

Copyright 2026 NidusByte Contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
