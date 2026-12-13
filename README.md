<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/primary-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/primary-light.png" />
    <img src="assets/brand/primary-dark.png" alt="NidusByte — Native by Nature. Intelligent by Design." width="420" />
  </picture>
</p>

<h3 align="center">Local-first AI workspace for hardware-aware model discovery, installation, fine-tuning workflows, and offline execution</h3>

<p align="center">
  <strong>Native by Nature. Intelligent by Design.</strong>
</p>

<p align="center">
  <a href="https://github.com/berksemerci/nidusbyte/releases/latest"><img src="https://img.shields.io/github/v/release/berksemerci/nidusbyte?include_prereleases&style=flat-square&color=30D5C8&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/berksemerci/nidusbyte/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/berksemerci/nidusbyte/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-59643C?style=flat-square" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Platforms-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS%20Apple%20Silicon-1F2426?style=flat-square" alt="Target Platforms" />
  <a href="https://buymeacoffee.com/berksemerci"><img src="https://img.shields.io/badge/Support-Buy%20Me%20a%20Coffee-E2B969?style=flat-square&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Stable-CE422B?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=141311" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Backends-llama.cpp%20%7C%20ONNX%20%7C%20MLX-1F2426?style=flat-square" alt="Backends" />
  <img src="https://img.shields.io/badge/Catalog-Hugging%20Face%20Hub-FFD21E?style=flat-square&logo=huggingface&logoColor=141311" alt="Hugging Face Hub" />
</p>

---

## Rooted in Anatolia. Built for Local Intelligence.

**NidusByte** is a free, open-source, cross-platform desktop application — and standalone CLI (`nidusbyte-cli`) — for discovering, verifying, installing, optimizing, running, and managing local AI models directly on your own hardware. It ships with **zero telemetry**, **no mandatory account**, **strict loopback/private-LAN security**, and **instant Offline Mode control**.

- **Nidus** *(Latin)*: *Nest* — **Byte**: *Unit of digital information*. Together, they represent intelligence finding a native home on your device.
- The **Anatolian Wild Sheep** emblem symbolizes adaptability, resilience, and grounded independence.

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="NidusByte Overview Command Center" width="880" />
  <br />
  <em>Overview Command Center with live hardware donut telemetry (RAM, GPU VRAM, Disk), hardware badges, top installed models, and Download / Local API / LAN Web Studio status cards.</em>
</p>

---

## Feature Walkthrough

### 1. Multi-Format Hugging Face Discovery, License Manager & Resumable Downloads
- **Dynamic Hugging Face Hub API** search with format filters (**GGUF**, **Safetensors**, **ONNX**, **MLX**), cursor pagination, and real hardware-aware categorization (**Recommended**, **Compatible**, **Incompatible**).
- **NidusByte License Manager:** Every Discover card displays its license badge; downloading requires explicit confirmation in a pre-download **Model License Modal** showing commercial/personal usage rights, gated/compliance warnings, full license links, and a local acceptance log.
- **Modern Downloads Manager:** 4-column KPI strip (Active Queue, Live Speed, Completed, Total Volume), Active / History tabs, live ETA calculation, SHA-256 verification badges, pause/resume/cancel, and installed model history.
- **Drag-and-Drop & Air-Gapped Bundles:** Drag `.gguf`, `.safetensors`, or `.onnx` files directly into NidusByte, or export/import SHA-256 verified offline model bundles without internet access.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/discover.jpg" alt="Discover Models on Hugging Face Hub" />
      <p align="center"><em>Multi-format Hugging Face discovery with hardware compatibility tabs &amp; license badges</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/my-models.jpg" alt="My Models, LoRA Profiles, and Offline Bundles" />
      <p align="center"><em>Local model store with direct Hugging Face links, GGUF inspector, LoRA profiles &amp; offline bundles</em></p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/downloads.jpg" alt="Modern Downloads Manager & Model History" width="760" />
  <br />
  <em>Modern Downloads Manager with live KPI telemetry, Active/History tabs, ETA, and SHA-256 verified install history.</em>
</p>

