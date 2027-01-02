<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/primary-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/primary-light.svg" />
    <img src="assets/brand/primary-dark.svg" alt="TARKON (by NidusByte) — Awaken Intelligence." width="420" />
  </picture>
</p>

<h3 align="center">Local-first AI workspace for hardware-aware model discovery, verified installation, fine-tuning workflows, and offline execution</h3>

<p align="center">
  <strong>Awaken Intelligence.</strong> · <em>by NidusByte</em>
</p>

<p align="center">
  <a href="https://github.com/NidusByte-Tech/tarkon/releases/latest"><img src="https://img.shields.io/github/v/release/NidusByte-Tech/tarkon?include_prereleases&style=flat-square&color=133930&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/NidusByte-Tech/tarkon/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NidusByte-Tech/tarkon/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-133930?style=flat-square" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/Platforms-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS%20Apple%20Silicon-1E2927?style=flat-square" alt="Target Platforms" />
  <a href="https://buymeacoffee.com/berksemerci"><img src="https://img.shields.io/badge/Support-Buy%20Me%20a%20Coffee-E2B969?style=flat-square&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Stable-CE422B?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=141311" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Backends-llama.cpp%20%7C%20ONNX%20%7C%20MLX-1E2927?style=flat-square" alt="Backends" />
  <img src="https://img.shields.io/badge/Catalog-Hugging%20Face%20Hub-FFD21E?style=flat-square&logo=huggingface&logoColor=141311" alt="Hugging Face Hub" />
</p>

<p align="center">
  <a href="#feature-walkthrough">Feature Walkthrough</a> ·
  <a href="#standalone-headless-cli-tarkon-cli">CLI</a> ·
  <a href="#tech-stack--architecture">Architecture</a> ·
  <a href="#brand-palette">Brand Palette</a> ·
  <a href="#release-roadmap-v010--v200">Roadmap</a> ·
  <a href="#download--installation">Download</a> ·
  <a href="#development-setup">Development</a>
</p>

---

## Ancient Power. Modern Intelligence.

**Tarkon** (by **NidusByte**) is a free, open-source, cross-platform desktop application — and standalone headless CLI (`tarkon-cli`) — for discovering, verifying, installing, benchmarking, and running local AI models directly on your own hardware. It ships with **zero telemetry**, **no mandatory account**, **strict loopback/private-LAN security**, and **instant Offline Mode control**.

- **TARKON** *(Anatolian Core)*: Built under the **NidusByte** umbrella to awaken private, local intelligence directly on your device.
- **Motto**: *Awaken Intelligence.*

<p align="center">
  <img src="docs/screenshots/overview.jpg" alt="Tarkon Overview Command Center" width="900" />
  <br />
  <em>Overview Command Center — live hardware donut telemetry (RAM, GPU VRAM, Storage), installed models, active service status cards, and quick-launch controls.</em>
</p>

### Why Tarkon?

| Pillar | What It Guarantees |
|---|---|
| **Hardware-First Intelligence** | Probes real CPU cores/ISA (`AVX2`, `FMA`, `NEON`), RAM (DDR generation, MHz, DIMM model, swap), discrete GPU VRAM / Apple Silicon unified memory, and storage (`NVMe SSD`, `SATA SSD`, `HDD`). Computes quant-aware GGUF KV-cache footprints, safety margins, and pre-start memory guardrails before launching a model. |
| **Privacy & Security by Architecture** | Zero telemetry, zero remote fonts, zero cloud inference. Local inference and the OpenAI-compatible API bind strictly to `127.0.0.1` by default (never `0.0.0.0`). Opt-in LAN Web UI binds only to a private RFC-1918 IPv4 with OS CSPRNG 6-digit PIN + Bearer auth. Secrets stay in the OS Credential Store (`keyring`). |
| **Verified Supply Chain & Licensing** | Official Hugging Face Hub API only (no scraping). Every download requires explicit confirmation in the pre-download **Model License Modal** with backend upstream metadata verification, HTTP Range resume, SHA-256 verification, and GGUF/Safetensors header validation. |
| **Native Experience & Tooling** | Built with Tauri v2 + Rust core and React 19. Includes Tarkon Dark Forest & Pale Jade corporate themes, instant English (`EN`) / Turkish (`TR`) switching, `Ctrl+K` Command Palette, System Tray, `.gguf` file association, verified workspace backups, and the standalone `tarkon-cli`. |

