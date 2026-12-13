<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/primary-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/primary-light.png" />
    <img src="assets/brand/primary-dark.png" alt="NidusByte — Native by Nature. Intelligent by Design." width="420" />
  </picture>
</p>

<h3 align="center">Local AI model discovery, installation, optimization, and management platform</h3>

<p align="center">
  <strong>Native by Nature. Intelligent by Design.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-0D9488?style=flat-square" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Release-v0.1.0%20(Stages%200--9)-0D9488?style=flat-square" alt="v0.1.0 Stages 0-9 Complete" />
  <img src="https://img.shields.io/badge/Platforms-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS%20Apple%20Silicon-1C242E?style=flat-square" alt="Target Platforms" />
  <img src="https://img.shields.io/badge/Models-Hugging%20Face%20Hub-30D5C8?style=flat-square&logoColor=0D1117" alt="Hugging Face Hub" />
</p>

---

## Rooted in Anatolia. Built for Local Intelligence.

**NidusByte** is a free, open-source, cross-platform desktop application that enables users to discover, install, optimize, run, and manage local AI models on their own computers without technical friction.

- **Nidus** *(Latin)*: *Nest* — **Byte**: *Unit of digital information*. Together, they symbolize intelligence finding a home directly on the user's device.
- The **Anatolian Wild Sheep** emblem represents adaptability, resilience, and a grounded connection to one's native environment.

> **Project Status:** **Stages 0–9 Complete (`v0.1.0` Pre-Release)** — All planned MVP & v1.0 modules (Hardware Scanner, Hugging Face Catalog, Compatibility Engine, Resumable Downloads, Local Model Store, Loopback `llama.cpp` Runtime & Playground, Local Benchmark, Opt-in Loopback Local API, Verified Offline Export/Import Bundles, Revision Updates, and 3-Platform Draft Packaging + CycloneDX SBOM) are implemented and tested. See [`docs/release-checklist.md`](docs/release-checklist.md) for real-device QA and code signing prerequisites prior to `v1.0.0`.

---

## Core Principles

| Principle | Approach |
|---|---|
| **Hardware First** | Real CPU, GPU, RAM, VRAM/unified memory, and storage capacity are measured before recommending models and quantizations. |
| **Local First & Flexible Network Control** | Installed models run locally on-device; users freely choose whether internet access is enabled (online) or blocked (offline) during installation and usage. |
| **Privacy by Design** | No mandatory accounts, no telemetry, no remote inference, no remote fonts, and no unauthorized data transfer. |
| **Open Source** | Distributed free and open source under [Apache-2.0](LICENSE). Model weights remain governed by their upstream licenses. |

---

## How It Works

**Discover. Install. Optimize. Run.**

1. **Scan Hardware** — Measure local CPU, GPU, RAM, VRAM/unified memory, and target disk capacity.
2. **Discover Models** — Query the official **Hugging Face Hub API** dynamically (no hardcoded model lists, no HTML scraping).
3. **Evaluate Compatibility** — Assess GGUF format, memory/KV budget, and runtime support with transparent reasoning.
4. **Install & Configure** — Resumable, integrity-verified downloads (or local GGUF/offline imports) with tailored resource profiles (`Eco`, `Balanced`, `Performance`, `Custom`).
5. **Test & Run** — Execute models locally via a verified `llama.cpp` runtime with a built-in Playground and benchmarking.

---

## Planned Modules & Roadmap

| Module | Function | Target |
|---|---|---|
| **Hardware Scanner** | Real CPU, GPU, RAM/VRAM, unified memory, and disk inspection | MVP (Stage 1) |
| **Model Explorer (Discover)** | Hugging Face search, filters, model cards, and artifact details | MVP (Stage 2) |
| **Compatibility Engine** | Hard-gate checks, memory/KV estimation, and explainable scoring | MVP (Stage 3) |
| **Download & Model Manager** | Queue, pause/resume, SHA-256 verification, atomic install, and local GGUF import | MVP (Stage 4) |
| **Runtime Manager & Auto Config** | Verified `llama.cpp` (`llama-server`) supervision and auto-tuned profiles | MVP (Stage 5) |
| **Playground** | Local, offline-capable streaming chat verification interface | MVP (Stage 5–6) |
| **Benchmark & Local API** | Reproducible TTFT / tokens/s benchmarks and opt-in `127.0.0.1` API gateway | v1.0 (Stage 7) |
| **Offline Manager & Updates** | Verified offline export/import bundles, revision updates, and rollback | v1.0 (Stage 8) |

