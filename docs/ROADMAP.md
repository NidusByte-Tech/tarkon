# NidusByte Release Roadmap (`v0.1.0` → `v2.0.0`)

> **Motto:** *Native by Nature. Intelligent by Design.*  
> **Primary Specification:** [`docs/PROJECT_SPEC.md`](PROJECT_SPEC.md)  
> **Architecture Principles:** 100% local-first by default, zero telemetry, no mandatory account, user-controlled Online/Offline mode, Hugging Face Hub as the default online model catalog (with strictly opt-in OpenRouter API integration planned in `v1.3.0`, see [`ADR-0005`](adr/0005-opt-in-openrouter-integration.md)).

---

## `v0.1.0` — First Cross-Platform Desktop Release *(Released)*
- **Target Platforms:** Windows x64 (`.exe` / `.msi`), Linux x64 (`.deb` / `.AppImage`), macOS Apple Silicon (`.dmg`)
- **Core Capabilities:**
  - Real-time hardware scanner (CPU, GPU/VRAM, Apple Silicon unified memory, RAM, target disk)
  - Dynamic Hugging Face Hub catalog with **Recommended / Compatible / Incompatible** categorization
  - Separate Model Detail modal & 5-step visual Installation Roadmap modal
  - Resumable `.part` downloads with HTTP Range resume, GGUF magic header & SHA-256 verification, and live progress events
  - Local model library with local `.gguf` import, revision update checks, and offline bundle export/import
  - Guided one-click `llama.cpp` installer + automatic WinGet/Homebrew binary discovery
  - Local `llama-server` Chat Playground (`Sohbet Alanı`) with safe inline Markdown, Qwen3/reasoning compatibility, and sliding-pill controls
  - Standardized local Benchmark (`Performans Testi`) & opt-in loopback-only (`127.0.0.1`) OpenAI-compatible Local API
  - Centered frameless Paper & Ink desktop UI (Dark & Light e-book themes, locally bundled fonts, full TR/EN localization with zero layout shift)
  - Dedicated About (`Hakkında`) page with GitHub Releases update checker, license/developer info, and CycloneDX SBOM + SHA-256 release artifacts

---

## `v0.2.0` — Persistent Chat, Local Document Context & Per-Model Profiles
- **Persistent Chat Sessions:** Save, rename, search, and reopen local chat conversations (stored strictly on-device, never synced to cloud).
- **System Prompt Presets:** Built-in & user-editable role templates (Coding Assistant, Turkish Editor, Summarizer, Technical Reviewer).
- **Local Document Context (RAG-lite):** Attach local `.md`, `.txt`, `.pdf`, `.csv`, and `.json` files directly into chat for offline Q&A and summarization.
- **Per-Model Saved Settings:** Persist preferred `Temperature`, `Max Tokens`, `Context Size`, runtime profile, and thinking-mode toggle per installed model.
- **Training Dataset Capture:** One-click *"Save as Training Example"* on chat turns to curate local `JSONL` datasets for `v0.6.0`.
- **`llama.cpp` Runtime Version Manager:** Display installed `llama-server` version and allow one-click updates from official `ggml-org/llama.cpp` releases.

---

## `v0.3.0` — Multimodal Vision & One-Click IDE / SDK Integration
- **Multimodal Vision Support (`mmproj`):** Discover, pair, and run vision-capable GGUF models with `mmproj` projectors to analyze screenshots, diagrams, and document images completely offline.
- **One-Click Local API Templates:** Copy-ready setup snippets for VS Code (`Continue` / `Cline`), Python (`openai` SDK), Node.js, and `curl` targeting the loopback gateway (`127.0.0.1`).

---

## `v0.4.0` — Native System App Integration
- **System Tray & Background Operation:** Minimize NidusByte to the OS tray while keeping a local model or API server running cleanly in the background.
- **Opt-In Autostart:** Launch NidusByte at OS login (disabled by default, user-configurable in Settings).
- **Global Quick-Chat Hotkey:** Configurable system-wide shortcut to summon a compact quick-prompt window from anywhere.
- **`.gguf` File Association:** Double-clicking any `.gguf` file on Windows, macOS, or Linux opens and imports it directly in NidusByte.

---

## `v0.5.0` — Beyond GGUF (Additional Model Formats & Backends)
- **Non-GGUF Model Execution:** Support running or locally converting additional open-weight formats (such as `safetensors`, ONNX Runtime GenAI, or Apple Silicon MLX where supported) via verified local backend adapters.
- **Unified Format Compatibility Engine:** Extend hardware scoring and installation roadmaps transparently across all supported formats.

---

