# Tarkon (by NidusByte) Release Roadmap (`v0.1.0` → `v2.0.0`)

> **Motto:** *Awaken Intelligence.*  
> **Primary Specification:** [`docs/PROJECT_SPEC.md`](PROJECT_SPEC.md)  
> **Architecture Principles:** 100% local-first by default, zero telemetry, no mandatory account, user-controlled Online/Offline mode, Hugging Face Hub as the default online model catalog (an opt-in OpenRouter integration was proposed in [`ADR-0005`](adr/0005-opt-in-openrouter-integration.md) and is on hold, see [Open Decisions](#open-decisions)).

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
- **System Tray & Background Operation:** Minimize Tarkon to the OS tray while keeping a local model or API server running cleanly in the background.
- **Opt-In Autostart:** Launch Tarkon at OS login (disabled by default, user-configurable in Settings).
- **Global Quick-Chat Hotkey:** Configurable system-wide shortcut to summon a compact quick-prompt window from anywhere.
- **`.gguf` File Association:** Double-clicking any `.gguf` file on Windows, macOS, or Linux opens and imports it directly in Tarkon.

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
- **Air-Gapped Machine Migration:** Move an entire Tarkon setup between offline workstations reliably without internet access.

---

## `v0.9.0` — Standalone `tarkon-cli`
- **Headless Terminal Tooling:** Ship a native `tarkon-cli` binary powered by the shared Rust core (`domain/` + `services/`):
  - `tarkon-cli scan` — hardware capability report (JSON/table)
  - `tarkon-cli models` — list, inspect, verify, or remove local models
  - `tarkon-cli pull <repo>` — resumable SHA-256-verified Hugging Face download
  - `tarkon-cli run <model>` — interactive terminal chat
  - `tarkon-cli serve` — headless loopback (or opt-in LAN) OpenAI-compatible server *(built for loopback only, to be released in `v1.4.0`, as [`docs/server-engine.md`](server-engine.md) describes)*
  - `tarkon-cli backup` — export/import workspace archives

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
| **`v1.2.0`** | **Multi-Backend Inference** *(Released — `v1.2.5`)* — unified `RuntimeSupervisor` adapters for `ONNX Runtime GenAI` and Apple Silicon `MLX` alongside `llama.cpp`, per-engine setup guides, and opt-in floating Spotlight chat widget |
| **`v1.3.0`** | **Documents, Local Tools & Model Comparison** *(Released)* — keyword-based knowledge sources, local tools with per-call approval, side-by-side comparison, chat history management, global widget shortcut, download queue |
| **`v1.3.1`** | **Fixes** *(Released)* — backup and widget gaps found after `v1.3.0`, manual QA of features that shipped untested in the real app |
| **`v1.3.2`** | **Fix** *(Current)* — a running model no longer stops answering after many messages |
| **`v1.4.0`** | **Server Engine & Foundation** — `tarkon-cli serve` (built): one model as a service on a Linux server, installable by OTAVYA; several model processes at once, SQLite storage, structured messages, end-to-end tests |
| **`v1.5.0`** | **Local Knowledge** — PDF/DOCX, embeddings, hybrid retrieval, collections, openable citations |
| **`v1.6.0`** | **Tools & MCP** — native tool calls, permission-gated MCP servers |
| **`v1.7.0`** | **Auto Optimization** — measured tuning of GPU layers, context and batch size |
| **`v1.8.0`** | **Local Training** — supervised LoRA jobs and adapter evaluation, subject to a feasibility spike |
| **`v2.0.0`** | **Local AI Platform** — workflows combining models, knowledge and tools, then a plugin system |

---

## Development Plan After `v1.3.0`

*Written 2026-12-22. Updated 2027-01-02: `v1.3.1` and `v1.3.2` are released. The server engine, first planned as `v1.3.2`, is built and ships in `v1.4.0`; everything else is planned.*

### Why a foundation release comes first

Three limits in the current code block most of the later work:

| Limit | Where | What it blocks |
|---|---|---|
| One model process at a time | `RuntimeSupervisor.active: Mutex<Option<ActiveProcess>>` in `src-tauri/src/services/runtime/mod.rs` | An embedding model next to the chat model, simultaneous comparison, several models on the Local API |
| JSON file storage ([`ADR-0006`](adr/0006-json-file-persistence.md)) | `services/knowledge.rs` reads the whole index from disk for every question; chats are whole-file rewrites | Large document collections, vector search, fast history search |
| Plain-text message content | Sources and tool calls are marked text inside `ChatMessage.content` (`features/playground/knowledge.ts`, `tools.ts`) | Reliable tool use, MCP, multi-step workflows |

### Dependencies

- OTAVYA's install engine, planned for June 2027, needs the server engine, so `v1.4.0` has to be released before then.
- `v1.5` and `v1.6` both need `v1.4`, but not each other; their order can be swapped.
- `v1.7` needs only the process slots and memory budget from `v1.4`.
- `v1.8` depends on the result of its own spike.
- `v2.0` needs both `v1.5` and `v1.6`.

### `v1.3.1` — Fixes

- [x] Include knowledge sources in the workspace backup (`services/backup` copies only `chats` and `assistants` folders).
- [x] Render source and tool messages in the floating widget as the Playground does, instead of raw text.
- [x] Try in the real app what `v1.3.0` shipped with unit tests or no run: model comparison, global shortcut, tray language, chat rename/pin/export, message edit/regenerate/branch (results in [`support-matrix.md`](support-matrix.md#manual-feature-checks)).
- [ ] Try the download queue and speed limit in the real app with Hugging Face downloads; so far covered by a test against a loopback server.
- [ ] Install the published Windows package and update to it from `v1.2.5` in the app.
- [x] Test that backend events reach the UI. The quit warning lost its listener during a refactor and no test noticed.

**Done when:** a backup restores knowledge sources, the widget shows no marker text, and each item above has a recorded result in `docs/support-matrix.md` or a fix.

### `v1.4.0` — Server Engine

Runs one local model as a service, with no desktop session. OTAVYA installs it on customer servers, so it follows the [OTAVYA component contract](https://github.com/NidusByte-Tech/otavya/blob/main/docs/COMPONENT_CONTRACT.md) (draft).

- [x] **Check first:** build `tarkon-cli` on Linux and confirm that it starts without WebKitGTK. It shares a library with the Tauri application; if it needs WebKitGTK, split the core into its own crate.
- [x] `tarkon-cli serve` in the foreground, with every value as an argument: port, model file, `llama-server` path, context size, API key file and folder for temporary files.
- [x] Load the model straight from the given path, without an installed-model manifest, and keep no data on disk.
- [x] Use only the given `llama-server`; do not search `PATH` or other folders.
- [x] Read the API key from the file instead of creating a new one at every start. Never log it.
- [x] `GET /health` without a key, on loopback only: 200 when the model is loaded, 503 otherwise, with status and version and nothing else.
- [x] On `SIGTERM`, stop accepting requests, end `llama-server` and exit with code 0. Before, it was stopped in `Drop`, which did not run when a signal ends the process.
- [x] Make the gateway limits arguments: requests per minute (60 for all clients together, 600 at most), request size (1 MiB) and total time per answer (120 seconds). Choose server defaults by measuring several users at once.
- [x] `--version` prints the version alone on the first line.
- [x] Publish the static Linux x64 build as a release package with its own licence, notices and SBOM.
- [ ] Run on Linux with an NVIDIA GPU.

`llama-server` is not in the package; OTAVYA's bundle is to carry it with its libraries and licences. Results are in [`support-matrix.md`](support-matrix.md#server-engine).

Not included: LAN access (OTAVYA's reverse proxy provides it), several models at once (see Foundation below), chats and knowledge sources. The desktop application keeps its current behaviour.

**Done when:** on a clean Linux server with no desktop, no network and a read-only program folder, `serve` answers a chat request with a small model as an unprivileged user, `/health` turns to 200 only after the model has loaded, and `SIGTERM` leaves no process behind.

### `v1.4.0` — Foundation

- **Process slots:** separate slots for chat, embedding and a second model, each with its own port, state and logs. One shared memory budget is checked before a process starts. The Local API routes by the `model` field.
- **SQLite:** move chats, download history and knowledge sources. Settings and model manifests stay JSON. Migrate after an automatic backup, inside a transaction, and keep the old JSON files for one release. Needs a new ADR that supersedes ADR-0006.
- **Structured messages:** typed parts (text, reasoning, image, source, tool call, tool result) in Rust and TypeScript, with a converter for existing chats. Markdown export and the widget use the same parts.
- **End-to-end tests:** CI starts the real app with a small model and covers start, chat, quit warning and migration. The model is downloaded in CI, never committed.
- **Code split:** `DiscoverPage.tsx`, `PlaygroundPage.tsx` and `App.tsx` (each over 1,400 lines) into feature hooks and components, without behaviour changes.

**Done when:** a `v1.3` data folder migrates without loss, a chat and an embedding model run together, and a second model that does not fit in memory is refused before it starts.

**Main risk:** the migration cannot be undone by reinstalling an older version. The automatic backup and kept JSON files are the way back.

### `v1.5.0` — Local Knowledge

- PDF and DOCX text extraction in Rust; folder watching; named collections chosen per chat.
- Embeddings from a local model in the embedding slot, combined with the existing BM25 ranking. BM25 alone keeps working when no embedding model is installed.
- Clicking a citation opens the passage it came from.
- A fixed question set with known answers, used to measure retrieval.

**Done when:** hybrid retrieval finds the right passage more often than BM25 alone on that question set, and everything works in Offline Mode.

### `v1.6.0` — Tools & MCP

- Native tool calls where the model's chat template supports them; the current text format as fallback.
- MCP servers as supervised child processes, off by default, with permissions per server, folder and tool.
- An approval log the user can read, and one action that stops every running tool. The log records tool names and decisions, not prompts or file contents.
- Text from documents, tools or MCP servers never counts as permission.
- Tests for OpenAI-compatible `tools` on the Local API with a real model.

**Done when:** a denied or revoked tool cannot run by any path, and tests cover instructions planted in documents and tool results.

### `v1.7.0` — Auto Optimization

- Short measured runs to choose GPU layers, context and batch size, saved per model and hardware.
- Predicted memory compared with measured memory, used to correct the estimates.
- Reset to defaults at any time; recovery after an out-of-memory run.

**Done when:** tuned settings are at least as fast as the Balanced profile on the test machine and never start a model beyond the memory budget.

### `v1.8.0` — Local Training

- **Spike first:** training needs Python and CUDA components that Tarkon does not ship today. Check size, licences and installation before committing to the feature; stop here if the cost is too high.
- Then: supervised LoRA jobs with pause and cancel, memory guardrails, live loss chart, and base versus adapter comparison.

**Done when:** a small adapter trains on a single consumer GPU, survives a restart from a checkpoint, and can be compared with its base model in the app.

### `v2.0.0` — Local AI Platform

- Saved workflows that combine a model, knowledge collections and tools, with the same approvals as chat.
- A plugin system after that. Its interface is fixed only once the `v1.6` permission model has been used in practice.

**Done when:** a workflow can be saved, exported and run offline on another machine, and a plugin has no access it did not ask for.

### Open Decisions

These belong to the Project Owner. The recommendations are proposals.

| Decision | Needed before | Recommendation |
|---|---|---|
| **OpenRouter** ([ADR-0005](adr/0005-opt-in-openrouter-integration.md), Proposed): conflicts with the "no cloud inference" rule in `AGENTS.md` | Any work on it | Drop it and reject the ADR; fully local is the clearest difference to other apps |
| **SQLite**: ADR-0006 is still Proposed | `v1.4.0` | Accept ADR-0006 for `v1.3`, then approve a new ADR for the move |
| **Code signing**: Windows needs a certificate; the macOS pipeline is wired but needs Apple credentials | Ideally `v1.4.0` | Settle it early; unsigned installers show warnings to new users |
| **Linux and macOS testing**: inference is `unverified` on real hardware | `v1.4.0` | Find one test machine each, or label these platforms beta |

---

## On Hold — Opt-In OpenRouter Integration & Enriched Discover Metadata

> Originally planned for `v1.3.0`, which shipped other features. Kept for reference until the decision above is made; do not implement before that.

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
