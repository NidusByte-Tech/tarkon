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
  <a href="https://github.com/berksemerci/nidusbyte/releases/latest"><img src="https://img.shields.io/github/v/release/berksemerci/nidusbyte?include_prereleases&style=flat-square&color=0D9488&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/berksemerci/nidusbyte/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/berksemerci/nidusbyte/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-0D9488?style=flat-square" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Platforms-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS%20Apple%20Silicon-1C242E?style=flat-square" alt="Target Platforms" />
  <a href="https://buymeacoffee.com/berksemerci"><img src="https://img.shields.io/badge/Support-Buy%20Me%20a%20Coffee-E2B969?style=flat-square&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Stable-CE422B?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=141311" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Inference-llama.cpp-1C242E?style=flat-square" alt="llama.cpp" />
  <img src="https://img.shields.io/badge/Catalog-Hugging%20Face%20Hub-FFD21E?style=flat-square&logo=huggingface&logoColor=141311" alt="Hugging Face Hub" />
</p>

---

## Rooted in Anatolia. Built for Local Intelligence.

**NidusByte** is a free, open-source, cross-platform desktop application for discovering, installing, optimizing, running, and managing local AI models directly on your own machine — with **zero telemetry**, **no mandatory account**, and **full control over internet access**.

- **Nidus** *(Latin)*: *Nest* — **Byte**: *Unit of digital information*. Together, they represent intelligence finding a home directly on the user's device.
- The **Anatolian Wild Sheep** emblem represents adaptability, resilience, and a grounded connection to one's native environment.

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="NidusByte Overview Workspace" width="880" />
  <br />
  <em>Central Overview workspace with real hardware telemetry, installed models, download queue, and Local API status.</em>
</p>

---

## Feature Walkthrough

### 1. Dynamic Hugging Face Discovery & Local Model Store
Search the official **Hugging Face Hub API** live (no hardcoded model lists, no HTML scraping) with automatic hardware-aware categorization (**Recommended**, **Compatible**, **Incompatible**), dedicated **Model Detail** & **5-step Installation Roadmap** modals, resumable SHA-256 verified downloads, local `.gguf` import, and air-gapped offline bundle export/import.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/discover.jpg" alt="Discover Models on Hugging Face Hub" />
      <p align="center"><em>Dynamic Hugging Face discovery with Recommended / Compatible / Incompatible tabs</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/my-models.jpg" alt="My Models and Offline Bundles" />
      <p align="center"><em>Local model store with SHA-256 verification, offline bundle export/import, and revision checks</em></p>
    </td>
  </tr>
</table>

### 2. Local Chat Playground (`llama.cpp`) & Real Hardware Diagnostics
Run downloaded GGUF models completely offline on `127.0.0.1` via a verified `llama-server` runtime (with one-click `llama.cpp` installer and automatic WinGet/Homebrew discovery). Inspect real CPU instruction sets, RAM, discrete GPUs/VRAM, and Apple Silicon unified memory without fabricated specs.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/playground.jpg" alt="NidusByte Local Chat Playground" />
      <p align="center"><em>Local streaming chat on CUDA (<code>127.0.0.1</code>) with Eco / Balanced / Performance profiles</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/hardware.jpg" alt="Real Hardware Scanner" />
      <p align="center"><em>Real CPU, RAM, NVIDIA CUDA / Intel Vulkan GPU, and driver diagnostics</em></p>
    </td>
  </tr>
</table>

### 3. Reproducible Benchmarks & Opt-In Loopback Local API
Measure repeatable TTFT and token generation speed (`1 warmup + 3 measured runs`) on your hardware, and optionally expose a Bearer-authenticated, rate-limited OpenAI-compatible gateway strictly bound to `127.0.0.1` (disabled by default).

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/benchmark.jpg" alt="Standard Local Benchmark" />
      <p align="center"><em>Standardized 1 warmup + 3 measured runs local benchmark runner</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/api-server.jpg" alt="Opt-In Loopback Local API Server" />
      <p align="center"><em>Loopback-only (<code>127.0.0.1</code>) OpenAI-compatible API with Bearer auth &amp; rate limiting</em></p>
    </td>
  </tr>