## `v0.6.0` — Local Model Fine-Tuning, LoRA & Custom Assistants
- **LoRA / QLoRA Fine-Tuning Studio:** Train lightweight domain-specific LoRA adapters locally using curated `JSONL` datasets (from `v0.2.0` chat captures or user-provided files) — zero data leaves the device.
- **Direct `--lora` Execution:** Attach one or more LoRA adapters directly on top of GGUF base models in `llama-server`.
- **Custom Model Profiles & Metadata Tools:** Package a base model + LoRA adapter + system prompt + tuned parameters as a reusable custom assistant in `Modellerim`, plus local GGUF metadata inspection and re-quantization utilities.

---

## `v0.7.0` — Opt-In Local Network (LAN) Web UI & Multi-Device Access
- **Security-First Opt-In Architecture (`ADR-0005`):** Strictly `127.0.0.1` loopback by default; LAN broadcasting requires explicit user activation and shows a clear security notice.
- **Built-In Paper & Ink Web UI:** Serve a lightweight, responsive browser chat interface directly from the Rust backend so phones, tablets, and other PCs on the same Wi-Fi/LAN can access the local model with zero cloud.
- **Mandatory Access Controls:** Auto-generated rotatable PIN / Bearer token, QR code pairing, per-client rate limiting, active session list, and one-click *"Stop Broadcast / Disconnect All"*.

---

## `v0.8.0` — Full Backup, Export & Migration Suite
- **Complete Workspace Backup:** Export and restore settings, chat history, system prompt presets, custom model profiles, benchmark history, and verified model bundles as SHA-256-checked archives.
- **Air-Gapped Machine Migration:** Move an entire NidusByte setup between offline workstations reliably without internet access.

---

## `v0.9.0` — Standalone `nidusbyte` CLI
- **Headless Terminal Tooling:** Ship a native `nidusbyte` CLI powered by the shared Rust core (`domain/` + `services/`):
  - `nidusbyte scan` — hardware capability report (JSON/table)
  - `nidusbyte models` — list, inspect, verify, or remove local models
  - `nidusbyte pull <repo>` — resumable SHA-256-verified Hugging Face download
  - `nidusbyte run <model>` — interactive terminal chat
  - `nidusbyte serve` — headless loopback (or opt-in LAN) OpenAI-compatible server
  - `nidusbyte backup` — export/import workspace archives

---

## `v1.0.0` — General Availability, Code Signing & Package Managers *(Superseded by `v1.0.1`)*
- **OS Code Signing & Notarization:** Optional Apple signing/notarization pipeline and Windows installer automation.
- **Official Package Manager Distribution:** Manifests for `winget`, `Homebrew Cask`, and `Flathub`.
- **Long-Term Support Baseline:** Frozen IPC/storage schema compatibility guarantees.

---

# Post-1.0 Roadmap (`v1.0.x` → `v2.0.0`)

| Target Version | Planned Focus |
|---|---|
| **`v1.0.x`** | *(Released — `v1.0.3`)* Bug fixes, licensing & distribution compliance, CSPRNG & runtime security hardening, checksum verification |
| **`v1.1.0`** | *(Released — `v1.1.3`)* **Hardware Intelligence** — quant-aware & exact GGUF KV-cache modeling, multi-GPU tensor-split VRAM aggregation, exact `--n-gpu-layers` offload estimation, max safe context calculation, snapshot freshness TTL, and Memory Compatibility breakdown tooltips |
| **`v1.2.0`** | **Multi-Backend Inference** *(Current)* — unified `RuntimeSupervisor` adapters for `ONNX Runtime GenAI` and Apple Silicon `MLX` alongside `llama.cpp`, per-engine setup guides, and opt-in floating Spotlight chat widget |
| **`v1.3.0`** | **Opt-In OpenRouter Integration & Enriched Discover Metadata** *(Planned — [`ADR-0005`](adr/0005-opt-in-openrouter-integration.md))* — optional OpenRouter API integration (disabled by default, OS keychain API key, Offline Mode enforced), OpenRouter model selection in Discover (`Keşfet`) & Playground, **Input/Output Token** & **Context Window** metadata across Discover, and **Input/Output Price** (per 1M tokens) for OpenRouter models |
| **`v1.4.0`** | **Local Knowledge** — 100% offline local RAG, embeddings, SQLite vector index, semantic retrieval, and source citations |
| **`v1.5.0`** | **Auto Optimization** — hardware-guided auto-tuning of GPU offload layers, context size, batching, and flash-attention profiles |
| **`v1.6.0`** | **Local Training** — integrated LoRA training job supervision, memory guardrails, live loss telemetry, and adapter evaluation |
| **`v1.7.0`** | **MCP Integration** — permission-gated local Model Context Protocol (MCP) tool execution adhering to `docs/security.md` boundaries |
| **`v2.0.0`** | **Local AI Platform** — unified multi-backend, local RAG, MCP tool ecosystem, and modular plugin workflows |