### 2. Offline Playground, Document/Vision Analysis & Real Hardware Dashboard
- **Offline Chat Studio:** Persistent multi-session chat history, rich Markdown & clean math formatting, quick-start prompts, per-model parameter persistence, **document context** (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`, code), **multimodal vision (`mmproj`)** image attachments, and direct **`--lora` adapter** execution.
- **Custom Assistants & Dataset Curation:** Create reusable system-prompt + LoRA assistant profiles and curate local JSONL training datasets directly from conversations with a copyable `llama-finetune` command.
- **Real Hardware Telemetry Dashboard:** Measures real CPU cores/ISA (`AVX2`, `FMA`, `NEON`), **RAM capacity + DDR generation + speed (MHz) + manufacturer/model**, discrete GPU VRAM & drivers / Apple Silicon unified memory, **Target Storage media type (`NVMe SSD`, `SATA SSD`, `HDD`) + drive model**, and detected inference backends (`llama.cpp`, `ONNX Runtime`, `MLX`).

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/playground.png" alt="NidusByte Local Chat Playground" />
      <p align="center"><em>Offline streaming chat (<code>127.0.0.1</code>) with Eco / Balanced / Performance profiles, document &amp; image context</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/hardware.jpg" alt="Real Hardware Telemetry Dashboard" />
      <p align="center"><em>Real CPU, RAM (DDR/MHz), GPU VRAM, NVMe/SSD/HDD, and inference backend diagnostics</em></p>
    </td>
  </tr>
</table>

### 3. Reproducible Benchmarks, Loopback Local API & Opt-In LAN Web Studio
- **Standardized Local Benchmarks:** Repeatable `1 warmup + 3 measured runs` measuring TTFT and tokens/sec on your real hardware.
- **Loopback Local API Gateway (`127.0.0.1`):** Disabled by default; Bearer-authenticated, rate-limited, CORS-scoped **full OpenAI-compatible** endpoints (`/v1/models`, `/v1/chat/completions` with real-time **SSE streaming**, `/v1/completions`, and `/v1/embeddings`) with copyable **cURL**, **VS Code (Continue/Cline)**, **Python**, and **Node.js** snippets.
- **Opt-In Private LAN Web Studio:** Disabled by default; binds strictly to your detected private RFC-1918 LAN IPv4 (**never `0.0.0.0`**) with 6-digit PIN + Bearer auth, per-IP rate limiting, active client tracking, and a self-contained offline responsive Web UI featuring Dark/Light corporate themes and rich Markdown/math rendering.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/benchmark.jpg" alt="Standard Local Benchmark" />
      <p align="center"><em>Standardized 1 warmup + 3 measured runs local benchmark runner</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/api-server.jpg" alt="Loopback Local API Server & LAN Web Studio" />
      <p align="center"><em>Loopback OpenAI-compatible API &amp; opt-in PIN-protected private LAN Web Studio</em></p>
    </td>
  </tr>
</table>

### 4. Native System Integration, Verified Backups, Command Palette & Corporate Themes
- **System Integration:** Minimize-to-System-Tray, opt-in OS login autostart, `.gguf` file association, dynamic theme-synchronized taskbar/tray icons, and floating **`Ctrl+K` Command Palette**.
- **SHA-256 Workspace Backup & Restore:** Export and verify complete workspace backups (settings, chats, assistants, model preferences, benchmarks, license acceptances, JSONL dataset) while strictly excluding OS keychain secrets.
- **Bilingual & Dual Corporate Themes:** Instant Turkish (`TR`) / English (`EN`) switching, **Dark Ink** (pure corporate turquoise accents) and **Soft Paper Light** (low-glare archival paper with pure corporate olive accents), plus GitHub Releases update checking in **About**.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/settings.jpg" alt="Settings — Appearance, System Integration, Offline Mode, Backup, and HF Token" />
      <p align="center"><em>Language, Corporate Themes, System Tray/Autostart, Offline Mode, Workspace Backup &amp; OS Keychain HF token</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/about.jpg" alt="About NidusByte and GitHub Release Updates" />
      <p align="center"><em>Dedicated About page with GitHub Releases update checker, license, and project links</em></p>
    </td>
  </tr>
</table>

---

## Standalone Headless CLI (`nidusbyte-cli`)

NidusByte also builds a standalone headless Rust CLI (`src-tauri/src/bin/nidusbyte-cli.rs`) with machine-readable `--json` output for scripting and server/CI workflows:

```bash
nidusbyte-cli scan --json
nidusbyte-cli backends --json
nidusbyte-cli models
nidusbyte-cli inspect path/to/model.gguf --json
nidusbyte-cli assistants
nidusbyte-cli backup export ./nidusbyte-backup
nidusbyte-cli backup restore ./nidusbyte-backup
```

---

## Tech Stack & Architecture

| Layer | Technologies |
|---|---|
| **Desktop Shell** | [Tauri v2](https://v2.tauri.app/) (frameless window, system tray, drag-and-drop, least-privilege capabilities, typed IPC) |
| **Core Backend & CLI** | **Rust** (`tokio`, `reqwest`, `serde`, `sysinfo`, `sha2`, `keyring`, `futures-util`, pure-Rust GGUF v2/v3 parser) |
| **Frontend UI** | **React 19** + **TypeScript** (strict) + **Vite 8** + **Tailwind CSS v4** + `lucide-react` + `i18next` |
| **Typography (Offline Bundled)** | **Plus Jakarta Sans**, **IBM Plex Sans**, **IBM Plex Mono**, **Inter**, **Space Grotesk**, **JetBrains Mono** (SIL OFL-1.1, verbatim licenses in `licenses/fonts/`) |
| **Inference Backends** | Verified [`llama.cpp`](https://github.com/ggml-org/llama.cpp) (`llama-server`, loopback `127.0.0.1`, HTTPS + SHA-256 + Zip-Slip protected installer), plus real `ONNX Runtime` & `MLX` detection |
| **Model Catalog** | Official [Hugging Face Hub API](https://huggingface.co/docs/hub/api) (sole online source) |
| **Security & Supply Chain** | OS Credential Store (`keyring`), OS CSPRNG (`getrandom`) PIN/token generation, constant-time auth checks, SHA-256 verification, GGUF/Safetensors header validation, revision-bound model license enforcement, CycloneDX SBOM, automated transitive license audit (`pnpm audit:licenses`) |
| **Testing & CI/CD** | **Vitest** + Testing Library (Frontend), **Cargo Test** + **Clippy (`-D warnings`)** (Rust), 3-platform **GitHub Actions** |

```text
React 19 / TypeScript UI (src/)  ◄── Typed Tauri IPC Commands & Events ──►  Rust Core (src-tauri/src/)
                                                                              ├── domain/    Hardware, catalog, compatibility, downloads, runtime
                                                                              ├── services/  Catalog, downloader, runtime, chats, assistants,
                                                                              │              gguf_inspect, licenses, api_server, lan_web, backup, system
                                                                              ├── adapters/  OS hardware probes, HF API, llama.cpp, multi-backend discovery
                                                                              ├── security/  Path traversal guards, secret redaction, OS keychain
                                                                              └── bin/       Standalone nidusbyte-cli
```

---

## Brand Palette

NidusByte separates its two corporate identities cleanly: **Dark Ink** uses exclusively corporate turquoise/blue accents (zero green), while **Soft Paper Light** uses exclusively corporate olive green accents (zero blue) on a low-glare matte stone surface — both meeting **WCAG 2.2 AA** contrast standards.

| Swatch | Token | HEX | Usage |
|---|---|---|---|
| ![#30D5C8](https://img.shields.io/badge/%20-30D5C8?style=flat-square&color=30D5C8) | **Corporate Turquoise** | `#30D5C8` | Primary brand accent (Dark Ink theme) |
| ![#78B7CF](https://img.shields.io/badge/%20-78B7CF?style=flat-square&color=78B7CF) | **Corporate Sky** | `#78B7CF` | Secondary accent (Dark Ink theme) |
| ![#59643C](https://img.shields.io/badge/%20-59643C?style=flat-square&color=59643C) | **Corporate Olive** | `#59643C` | Primary brand accent (Soft Paper Light theme) |
| ![#758055](https://img.shields.io/badge/%20-758055?style=flat-square&color=758055) | **Soft Olive** | `#758055` | Secondary accent (Soft Paper Light theme) |
| ![#1F2426](https://img.shields.io/badge/%20-1F2426?style=flat-square&color=1F2426) | **Ink Charcoal Canvas** | `#1F2426` | Matte slate-charcoal dark canvas |
| ![#DCD9D2](https://img.shields.io/badge/%20-DCD9D2?style=flat-square&color=DCD9D2) | **Soft Stone Paper** | `#DCD9D2` | Low-glare archival paper light canvas |
| ![#E6E4DE](https://img.shields.io/badge/%20-E6E4DE?style=flat-square&color=E6E4DE) | **Uncoated Paper Ink** | `#E6E4DE` | Primary text on dark ink surfaces |
| ![#1D1F20](https://img.shields.io/badge/%20-1D1F20?style=flat-square&color=1D1F20) | **Matte Charcoal Ink** | `#1D1F20` | Primary text on light paper surfaces |

---

## Release Roadmap (`v0.1.0` → `v2.0.0`)

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for the complete milestone specification.

| Version | Status | Milestone |
|---|---|---|
| **`v0.1.0`** | Released | First 3-platform desktop release (Windows x64, Linux x64, macOS Apple Silicon + SHA-256 + CycloneDX SBOM) |
| **`v0.2.0`** | Implemented | Persistent chat history, System Prompt presets, local document context (`.md/.txt/.pdf/.docx/.csv`), per-model settings, `llama.cpp` installer |
| **`v0.3.0`** | Implemented | Multimodal Vision (`mmproj`) model support + one-click IDE/SDK Local API templates (cURL, VS Code, Python, Node.js) |
| **`v0.4.0`** | Implemented | Native system app integration (System Tray, Autostart, `Ctrl+K` Command Palette, `.gguf` file association) |
| **`v0.5.0`** | Implemented | Multi-format & multi-backend support (`GGUF`, `Safetensors`, `ONNX`, `MLX`) with real backend discovery & header validation |
| **`v0.6.0`** | Implemented | Local LoRA & Custom Assistants Studio (`--lora` execution, pure-Rust GGUF v2/v3 metadata inspector, JSONL training dataset) |
| **`v0.7.0`** | Implemented | Opt-in Private LAN Web Studio (RFC-1918 bind only, 6-digit PIN + Bearer auth, Markdown/math UI, active clients) |
| **`v0.8.0`** | Implemented | SHA-256 verified full workspace backup & restore + air-gapped offline model bundles |
| **`v0.9.0`** | Implemented | Standalone headless `nidusbyte-cli`, NidusByte License Manager, real RAM DDR / NVMe-SSD-HDD telemetry, redesigned Overview/Hardware/Downloads UI |
| **`v1.0.0`** | Superseded | General availability baseline (superseded by `v1.0.1` for licensing & compliance updates) |
| **`v1.0.1`** | Superseded | Initial P0/P1 licensing & legal documentation release (superseded by `v1.0.2`) |
| **`v1.0.2`** | Superseded | Licensing, distribution & security hardening baseline (superseded by `v1.0.3`) |
| **`v1.0.3`** | Released | Backend upstream Hugging Face license verification, RAIL/AUP policy alignment, and per-platform verbatim notice/SBOM bundling |
| **`v1.1.0`** | **Current** | **Hardware Intelligence:** quant-aware & exact GGUF KV-cache modeling, multi-GPU tensor-split VRAM aggregation, exact `--n-gpu-layers` offload estimation, max safe context calculation, and Hardware Intelligence dashboard |
| **`v1.2.0` – `v2.0.0`** | Planned | Multi-Backend Inference (`v1.2`), Local Knowledge / RAG (`v1.3`), Auto Optimization (`v1.4`), Local Training (`v1.5`), MCP Integration (`v1.6`), and `v2.0.0` Local AI Platform |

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

- [`docs/ROADMAP.md`](docs/ROADMAP.md) — `v0.1.0` → `v2.0.0` release roadmap
- [`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md) — Technical specification and architecture
- [`docs/adr/`](docs/adr/) — Architecture Decision Records (ADRs)
- [`docs/support-matrix.md`](docs/support-matrix.md) — Platform and hardware verification matrix
- [`docs/security.md`](docs/security.md) — Security architecture and threat model
- [`docs/testing.md`](docs/testing.md) — Automated testing strategy
- [`docs/release-checklist.md`](docs/release-checklist.md) — QA and code-signing checklist
- [`CHANGELOG.md`](CHANGELOG.md) — Release history
- [`LICENSE`](LICENSE) & [`NOTICE`](NOTICE) — Apache-2.0 license and attribution notice
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — Complete third-party licenses & bundled OFL-1.1 font notices
- [`MODEL_LICENSE_POLICY.md`](MODEL_LICENSE_POLICY.md) — Model license separation, acceptance & offline export policy
- [`PRIVACY.md`](PRIVACY.md) — Zero-telemetry local-first privacy policy (KVKK / GDPR aligned)
- [`DISCLAIMER.md`](DISCLAIMER.md) — Warranty disclaimer & limitation of liability
- [`TRADEMARKS.md`](TRADEMARKS.md) — NidusByte brand & trademark policy
- [`SECURITY.md`](SECURITY.md) — Vulnerability disclosure policy
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Contribution guidelines & quality bar

---

## Support & License

If you find **NidusByte** useful, you can support ongoing open-source development:

<p>
  <a href="https://buymeacoffee.com/berksemerci">
    <img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-berksemerci-E2B969?style=for-the-badge&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" />
  </a>
</p>

Developed by **Berk Semerci** and NidusByte Contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