</table>

### 4. Flexible Network Control, Paper & Ink Themes & GitHub Release Updates
Switch seamlessly between Turkish (`TR`) and English (`EN`), Dark Night Ink and Light Archival Paper e-book themes, toggle Offline Mode at any time, store optional Hugging Face tokens in the OS Keychain, and check GitHub Releases from the dedicated **About** page.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/settings.jpg" alt="Settings — Appearance, Offline Mode, and HF Token" />
      <p align="center"><em>Language, Paper &amp; Ink theme, Offline Mode, and OS Keychain HF token settings</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/about.jpg" alt="About NidusByte and GitHub Release Updates" />
      <p align="center"><em>Dedicated About page with GitHub Releases update checker, license, and project links</em></p>
    </td>
  </tr>
</table>

---

## Tech Stack & Architecture

| Layer | Technologies |
|---|---|
| **Desktop Shell** | [Tauri v2](https://v2.tauri.app/) (frameless window, least-privilege capabilities, typed IPC commands & events) |
| **Core Backend** | **Rust** (`tokio`, `reqwest`, `serde`, `sysinfo`, `sha2`, `keyring`, `futures-util`) |
| **Frontend UI** | **React 19** + **TypeScript** (strict) + **Vite 8** + **Tailwind CSS v4** + `lucide-react` + `i18next` |
| **Typography (Offline Bundled)** | **Plus Jakarta Sans** (Display), **IBM Plex Sans** (UI), **IBM Plex Mono** (Technical & Code) |
| **Local Inference Engine** | Verified [`llama.cpp`](https://github.com/ggml-org/llama.cpp) (`llama-server`, loopback `127.0.0.1` only) |
| **Model Catalog** | Official [Hugging Face Hub API](https://huggingface.co/docs/hub/api) (sole online source) |
| **Security & Supply Chain** | OS Credential Store (`keyring`), SHA-256 digest checks, GGUF header validation, CycloneDX SBOM (`sbom.cdx.json`) |
| **Testing & CI/CD** | **Vitest** + Testing Library (Frontend), **Cargo Test** + **Clippy (`-D warnings`)** (Rust), 3-platform **GitHub Actions** |

```text
React 19 / TypeScript UI (src/)
        │
        │  Typed Tauri IPC Commands & Events (download:*, runtime:*, inference:*)
        ▼
Rust Core (src-tauri/src/)
  ├── domain/      Pure hardware, catalog, compatibility, download & runtime logic
  ├── services/    Catalog cache, resumable downloader, runtime supervisor, updater, local API
  ├── adapters/    OS hardware probes, Hugging Face API client, llama.cpp process & SSE adapter
  └── security/    Path traversal guards, secret redaction, OS keychain integration
```

---

## Brand Palette

Turquoise — rooted in Anatolian heritage — is balanced with natural olive tones and warm e-book **Paper & Ink** surfaces designed for long-session readability and **WCAG 2.2 AA** contrast compliance.

| Swatch | Token | HEX | Usage |
|---|---|---|---|
| ![#30D5C8](https://img.shields.io/badge/%20-30D5C8?style=flat-square&color=30D5C8) | **Nidus Turquoise** | `#30D5C8` | Primary brand accent (dark theme) |
| ![#0D9488](https://img.shields.io/badge/%20-0D9488?style=flat-square&color=0D9488) | **Deep Turquoise** | `#0D9488` | WCAG-accessible primary accent (light paper theme) |
| ![#A4AD80](https://img.shields.io/badge/%20-A4AD80?style=flat-square&color=A4AD80) | **Nidus Olive** | `#A4AD80` | Secondary accent & status highlights (dark theme) |
| ![#626D43](https://img.shields.io/badge/%20-626D43?style=flat-square&color=626D43) | **Deep Olive** | `#626D43` | Secondary accent (light paper theme) |
| ![#141311](https://img.shields.io/badge/%20-141311?style=flat-square&color=141311) | **Night Ink Canvas** | `#141311` | Warm charcoal e-book dark background |
| ![#FAF8F4](https://img.shields.io/badge/%20-FAF8F4?style=flat-square&color=FAF8F4) | **Archival Paper** | `#FAF8F4` | Warm e-book light paper background |
| ![#EFECE4](https://img.shields.io/badge/%20-EFECE4?style=flat-square&color=EFECE4) | **Soft Cream Ink** | `#EFECE4` | Primary text on dark ink surfaces |
| ![#1A1916](https://img.shields.io/badge/%20-1A1916?style=flat-square&color=1A1916) | **Deep Ink** | `#1A1916` | Primary text on light paper surfaces |

---

## Release Roadmap (`v0.1.0` → `v1.0.0`)

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for the complete milestone specification.

| Version | Milestone |
|---|---|
| **`v0.1.0`** | First 3-platform desktop release (Windows x64, Linux x64, macOS Apple Silicon + SHA-256 + CycloneDX SBOM) |
| **`v0.2.0`** | Persistent chat history, System Prompt presets, local document context (`.md/.txt/.pdf/.csv`), per-model settings, `llama.cpp` version manager |
| **`v0.3.0`** | Multimodal Vision (`mmproj`) model support + one-click IDE/SDK Local API templates |
| **`v0.4.0`** | Native system app integration (System Tray, Autostart, global quick-chat hotkey, `.gguf` file association) |
| **`v0.5.0`** | Beyond GGUF: additional local model formats & backends (`safetensors`, ONNX, MLX) |
| **`v0.6.0`** | Local fine-tuning & LoRA studio (`JSONL` training datasets, `--lora` execution, custom assistant profiles) |
| **`v0.7.0`** | Opt-in Local Network (LAN) Web UI with PIN/Token auth, QR pairing, and multi-device browser access |
| **`v0.8.0`** | Complete workspace backup, verified archive export/import, and air-gapped migration |
| **`v0.9.0`** | Standalone `nidusbyte` CLI (`scan`, `models`, `pull`, `run`, `serve`, `backup`) |
| **`v1.0.0`** | General availability: OS code signing & notarization + `winget`, `Homebrew Cask`, and `Flathub` packages |

---

## Download & Installation

Prebuilt native installers for **Windows x64** (`.exe` / `.msi`), **Linux x64** (`.deb` / `.AppImage`), and **macOS Apple Silicon** (`.dmg`) — along with `SHA256SUMS` and `sbom.cdx.json` — are published on the [**GitHub Releases**](https://github.com/berksemerci/nidusbyte/releases) page.

> End users installing packaged native binaries do **not** need Node.js, Rust, Python, Docker, or compilers.

---

## Development Setup

### Prerequisites
- **Node.js 22+** (with `corepack` enabled for `pnpm`)
- **Rust stable toolchain** (`rustup`, `rustc`, `cargo`)
- **Windows x64:** Visual Studio C++ Build Tools (or MinGW-w64) + WebView2 Runtime
- **Linux x64 (Debian/Ubuntu):** `build-essential`, `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`
- **macOS Apple Silicon:** Xcode Command Line Tools (`xcode-select --install`)

### Commands

```bash
# Install dependencies
corepack pnpm install

# Frontend checks & build
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build

# Rust checks & tests
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Launch desktop app in development mode
corepack pnpm tauri dev
```

---

## Documentation

- [`docs/ROADMAP.md`](docs/ROADMAP.md) — `v0.1.0` → `v1.0.0` release roadmap
- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Technical specification and architecture
- [`docs/adr/`](docs/adr/) — Architecture Decision Records (ADRs)
- [`docs/support-matrix.md`](docs/support-matrix.md) — Platform and hardware verification matrix
- [`docs/security.md`](docs/security.md) — Security architecture and threat model
- [`docs/testing.md`](docs/testing.md) — Automated testing strategy
- [`docs/release-checklist.md`](docs/release-checklist.md) — QA and code-signing checklist
- [`CHANGELOG.md`](CHANGELOG.md) — Release history
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — Third-party licenses & bundled fonts

---

## Support & License

If you find **NidusByte** useful, you can support ongoing open-source development:

<p>
  <a href="https://buymeacoffee.com/berksemerci">
    <img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-berksemerci-E2B969?style=for-the-badge&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" />
  </a>
</p>

Developed by **Berk Semerci** and NidusByte Contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