---

## `v1.3.0` Detailed Development Plan — Opt-In OpenRouter Integration & Enriched Discover Metadata

See [`docs/adr/0005-opt-in-openrouter-integration.md`](adr/0005-opt-in-openrouter-integration.md) for architectural and privacy boundaries.

### 1. Rust Core & OpenRouter Adapter (`src-tauri/`)
- **Credential & Settings Layer:**
  - Add `openrouter_enabled: bool` (default `false`) to persistent `Settings`.
  - Store the OpenRouter API key strictly in the OS Credential Store (`src-tauri/src/adapters/credentials/`) with typed IPC commands (`openrouter_key_set`, `openrouter_key_remove`, `openrouter_key_status`, `openrouter_test_connection`); never persist keys in SQLite, logs, frontend state, or exports.
- **OpenRouter HTTP Adapter (`src-tauri/src/adapters/openrouter/`):**
  - Implement `GET https://openrouter.ai/api/v1/models` with TTL caching, cancellation, rate-limit backoff, and strict `OFFLINE_BLOCKED` enforcement when Offline Mode is active.
  - Implement streaming chat completions (`POST https://openrouter.ai/api/v1/chat/completions`) via SSE, emitting typed inference events (`inference.delta`, `inference.done`) with cancel support and zero prompt/token logging.
- **Domain Model Extensions (`src-tauri/src/domain/catalog.rs`):**
  - Extend `CatalogModelSummary` and `CatalogModelDetails` with `provider` (`huggingface` | `openrouter`), `context_length: Option<u64>`, `max_input_tokens: Option<u64>`, `max_output_tokens: Option<u64>`, and `pricing: Option<ModelPricing>` (`prompt_per_million`, `completion_per_million`, `is_free`).
  - Extract context window and token limits for Hugging Face models from `config.json` / GGUF metadata when available (keeping `null` when unavailable — never fabricating values).

### 2. Typed IPC & Frontend Client (`src/lib/ipc/`)
- Mirror Rust catalog/pricing/token types and OpenRouter commands in `src/lib/ipc/types.ts` and `src/lib/ipc/client.ts`.
- Support provider-aware catalog search (`provider?: "huggingface" | "openrouter"`) and unified streaming chat execution for selected OpenRouter models.

### 3. Settings UI (`src/features/settings/SettingsPage.tsx`)
- Add an **OpenRouter API (Optional)** card placed directly beneath the **Hugging Face Access Token (Optional)** (`hfTokenTitle`) card (disabled by default) with:
  - Opt-in enable/disable toggle and explicit privacy notice explaining that prompts sent to OpenRouter models leave the local device.
  - Secure API key input (save/remove via OS keychain) and connection verification action.
  - Clear disabled state notice when Offline Mode is active.

### 4. Discover (`Keşfet`) UI Enhancements (`src/features/discover/`)
- **Provider Switcher:** When OpenRouter integration is enabled, surface a clean source selector (**Local / Hugging Face** vs **OpenRouter**) in Discover so users can browse and select models directly from OpenRouter.
- **Token & Context Metadata (All Models):** Display **Context Window** (`contextLength`) and **Input / Output Token** limits (`maxInputTokens`, `maxOutputTokens`) on model cards and inside the Model Detail modal (showing unknown/unavailable cleanly when metadata is absent).
- **OpenRouter Pricing Metadata:** For OpenRouter-provided models, display **Input Price** and **Output Price** (normalized per 1M tokens, e.g. `$X.XX / 1M` or `Free` badge when `0`), plus sorting/filtering options by price and context window.
- **Direct Model Selection:** Allow selecting an OpenRouter model directly from Discover to use immediately in **Playground** without requiring a local download.

### 5. Playground Integration (`src/features/playground/`)
- Support selecting and chatting with an active OpenRouter model when OpenRouter is enabled.
- Display an unmistakable **OpenRouter (API)** vs **Local** execution badge in the header/composer so users always know whether inference runs locally or remotely.
- Show per-turn input/output token counts and estimated request cost for OpenRouter responses when returned by the API.

### 6. Localization, Security & Verification
- Add full `tr` and `en` translations in `src/locales/tr/` and `src/locales/en/` (zero hardcoded strings).
- Add Rust unit & mock-HTTP integration tests covering OpenRouter model parsing, pricing normalization, SSE streaming/cancellation, `OFFLINE_BLOCKED` enforcement, and secret redaction.
- Add Vitest UI tests for Discover token/context/price rendering, provider switching when enabled vs hidden when disabled, and Settings opt-in flow.
- Verify with `pnpm typecheck`, `pnpm lint`, `pnpm test`, `cargo fmt --check`, `cargo clippy -- -D warnings`, and `cargo test`.