---

## Feature Walkthrough

### 1. Hardware-Aware Hugging Face Discovery, Install Plan & License Manager
- **Dynamic Hugging Face Hub Search:** Filter by format (**GGUF**, **Safetensors**, **ONNX**, **MLX**), sort by Downloads / Likes / Recent, paginate seamlessly, and inspect real hardware-aware tiers (**Recommended**, **Compatible**, **Incompatible**) with compact live memory badges (`GiB`) and portal-based **Memory Compatibility** breakdown tooltips (separating physical System RAM, OS-reported available RAM, usable RAM budget, and dedicated GPU VRAM budgets for offload/hybrid modes).
- **Model Details & Safety Margins:** Inspect sanitized model cards, revision SHAs, license metadata, and per-quantization compatibility scores (`Eco`, `Balanced`, `Performance`) with real VRAM/RAM safety margins.
- **5-Step Transparent Installation Plan:** Preview disk staging (`.part`), HTTP Range resumable streaming, SHA-256 & GGUF magic header checks, runtime backend/context configuration, and offline readiness before a single byte is downloaded.
- **Authoritative Model License Manager:** Displays commercial and personal usage rights, gated/AUP warnings, and direct upstream license links; requires explicit acceptance verified against Hugging Face Hub metadata before starting any download.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/discover.jpg" alt="Discover Models on Hugging Face Hub" />
      <p align="center"><em>Multi-format Hugging Face discovery with Recommended / Compatible / Incompatible filters &amp; compact memory badges</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/model-details.jpg" alt="Model Details & Hardware Compatibility Scoring" />
      <p align="center"><em>Model Details modal with sanitized model card, Eco / Balanced / Performance profiles &amp; safety margins</em></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/install-plan.jpg" alt="5-Step Transparent Installation Plan" />
      <p align="center"><em>5-step installation roadmap detailing disk staging, resumable download, SHA-256/GGUF verification &amp; runtime setup</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/license-modal.jpg" alt="Pre-Download Model License Modal" />
      <p align="center"><em>Mandatory pre-download Model License Modal with commercial/personal rights &amp; explicit acceptance log</em></p>
    </td>
  </tr>
</table>

### 2. Local Model Store, LoRA Studio & Resumable Downloads
- **My Models & Offline Import:** Manage installed models with direct Hugging Face links, pure-Rust **GGUF v2/v3 metadata inspector**, non-destructive revision update checks, drag-and-drop local `.gguf` / `.safetensors` / `.onnx` import, and SHA-256 verified air-gapped offline bundles.
- **Custom Assistants & LoRA Studio:** Package a base model with an optional local `--lora` adapter (`.gguf`), custom system prompt, and tuned parameters; curate local JSONL training datasets directly from chats with a copyable local training command.
- **Downloads Manager:** 4-column KPI strip (**Active Queue**, **Live Speed**, **Completed**, **Total Volume**), **All / Active / History** tabs, HTTP Range pause/resume/cancel, live ETA, and SHA-256 verified install history. A **download queue** runs 1–4 downloads at once (default 2), shares an optional total **speed limit** between them, and lets a waiting download be **moved to the front**.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/my-models.jpg" alt="My Models, GGUF Inspector, Offline Bundles & LoRA Studio" />
      <p align="center"><em>Local model store with GGUF inspector, offline bundle export/import, Custom Assistants &amp; LoRA Studio</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/downloads.jpg" alt="Resumable Downloads Manager & History" />
      <p align="center"><em>Downloads Manager with live KPI strip, Active/History tabs &amp; SHA-256 verified install history</em></p>
    </td>
  </tr>