---

## Brand Identity & Visual Standard

Turquoise — closely associated with Turkish heritage — is balanced with natural Anatolian olive tones. The interface avoids unnecessary neon, glow, or heavy gradients and targets **WCAG 2.2 AA** contrast compliance across both dark and light themes.

<p align="center">
  <img src="assets/brand/palette.png" alt="NidusByte Color Palette" width="760" />
</p>

| Token | HEX | Usage |
|---|---|---|
| **Nidus Turquoise** | `#30D5C8` | Primary brand and dark-theme action accent |
| **Nidus Olive** | `#A4AD80` | Secondary accent and badge highlights |
| **Deep Turquoise** | `#0D9488` | WCAG-accessible primary accent on light surfaces |
| **Deep Olive** | `#626D43` | WCAG-accessible secondary accent on light surfaces |
| **Carbon Black** | `#0D1117` | Dark-theme canvas / light-theme primary text |
| **Graphite** | `#1C242E` | Dark-theme card and panel surface |
| **Soft Ivory** | `#F3F5EF` | Light-theme canvas / dark-theme primary text |
| **Titanium Gray** | `#94A3B8` | Secondary and muted text |

**Typography (Locally Bundled — Zero CDN):**
- **Headings:** Space Grotesk
- **UI:** Inter
- **Technical Data / Code:** JetBrains Mono

For full visual guidelines, see [`docs/NidusByte_Marka_Kilavuzu.pdf`](docs/NidusByte_Marka_Kilavuzu.pdf) and [`docs/NidusByte_Kurumsal_Tanitim.pdf`](docs/NidusByte_Kurumsal_Tanitim.pdf).

---

## Technical Architecture & Target Platforms

- **Desktop Shell & Core:** Tauri 2 + Rust (`src-tauri/`)
- **Frontend:** React + TypeScript (strict) + Vite + Tailwind CSS (`src/`)
- **Package Manager:** `pnpm` (via Corepack)
- **IPC:** Typed Tauri commands and events (`src/lib/ipc/` ↔ `src-tauri/src/commands/`)
- **Localization:** Turkish (`tr`) and English (`en`)
- **Initial Target Matrix:** **Windows x64**, **Linux x64**, **macOS Apple Silicon** (`aarch64-apple-darwin`)

See [`docs/support-matrix.md`](docs/support-matrix.md) for current verification status.

---

## Development Setup

> End users will install packaged native binaries and will **not** need Node.js, Rust, Python, Docker, or compilers.

### Common Prerequisites
- Node.js 22+ (with Corepack for `pnpm`)
- Rust stable toolchain (`rustup`, `rustc`, `cargo`)

### Platform Build Prerequisites
- **Windows x64:** Visual Studio C++ Build Tools (or compatible Rust Windows toolchain) and WebView2 Runtime
- **Linux x64 (Debian/Ubuntu):** `build-essential`, `curl`, `wget`, `file`, `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libwebkit2gtk-4.1-dev`
- **macOS Apple Silicon:** Xcode Command Line Tools (`xcode-select --install`)

### Commands

```bash
# Install dependencies
corepack pnpm install

# Frontend checks
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build

# Rust checks and tests
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Run desktop app in development mode
corepack pnpm tauri dev
```

---

## Documentation

- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Technical specification and phased roadmap
- [`docs/NidusByte_Kurumsal_Tanitim.pdf`](docs/NidusByte_Kurumsal_Tanitim.pdf) — Corporate overview presentation
- [`docs/NidusByte_Marka_Kilavuzu.pdf`](docs/NidusByte_Marka_Kilavuzu.pdf) — Brand identity guidelines
- [`docs/adr/`](docs/adr/) — Architecture Decision Records (ADRs)
- [`docs/support-matrix.md`](docs/support-matrix.md) — Platform and backend verification matrix
- [`docs/security.md`](docs/security.md) — Security architecture and threat model
- [`docs/testing.md`](docs/testing.md) — Testing strategy
- [`docs/release-checklist.md`](docs/release-checklist.md) — Real-device QA & signing blockers for `v1.0.0`
- [`CHANGELOG.md`](CHANGELOG.md) — Full stage-by-stage release history
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — Third-party licenses & bundled fonts

## License

Copyright 2026 NidusByte Contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