</table>

### 3. Offline Playground, Documents, Local Tools & Dedicated AI Engine
- **Offline Chat Playground (`127.0.0.1`) & Floating Spotlight Widget:** Multi-session persistent chat history, shared safe Markdown & clean LaTeX math formatting (`SafeMessageBody`), quick-start prompts, per-model parameter persistence, **Eco / Balanced / Performance** profiles, local **document context** (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`, code), **multimodal vision (`mmproj`)** image attachments, direct **`--lora` adapter** execution, and an opt-in **Floating Spotlight Chat Widget** that minimizes the main window to the tray and seamlessly hands multi-turn conversations back to Playground.
- **Chat History & Message Actions:** Search chats by title or message text, rename, pin, and export a chat as Markdown; regenerate the last answer, edit and resend an earlier message, or branch a new chat from any message.
- **Chat With Your Documents (Knowledge Sources):** Index text files or a whole folder (plain text, Markdown, CSV, JSON, source code; up to 5 MB per file — PDF and Office files are not indexed). Matching passages are found locally with BM25 keyword scoring and handed to the model as numbered sources to cite. No embedding model, no network.
- **Local Tools With Per-Call Approval:** The model can ask for the current time, an exact calculation, a knowledge source search, reading a text file, or listing a folder. Each call is shown with its arguments and runs only after you allow it.
- **Global Widget Shortcut:** A system-wide shortcut (default `Ctrl+Shift+Space`) shows and hides the Ask Local widget; the widget and the Playground share one conversation in both directions.
- **Dedicated AI Engine Page (Multi-Backend Inference):** Unified `RuntimeSupervisor` adapters for **`llama.cpp`** (`GGUF`), **Apple Silicon `MLX LM`** (`MLX` / `Safetensors`), and **`ONNX Runtime GenAI`** (`ONNX`) with strictly `127.0.0.1` loopback binding, backend-specific health probing (`/health` & `/v1/models`), live acceleration telemetry, one-click `llama.cpp` installer, and per-backend **`(i)`** manual installation guide modals.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/playground.jpg" alt="Offline Local Chat Playground" />
      <p align="center"><em>Offline Playground on <code>127.0.0.1</code> answering from a local knowledge source with a numbered citation, plus edit, regenerate &amp; branch actions</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/ai-engine.jpg" alt="Dedicated AI Engine & Runtime Dependencies" />
      <p align="center"><em>Dedicated AI Engine view with live <code>llama.cpp</code> status, detected backends &amp; manual setup steps</em></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/knowledge.jpg" alt="Knowledge Sources — Chat With Your Documents" />
      <p align="center"><em>Knowledge Sources: local text files indexed on-device and matched to each question by keyword</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/local-tools.jpg" alt="Local Tools With Per-Call Approval" />
      <p align="center"><em>Local Tools: every tool call is shown with its arguments and waits for Allow or Deny</em></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/widget-dark.png" alt="Floating Spotlight Chat Widget (Dark Forest)" />
      <p align="center"><em>Opt-in Floating Spotlight Chat Widget — Dark Forest theme</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/widget-light.png" alt="Floating Spotlight Chat Widget (Pale Jade)" />
      <p align="center"><em>Opt-in Floating Spotlight Chat Widget — Pale Jade light theme</em></p>
    </td>
  </tr>
</table>

### 4. Real Hardware Intelligence, Benchmarks & Model Comparison
- **Hardware Telemetry & Intelligence:** Measures real CPU cores/threads and instruction sets (`SSE4.2`, `AVX`, `AVX2`, `FMA`, `NEON`), **RAM capacity, DDR generation, speed (MHz), DIMM model & swap**, discrete **GPU VRAM & driver version** (or Apple Silicon unified memory), **Target Storage media type (`NVMe SSD`, `SATA SSD`, `HDD`) & drive model**, plus multi-GPU tensor-split and `--n-gpu-layers` offload intelligence.
- **Standardized Local Benchmarks:** Repeatable `1 warmup + 3 measured runs` capturing median **TTFT (ms)** and generation throughput (**tok/s**) under explicit hardware, context, and offload conditions, saved locally for comparison.
- **Side-by-Side Model Comparison:** Ask two installed models the same question, one after the other (one model is loaded at a time), and read the answers next to each other with time to first text, total time, and characters per second.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/hardware.jpg" alt="Real Hardware Telemetry Dashboard" />
      <p align="center"><em>Real CPU/ISA, DDR RAM &amp; swap, GPU VRAM, NVMe/SSD/HDD, and Hardware Intelligence diagnostics</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/benchmark.jpg" alt="Standard Local Benchmark Runner" />
      <p align="center"><em>Reproducible 1 warmup + 3 measured runs local benchmark with Median TTFT, tok/s, run history &amp; the side-by-side Model Comparison panel</em></p>
    </td>
  </tr>
</table>

### 5. Loopback Local API Server & Opt-In Private LAN Web Interface
- **Loopback Local API Server (`127.0.0.1`):** Disabled by default. Binds strictly to `127.0.0.1` (LAN / `0.0.0.0` prohibited) with OS CSPRNG Bearer API key rotation, sliding-window rate limiting, explicit CORS allowlist, and full **OpenAI-compatible** endpoints (`/v1/models`, `/v1/chat/completions` with real-time **SSE streaming**, `/v1/completions`, `/v1/embeddings`) plus copy-ready **cURL**, **VS Code (Continue/Cline)**, **Python**, and **Node.js** snippets.
- **Dedicated Opt-In LAN Web Interface:** Disabled by default. Binds strictly to your detected private RFC-1918 LAN IPv4 (**never `0.0.0.0`**) with 6-digit Pairing PIN + Bearer auth, per-IP rate limiting, active client tracking, and a self-contained offline responsive Web UI for phones, tablets, and other devices on your local network.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/api-server.jpg" alt="Loopback OpenAI-Compatible Local API Server" />
      <p align="center"><em>Loopback (<code>127.0.0.1</code>) OpenAI-compatible API Server with Bearer auth, rate limits &amp; SDK templates</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/lan-web.jpg" alt="Opt-In Private LAN Web Interface" />
      <p align="center"><em>Dedicated opt-in Private LAN Web Interface with RFC-1918 binding &amp; 6-digit Pairing PIN</em></p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/lan-web-studio.png" alt="Private LAN Web Studio Browser UI" width="760" />
  <br />
  <em>Self-contained offline Private LAN Web Studio served directly from your local machine to browsers on your network.</em>
</p>

### 6. Dual Corporate Themes, Native System Integration & Updates
- **Dual Corporate Themes & Bilingual UI:** Instant switching between **Dark Forest** (`#1F2423` with Pale Jade `#EEF9F7` text and jade accents) and **Pale Jade Light** (`#EEF9F7` with `#1F2423` text and Tarkon Green `#133930` accents), plus instant **English (`EN`) / Turkish (`TR`)** localization.
- **Native System Integration & Backups:** Optional minimize-to-System-Tray with a translated tray menu, a quit confirmation that lists the running model, servers and downloads and stops them before exit, opt-in OS login autostart, `.gguf` file association, floating **`Ctrl+K` Command Palette**, OS Keychain Hugging Face token storage, and SHA-256 verified full workspace backup & restore (excluding keychain secrets).
- **Dedicated About & Updates:** Built-in GitHub Releases update checker that verifies the installer against the release `SHA256SUMS` file before opening it, platform & build metadata, Apache-2.0 license, and project links.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/overview-light.jpg" alt="Tarkon Light Theme" />
      <p align="center"><em>Light corporate theme — crisp low-glare surface with WCAG 2.2 AA Tarkon Green accents</em></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/settings.jpg" alt="Settings — Language, Themes, System Integration & HF Token" />
      <p align="center"><em>Appearance &amp; Language, System Tray, OS Autostart, <code>.gguf</code> association, Workspace Backup &amp; OS Keychain</em></p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/about.jpg" alt="About Tarkon & GitHub Releases Update Checker" width="760" />
  <br />
  <em>About Tarkon — version details, GitHub Releases update checker, platform info, Apache-2.0 license, and project links.</em>
</p>

---

## Standalone Headless CLI (`tarkon-cli`)

Tarkon ships a standalone headless Rust CLI (`src-tauri/src/bin/tarkon-cli.rs`) sharing the same Rust core, with machine-readable `--json` output for automation, servers, and CI workflows:

```bash
tarkon-cli scan --json
tarkon-cli backends --json
tarkon-cli models
tarkon-cli inspect path/to/model.gguf --json
tarkon-cli assistants
tarkon-cli backup export ./tarkon-backup
tarkon-cli backup restore ./tarkon-backup
tarkon-cli serve --help
```

---

## Tech Stack & Architecture

| Layer | Technologies |
|---|---|
| **Desktop Shell** | [Tauri v2](https://v2.tauri.app/) (frameless floating workspace, system tray, drag-and-drop, `.gguf` file association, least-privilege capabilities, typed IPC) |
| **Core Backend & CLI** | **Rust** (`tokio`, `reqwest`, `serde`, `sysinfo`, `sha2`, `keyring`, `getrandom`, `futures-util`, pure-Rust GGUF v2/v3 parser) |
| **Frontend UI** | **React 19** + **TypeScript** (strict) + **Vite 8** + **Tailwind CSS v4** + `lucide-react` + `i18next` |
| **Typography (Offline Bundled)** | **Space Grotesk**, **IBM Plex Sans**, **IBM Plex Mono**, **Plus Jakarta Sans**, **Inter**, **JetBrains Mono** (SIL OFL-1.1, verbatim licenses in `licenses/fonts/`) |
| **Inference Backends** | Unified multi-backend `RuntimeSupervisor` supporting [`llama.cpp`](https://github.com/ggml-org/llama.cpp) (`llama-server`, HTTPS + SHA-256 + Zip-Slip protected installer), Apple Silicon `MLX LM` (`mlx_lm.server`), and `ONNX Runtime GenAI` (`ort-genai-server`) — all strictly bound to `127.0.0.1` |
| **Model Catalog** | Official [Hugging Face Hub API](https://huggingface.co/docs/hub/api) (sole online catalog source) |
| **Security & Supply Chain** | OS Credential Store (`keyring`), OS CSPRNG (`getrandom`) PIN/key generation, constant-time auth checks, SHA-256 verification, GGUF/Safetensors header validation, backend-verified model license enforcement, CycloneDX SBOM, automated transitive license audit (`pnpm audit:licenses`) |
| **Testing & CI/CD** | **Vitest** + Testing Library (Frontend), **Cargo Test** + **Clippy (`-D warnings`)** (Rust), 3-platform **GitHub Actions** |

```text
React 19 / TypeScript UI (src/)  ◄── Typed Tauri IPC Commands & Events ──►  Rust Core (src-tauri/src/)
                                                                              ├── domain/    Hardware, catalog, compatibility, downloads, runtime
                                                                              ├── services/  Catalog, downloader, runtime, chats, assistants,
                                                                              │              gguf_inspect, licenses, api_server, lan_web, backup, system
                                                                              ├── adapters/  OS hardware probes, HF API, llama.cpp, multi-backend discovery
                                                                              ├── security/  Path traversal guards, secret redaction, OS keychain
                                                                              └── bin/       Standalone tarkon-cli
```

---

## Brand Palette

Tarkon (by NidusByte) uses the official **Anatolian Core** palette across its **Dark Forest** and **Pale Jade** corporate themes — meeting **WCAG 2.2 AA** contrast standards (see [`docs/TARKON_Brand_Guidelines.pdf`](docs/TARKON_Brand_Guidelines.pdf) and [`assets/brand/brand-tokens.json`](assets/brand/brand-tokens.json)).

| Swatch | Token | HEX | Usage |
|---|---|---|---|
| ![#133930](https://img.shields.io/badge/%20-133930?style=flat-square&color=133930) | **Tarkon Green** | `#133930` | Primary brand color & Light theme accent/foreground |
| ![#EBFAF7](https://img.shields.io/badge/%20-EBFAF7?style=flat-square&color=EBFAF7) | **Pale Jade** | `#EBFAF7` | Light theme surface & Dark theme primary foreground |
| ![#1E2927](https://img.shields.io/badge/%20-1E2927?style=flat-square&color=1E2927) | **Dark Forest** | `#1E2927` | Dark theme primary surface |
| ![#3DD6B5](https://img.shields.io/badge/%20-3DD6B5?style=flat-square&color=3DD6B5) | **Jade Accent** | `#3DD6B5` | Interactive accent on Dark Forest surfaces |

---

## Release Roadmap (`v0.1.0` → `v2.0.0`)

See [`docs/ROADMAP.md`](docs/ROADMAP.md) and [`CHANGELOG.md`](CHANGELOG.md) for full milestone details.

| Version | Status | Milestone |
|---|---|---|
| **`v0.1.0`** | Released | First 3-platform desktop release (Windows x64, Linux x64, macOS Apple Silicon + SHA-256 + CycloneDX SBOM) |
| **`v0.2.0` – `v0.9.0`** | Implemented | Persistent chat history, document/vision (`mmproj`) context, System Tray/Autostart/`Ctrl+K`, multi-format catalog (`GGUF`, `Safetensors`, `ONNX`, `MLX`), LoRA & Custom Assistants Studio, pure-Rust GGUF inspector, opt-in LAN Web Studio, SHA-256 workspace backup & offline bundles, License Manager, standalone CLI (now `tarkon-cli`) |
| **`v1.0.0` – `v1.0.3`** | Released | General Availability, transitive license audit, verbatim third-party & font notice bundling, OS CSPRNG & runtime security hardening, authoritative backend upstream Hugging Face license verification |
| **`v1.1.0`** | Released | **Hardware Intelligence:** quant-aware & exact GGUF KV-cache modeling, multi-GPU tensor-split VRAM aggregation, exact `--n-gpu-layers` offload estimation, max safe context calculation, Hardware Intelligence dashboard |
| **`v1.1.1`** | Released | Live pre-start memory guardrails, swap & OS memory pressure scoring, primary-GPU VRAM fallback fix, Discover pagination & format cache fixes, compact RAM badges, in-app update installer improvements |
| **`v1.1.2`** | Released | Redesigned floating workspace shell & refined Dark Ink / Soft Paper Light themes, dedicated **AI Engine** and **LAN Web Interface** pages, live sidebar VRAM/RAM donut, persistent download history & legal updates |
| **`v1.1.3`** | Released | Hardware snapshot freshness TTL (30s), zero-RAM telemetry handling, separate RAM/VRAM budgets for GPU offload & hybrid modes, and portal-based Memory Compatibility breakdown tooltips |
| **`v1.2.0`** | Released | **Multi-Backend Inference & Floating Chat Widget:** unified `RuntimeSupervisor` adapters for `llama.cpp`, Apple Silicon `MLX LM`, and `ONNX Runtime GenAI`, per-engine installation guide modals, backend badges across My Models & Playground, and opt-in floating Spotlight chat widget |
| **`v1.2.1`** | Released | **Tarkon (by NidusByte) Rebrand:** Anatolian Core brand identity (*"Awaken Intelligence."*), Tarkon Green / Pale Jade / Dark Forest corporate themes, `io.nidusbyte.tarkon` & `tarkon-cli`, and seamless legacy NidusByte workspace & keychain compatibility |
| **`v1.2.2` – `v1.2.5`** | Released | Fixed window size, unified widget attachments, region screenshot tool, split CI / build / release workflows, and multimodal screenshot handling fixes |
| **`v1.3.0`** | Released | **Documents, Local Tools & Model Comparison:** keyword-based chat with local documents, local tools with per-call approval, side-by-side model comparison, chat history management and message actions, global widget shortcut, download queue with speed limit, verified in-app updates, and quit confirmation |
| **`v1.3.1`** | Released | **Fixes:** knowledge sources in workspace backups, readable sources and tool messages in the floating widget, main window and widget height restored with the global shortcut |
| **`v1.3.2`** | **Current** | **Fix:** a running model no longer stops answering after many messages; a failed start shows the reason given by the engine |
| **`v1.4.0` – `v2.0.0`** | Planned | Server engine for Linux with multi-model & SQLite foundation (`v1.4`), embedding-based Local Knowledge (`v1.5`), Tools & MCP (`v1.6`), Auto Optimization (`v1.7`), Local Training (`v1.8`), and the `v2.0.0` Local AI Platform |

---

## Download & Installation

Prebuilt native installers for **Windows x64** (`.exe` / `.msi`), **Linux x64** (`.deb` / `.AppImage`), and **macOS Apple Silicon** (`.dmg`) — along with standalone `tarkon-cli` archives, `SHA256SUMS`, and `sbom.cdx.json` — are published on the [**GitHub Releases**](https://github.com/NidusByte-Tech/tarkon/releases) page.

- **Linux Server Package (from `v1.4.0`):** `tarkon-server-linux-x64.tar.gz` holds `tarkon-cli` as one static program for servers with no desktop. `llama-server` is not included; see [`docs/server-engine.md`](docs/server-engine.md).
- **Packaging Manifests:** [`packaging/winget/NidusByte.Tarkon.yaml`](packaging/winget/NidusByte.Tarkon.yaml) (WinGet), [`packaging/homebrew/tarkon.rb`](packaging/homebrew/tarkon.rb) (Homebrew Cask), [`packaging/flathub/io.nidusbyte.tarkon.yml`](packaging/flathub/io.nidusbyte.tarkon.yml) (Flathub).
- **Upgrading from NidusByte (`≤ v1.2.0`):** Tarkon (`v1.2.1+`) automatically preserves existing `nidusbyte` local data directories, downloaded models, settings, and OS keychain tokens.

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

# License compliance audit
corepack pnpm audit:licenses

# Launch desktop app in development mode
corepack pnpm tauri dev
```

---

## Documentation & Legal

- [`docs/TARKON_Brand_Guidelines.pdf`](docs/TARKON_Brand_Guidelines.pdf) — Official TARKON (by NidusByte) brand identity guidelines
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
- [`TRADEMARKS.md`](TRADEMARKS.md) — Tarkon & NidusByte brand & trademark policy
- [`SECURITY.md`](SECURITY.md) — Vulnerability disclosure policy
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — Contribution guidelines & quality bar

---

## Support & License

If you find **Tarkon** useful, you can support ongoing open-source development:

<p>
  <a href="https://buymeacoffee.com/berksemerci">
    <img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-berksemerci-E2B969?style=for-the-badge&logo=buymeacoffee&logoColor=141311" alt="Buy Me a Coffee" />
  </a>
</p>

Developed by **Berk Semerci** and NidusByte Contributors. Licensed under the [Apache License, Version 2.0](LICENSE).
