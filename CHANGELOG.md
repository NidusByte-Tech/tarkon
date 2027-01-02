# Changelog

All notable changes to **Tarkon (by NidusByte)** are documented in this file.

## [Unreleased]

### Added
- **Server Engine:** `tarkon-cli serve` runs one local GGUF model as a service on `127.0.0.1` with an OpenAI-compatible API, for servers with no desktop. The model, the `llama-server` program, the API key file and every limit are arguments; it reads no Tarkon settings and keeps no data. `GET /health` needs no key and turns to 200 when the model is ready. On `SIGTERM` it finishes running answers, ends `llama-server` and exits with code 0. See `docs/server-engine.md`.
- **Server Package:** Releases include `tarkon-server-linux-x64.tar.gz`: `tarkon-cli` as one static program for Linux x64, with the licence, notices and SBOM of exactly this build. `llama-server` is not part of it.
- **Build Without the Desktop:** `cargo build --no-default-features --bin tarkon-cli` leaves out Tauri and the TLS library. The desktop application is the default feature and is built as before.
- **Several Models at Once:** The AI Engine page has a card for each of three models: the main one, a second chat model and an embedding model. A bar shows how they share the graphics and main memory. A further model that does not fit on the graphics card is not started. Tarkon says what is missing and offers to run it on the processor.
- **Several Models in the Local API:** The `model` field of a request chooses between the running models, by the id from `/v1/models` or by the name of the repository. `/v1/models` lists all of them, and the Local API page shows their names. `/v1/embeddings` now works: it asks the embedding model. Before, it always ended with an error.
- **Cancel Loading:** A model that is still loading can be stopped in the Playground. Loading may now take 5 minutes instead of 30 seconds, so large models on slow disks no longer fail.

### Changed
- **Local API: Status 404 for a Model That Is Not Running:** A request that names an installed model which is not running gets an error with the names of the running ones. Before, the main model answered without saying so. Names that Tarkon does not know, such as `local-model`, still go to the main model.
- **Local API: Answers Name the Model by Its Id:** Before, they contained the full path of the model file.
- **Quitting and Deleting With Several Models:** The warning before quitting names every running model, and none of them can be deleted while it runs.
- **Embedding Models Are No Longer Offered for Chats:** They turn text into vectors and cannot answer.
- **Memory Check Before a Start:** Tarkon now also compares a model with the free memory of the graphics card, measured at that moment, and warns when it does not fit there and may run slowly. The need is calculated from the model file and the chosen profile. Before, only main memory was compared.

### Fixed
- **Failed Start Ended the Running Model:** Tarkon now checks the file, the engine and the memory first. The running model is stopped only when the new one can start.
- **Crash of a Running Model:** When a model ends by itself, Tarkon now says so and offers to start it again. Before, it was still shown as running.
- **Logo in the Taskbar:** The logo was drawn too flat and blurred in the taskbar and the tray. It now has its right shape, in the simple form that stays readable at small sizes.
- **Loading Was Shown as Ready:** The Playground now says that a model is loading.
- **Starting a Model While Another One Loads:** The first start ends at once. Before, it could stop the second model half a minute later.
- **Model Left Running After Tarkon Closed (Windows):** `llama-server` could stay in memory after Tarkon had ended. Windows now ends it together with Tarkon, also after a crash or when Tarkon is ended from Task Manager.
- **`tarkon-cli --version`** printed the help text. It now prints the version alone on the first line.

## [1.3.2] — Models Keep Answering (2027-01-02)

### Fixed
- **Model Stopped Answering After Many Messages:** A running model could stop answering until it was stopped and started again, in the Playground, the widget, the Local API and the LAN page. Tarkon did not read the log of the engine, which waits once its log is full.
- **Reason of a Failed Start:** When an engine wrote a long log before it failed, Tarkon reported a timeout after 30 seconds. It now shows the last message of the engine at once.

## [1.3.1] — Backup, Widget & Window Fixes (2026-12-27)

### Fixed
- **Knowledge Sources in Backups:** The workspace backup now includes the knowledge source index, so restored sources can be searched even without the original files. Backups therefore contain the text of indexed documents.
- **Sources and Tool Messages in the Widget:** The Ask Local widget shows the question, the sources used and the requested tool instead of the raw marker text.
- **Widget Keeps the Whole Message:** Images and attached file text are no longer dropped from a shared chat when the widget saves it, and the widget now applies the chat's system prompt.
- **Main Window Lost After the Shortcut:** Closing the widget with the global shortcut brings the main window back when the widget was opened from the "Widget Mode" button, and a minimized main window stays in the taskbar.
- **Cut-Off Widget Answer:** Reopening the widget with an answer on screen restores the full window height.
- **Stale Tool Approval:** The Playground drops a pending tool approval if the widget has already continued that chat.
- **Playground Toolbar Overflow:** Toolbar buttons wrap instead of leaving the card when the history panel is open.

### Tests
- The IPC contract check now also compares backend events with UI listeners, and a UI test covers the quit warning.
- A download test runs three queued jobs through the real download code against a loopback server and checks order, priority and the speed limit.

## [1.3.0] — Documents, Local Tools, Model Comparison & Pre-Release Hardening (2026-12-22)

### Added
- **Chat With Your Documents:** A Knowledge Sources panel in the Playground indexes text files or a whole folder (plain text, Markdown, CSV, JSON and source files, up to 5 MB each; PDF and Office documents are not supported). When switched on, the passages that best match a question are found locally with BM25 keyword scoring and given to the model as numbered sources to cite. No embedding model and no network are involved; the index lives in `app-data/knowledge/index.json`.
- **Local Tools With Per-Call Approval:** With "Local Tools" on, the model can ask for the current time, an exact calculation, a knowledge source search, reading a text file or listing a folder. Every call is shown with its arguments and runs only after the user allows it; at most five calls are answered per message. The call format is plain text, so it does not depend on the runtime's chat template. The Local API continues to forward the OpenAI `tools` field to the runtime unchanged.
- **Model Comparison:** The Benchmark page can ask two installed models the same question, one after the other (one model is loaded at a time), and shows the answers side by side with time to first text, total time and characters per second.
- **Chat History Management:** Search in titles and message text, rename, pin, and export a chat as a Markdown file to the Downloads folder (images are not embedded).
- **Message Actions:** Regenerate the last answer, edit and resend an earlier message, and branch a new chat from any message.
- **Global Widget Shortcut:** A system-wide shortcut (`Ctrl+Shift+Space`, `Ctrl+Alt+Space` or `Ctrl+Shift+K`, or off) shows and hides the Ask Local widget. A shortcut that another program already holds is rejected and the previous setting is kept.
- **Download Queue:** Settings for simultaneous downloads (1–4, default 2) and a total speed limit shared by running downloads. Further downloads wait as "queued" and a waiting download can be moved to the front. Scheduled downloads are not included.
- **Translated Tray Menu:** The system tray menu and tooltip follow the app language and update when it is changed.

### Refactoring
- Moved the Playground chat state and streaming listeners out of `App.tsx` into `src/app/useChat.ts`. No behavior change.

### Security
- **Verified In-App Updates:** The updater now hashes the installer while downloading and compares it with the release's `SHA256SUMS-<OS>.txt`. If the manifest is missing, does not list the installer, or the digest differs, the file is deleted and never opened. Download URLs must match `.../releases/download/<tag>/<file>` exactly. This detects corrupted or swapped assets; it does not replace OS code signing.
- **Poison-Tolerant Status Locks:** `LocalApiGateway::status` and `LanWebGateway::status` no longer panic if their state mutex was poisoned.

### Fixes
- **No Invented Version Labels:** The About page and sidebar footer show `—` until the backend reports the real version instead of stale hardcoded fallbacks (`1.2.1`, `1.1.0`, `1.1.1`).
- **IPC Type Drift:** Added `headCount`, `headCountKv`, `keyLength`, and `valueLength` to the TypeScript `GgufMetadataReport`, which the Rust side already returned.

### Tests & Tooling
- **IPC Contract Check:** New `scripts/check-ipc-contract.mjs` (`pnpm check:ipc`, run in CI) compares command registration, UI call sites, argument names, `ErrorCode` members, and field names of same-named types between `src/lib/ipc/` and `src-tauri/src/`.
- **New Rust Tests:** Hugging Face adapter (401/403/404/429 mapping, bounded retries, `Authorization` stripping on cross-origin redirects, cursor validation, sparse metadata), local model store (import, listing, confirmed deletion, hostile `install_dir`), credential input validation, live hardware scan invariants, updater checksum verification, and a cross-service `tests/install_flow.rs` (discover → install → Offline Mode → delete against a loopback mock Hub).
- **New UI Tests:** Settings, About, Overview, and the floating chat widget.

### Refactoring
- Split `commands/mod.rs` into per-feature modules, `domain/compatibility.rs` into `mod.rs` / `installed.rs` / `tests.rs`, extracted `AppSidebar` from `App.tsx`, and moved Discover's pure helpers to `classification.ts` and `license.ts`. No behavior change.

### Documentation
- Replaced pre-rebrand names, motto, palette, and CLI name in `docs/`; brought `docs/support-matrix.md` up to `v1.2.5` (MLX LM and ONNX Runtime GenAI execution); added `ADR-0006` recording that `v1.x` persists to JSON files rather than SQLite.

### Fixed
- Windows: removed the white system frame shown on the left, right and bottom edges of the fixed-size main window; rounded corners are now requested from the compositor (`adapters/window_chrome.rs`).
- Buttons on every page (48 call sites) plus Settings and About inputs and toggles now use the shared pill control styles in `src/components/controlStyles.ts`.
- Window minimize/restore and tray clicks no longer stall: the 50 synchronous IPC commands ran on the window thread and now run off it (`#[tauri::command(async)]`).
- Closing the main window with "Minimize to System Tray on Close" turned off now always exits the process; previously a hidden widget window could keep it alive with no window to restore.
- Ask Local: the floating widget and the Playground now work on the same chat session in both directions instead of the widget saving a separate `widget-*` session; the widget also no longer picks up text streamed for the Playground.
- Quitting (window close or tray menu) now also stops the Local API and LAN Web servers, and first asks for confirmation when a model, server or download is still active (`app:quit-requested`, `app_quit`).

## [1.2.5] — Ubuntu CI Lint Fix & Multimodal Screenshot Error Handling (2026-12-21)

### Improvements & Fixes
- **Ubuntu Rust CI Clippy Fix (`ptr_arg`):** Updated `capture_to_path` in `src-tauri/src/services/screenshot.rs` to accept `&Path` instead of `&PathBuf` across all platforms, resolving the `clippy::ptr_arg` failure on `ubuntu-latest`.
- **Widget Screenshot & `llama-server` Multimodal Fixes:**
  - Always include a `text` content part alongside `image_url` in `serialize_chat_messages` so image-only screenshot prompts do not trigger template errors.
  - Cap captured region screenshots to 1280px on the longest edge (preserving aspect ratio) to prevent oversized PNG payloads from overflowing `llama-server` context budgets.
  - Parse and surface `llama-server` HTTP error details (including a clear explanation when the active model lacks a vision `mmproj` projector instead of a raw `HTTP 500`).

## [1.2.4] — Fixed Window Size, Unified Widget Attachments & Region Screenshot Tool (2026-12-21)

### Highlights
- **Region-Selection Screenshot Capture in Floating Widget:** Added a native cross-platform screen capture service (`src-tauri/src/services/screenshot.rs`) and fullscreen selection overlay (`ScreenshotOverlayApp`, `?mode=snip`) supporting Windows (Per-Monitor DPI Aware v2), macOS (`screencapture`), and Linux (`grim`, `spectacle`, `gnome-screenshot`, `xfce4-screenshooter`, `scrot`, `import`). Dragging an area crops it to PNG and automatically attaches it to the widget chat with an inline thumbnail preview.
- **Unified Widget Attachment Button:** Combined the floating widget's separate file and image attachment buttons into a single multi-file attachment button that automatically detects images vs. text/code files, freeing the second slot for the region screenshot button.
- **Disabled Main Window Resizing:** Set `"resizable": false` on the main desktop window in `src-tauri/tauri.conf.json` for a fixed-size layout.

## [1.2.3] — Organization Updater Fix & Tarkon LAN Web Studio Refresh (2026-12-19)

### Improvements & Fixes
- **In-App Updater Organization Alignment (`NidusByte-Tech/tarkon`):** Updated the built-in GitHub Releases update checker and installer URL allowlist to `NidusByte-Tech/tarkon` with case-insensitive prefix validation. *(Note: users upgrading from `v1.2.1` or `v1.2.2` should download the `v1.2.3` installer once directly from GitHub Releases due to the repository transfer.)*
- **Tarkon LAN Web Studio Refresh:** Rebranded the private LAN Web UI header and pairing dialog to **Tarkon LAN (`TK`)** and aligned its dark (`#1F2423`) and light (`#EEF9F7`) themes with the desktop app.
- **Documentation & Screenshots:** Updated all project/package links to `NidusByte-Tech/tarkon` and refreshed all 19 README screenshots including the Tarkon LAN Web Studio preview.

## [1.2.2] — Theme Palette Refinement & Repository Alignment (2026-12-19)

### Improvements & Fixes
- **Dark & Light Theme Contrast Refinement:** Updated `src/styles/tokens.css` so the Dark theme uses `#1F2423` background with `#EEF9F7` primary text (and harmonized `#262C2B`/`#2E3534` surfaces), while the Light theme uses `#EEF9F7` background with `#1F2423` primary text.
- **Repository & Documentation Updates:** Updated repository links to `berksemerci/tarkon`, refreshed Tarkon UI & Spotlight widget screenshots, and stabilized loopback health fallback mock server tests.

## [1.2.1] — Tarkon (by NidusByte) Brand Identity & Theme Refresh (2026-12-19)

### Highlights
- **Official Product Rebrand to TARKON (by NidusByte):** Positioned **NidusByte** as the parent brand and rebranded the desktop application, icons, logos, motto (*"Awaken Intelligence."*), documentation, legal notices, and packaging manifests (`io.nidusbyte.tarkon`, `NidusByte.Tarkon`, `tarkon.rb`) to **Tarkon**.
- **Anatolian Core Theme Palette:** Updated `src/styles/tokens.css` to the official Tarkon **Dark Forest (`#1E2927`)**, **Pale Jade (`#EBFAF7`)**, and **Tarkon Green (`#133930`)** corporate themes with locally bundled **Space Grotesk** display typography.
- **Standalone `tarkon-cli` & Seamless Legacy Compatibility:** Renamed the Rust crate (`tarkon` / `tarkon_lib`) and headless CLI (`tarkon-cli`) while preserving automatic fallback to existing `nidusbyte` local data directories, `io.nidusbyte.desktop` OS keychain tokens, and onboarding state.

## [1.2.0] — Multi-Backend Inference & Floating Chat Widget (2026-12-15)

### Highlights
- **Multi-Backend Inference Architecture:** Extended `adapters/backends` and `RuntimeSupervisor` with unified launch specs (`RuntimeEngineId`, `BackendLaunchSpec`), loopback-only (`127.0.0.1`) CLI builders, and strategy-based health probing (`/health` and `/v1/models`) for **llama.cpp**, **Apple Silicon MLX LM**, and **ONNX Runtime GenAI**.
- **Per-Engine Manual Installation Guides & Backend Badges:** Replaced the single-engine manual setup block on the **AI Engine** page with per-backend `(i)` guide modals (official links, copyable install commands & managed folders for `llama.cpp`, `MLX LM`, and `ONNX Runtime GenAI`), and added engine status badges and missing-backend warnings to **My Models** and **Playground**.
- **Floating Spotlight Chat Widget:** Added an opt-in top-center floating chat widget (`widget_open`, `widget_close`, `widget_set_height` as async Tauri commands to prevent WebView2 deadlocks) with shared safe Markdown/LaTeX rendering (`SafeMessageBody`), transparent glass styling, multi-turn history persistence, and clean handoff back to the main Playground window.

## [1.1.3] — Memory Breakdown Tooltips, Snapshot Freshness TTL & Zero-RAM Handling (2026-12-15)

### Improvements & Fixes
- **Hardware Snapshot Freshness TTL:** Added a 30-second staleness check (`HARDWARE_SNAPSHOT_TTL_SECS`) to `hardware_scan` and `get_or_scan_hardware` so compatibility evaluations automatically refresh live RAM/VRAM readings instead of reusing stale snapshots.
- **Zero-RAM Telemetry Handling:** Preserved genuinely exhausted available RAM (`available == 0` while `used > 0`) as `Some(0)` instead of converting it to `None`, preventing false fallback to total physical RAM, and fixed the corresponding falsy-zero check in Discover model classification.
- **Physical RAM, OS Available RAM & GPU Offload/Hybrid VRAM Separation:** Extended `MemoryEstimate` with `systemRamBytes`, `osAvailableRamBytes`, and separate RAM vs. VRAM working-set/headroom fields so `GpuOffload` and `Hybrid` modes never label the total working set as required system RAM.
- **Portal-Based Memory Compatibility Tooltip:** Added a viewport-aware `MemoryCompatibilityTooltip` component (with `tr`/`en` localization, utilization bar, OS-reported memory disclaimer, and separate GPU VRAM + System RAM sections for offload/hybrid modes) that renders via React Portal without clipping behind scroll containers or footers.

## [1.1.2] — UI Design Refresh, Dedicated AI Engine & LAN Web Pages, and Persistent Download History (2026-12-14)

### Improvements & Fixes
- **UI & Design Token Refresh:** Updated Paper & Ink visual tokens, component styling, window geometry, and added dedicated **AI Engine** (`aiEngine`) and **LAN Web** (`lanWeb`) navigation pages.
- **Persistent Download History & Safe Cleanup:** Persisted local download history across restarts, cleaned up `.part` files upon job cancellation, and automatically cancelled paused downloads on application exit.
- **Pre-Release Legal & License Alignment:** Updated `PRIVACY.md`, `NOTICE`, `MODEL_LICENSE_POLICY.md`, and `docs/release-checklist.md` to document local download history, optional external runtimes (MLX LM / ONNX Runtime GenAI), and mandatory pre-release legal/license verification.

## [1.1.1] — Live Memory Guardrails, Discover Pagination & Updater Improvements (2026-12-14)

### Improvements & Fixes
- **Pre-Start Memory Guardrails & Swap/Pressure Scoring:** Added live pre-start memory verification before launching models, swap and macOS/Windows/Linux memory pressure scaling, and in-app update installer improvements.
- **Primary-GPU VRAM Fallback Logic:** Stopped secondary/integrated GPUs (such as Windows `Win32_VideoController` iGPUs without live VRAM counters) from triggering false-positive memory fallback banners when a primary discrete GPU is measured live.
- **Discover Pagination & Catalog Caching:** Fixed Next/Previous page navigation resetting back to Page 1 during active queries, prevented out-of-order response races, preserved Previous Page navigation on trailing empty pages, re-ran searches on format/sort changes, and included `filters.format` in backend catalog search cache keys.
- **Compact RAM Badges Across All Filters:** Displayed compact pill-shaped `X.X GB / Y.Y GB` memory badges with detailed hover tooltips across All, Recommended, Compatible, and Incompatible tabs.

## [1.1.0] — Hardware Intelligence (2026-12-13)

### Highlights
- **Quantization-Aware & Exact GGUF KV-Cache Modeling:** Upgraded `domain/compatibility.rs` to infer parameter scale from quantization bits-per-weight (`Q2`–`F32`) and extended `services/gguf_inspect` to read real GGUF v2/v3 attention dimensions (`head_count`, `head_count_kv`, `key_length`, `value_length`) for exact Transformer KV-cache memory computation (`FP16` and `Q8_0`).
- **Multi-GPU Tensor-Split & Layer Offload Estimation:** Aggregated discrete VRAM budgets across multi-GPU systems (keeping Apple Silicon unified memory un-double-counted), added `multiGpuTensorSplit`, `estimatedGpuOffloadPct`, `maxSafeContextTokens`, and the `compatibility_inspect_installed` command computing exact recommended `--n-gpu-layers` for installed GGUF models.
- **Hardware Intelligence Panel:** Added `hardware_intelligence` IPC command and a localized **Hardware Intelligence** summary panel on the Hardware page displaying hardware tier (`Entry`, `Standard`, `Workstation`, `Enthusiast`), recommended Q4 parameter scale, multi-GPU pool status, strengths, and real bottlenecks derived strictly from measured OS metrics.

## [1.0.3] — Backend Upstream License Verification & Per-Platform Notice Bundling (2026-12-13)

### Compliance & Integrity Improvements
- **Authoritative Backend License Verification (`license_accept`):** `license_accept` now independently cross-verifies `license_type`, `gated`, `publisher`, `license_url`, and `commit_sha` against the official Hugging Face Hub metadata via `state.catalog.details(...)` before recording any local acceptance, preventing client-side metadata spoofing.
- **Policy/Code Alignment (`MODEL_LICENSE_POLICY.md`):** Removed `openrail` and `bigscience-bloom-rail-1.0` from unconditional export examples so documentation matches backend AUP/RAIL blocking 1-to-1.
- **Per-Platform Verbatim Notice & SBOM Generation:** `release.yml` now runs `pnpm generate:notices` and `pnpm generate:sbom` on each OS runner before Tauri bundling so platform-specific Rust crates include their full verbatim upstream license texts, and verifies Windows CLI `.zip` legal contents alongside Linux `.deb` and macOS `.tar.gz`.

## [1.0.2] — Licensing, Distribution & Security Hardening (2026-12-13)

### Distribution, Licensing & Security Hardening
- **Strict Release Artifact Whitelist:** Restricted `.github/workflows/release.yml` to collect only official Tauri installer bundles (`release/bundle/{nsis,msi,dmg,deb,appimage}`) with an explicit fail-fast check blocking `build_script*`, `linuxdeploy*`, and raw unbundled binaries.
- **Standalone CLI Legal Packaging:** Packaged `nidusbyte-cli` as platform archives (`zip` / `tar.gz`) bundling `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `sbom.cdx.json`, and `licenses/`.
- **Verbatim Third-Party License Collection:** Generated and bundled `licenses/npm/NPM_THIRD_PARTY_LICENSES.txt` and `licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt` alongside `licenses/fonts/OFL-1.1-*.txt` into all installers, plus version-pinned `crates.io` source links for all `MPL-2.0` crates.
- **SPDX Precedence Fix:** Fixed `scripts/audit-licenses.mjs` to evaluate `OR` outside `AND` with an automated SPDX self-test.
- **Granular `ModelLicensePolicy` & Offline Bundle `legal/`:** Added structured `ModelLicensePolicy` (commercial/personal/redistribution/modification/fine-tuning/ShareAlike/AUP/gated) and embedded `legal/MODEL_LICENSE.txt`, `legal/ATTRIBUTION.md`, and upstream model legal files into exported offline bundles.
- **CSPRNG & Runtime Security Hardening:** Replaced timestamp/PID-based PIN/token generation in LAN Web Studio and Local API with OS CSPRNG (`getrandom`) and constant-time comparison (`constant_time_eq`); hardened `llama.cpp` installer with trusted HTTPS host validation, streaming SHA-256 verification, and Zip-Slip/Tar-Slip archive path checks.
- **Automated Release Checksum & Legal Verification:** Added `scripts/verify-release-checksums.mjs` and post-build `.deb`/CLI legal content verification in CI.

## [1.0.1] — Licensing, Distribution & Legal Compliance (2026-12-13)

### Compliance & Security Updates
- **Complete Third-Party & Font Licensing:** Added verbatim original SIL OFL-1.1 license files for all 6 bundled `@fontsource/*` font families under `licenses/fonts/`, regenerated a complete `THIRD_PARTY_NOTICES.md` covering all direct npm packages, 459 resolved Rust crates (including MPL-2.0 source-availability disclosures and Unicode-3.0 crates), and upgraded `sbom.cdx.json` with SPDX license metadata.
- **Automated Transitive License Audit:** Added `scripts/audit-licenses.mjs` (`pnpm audit:licenses`) and wired it into both CI and Release workflows to verify zero disallowed copyleft/unknown licenses across all transitive npm and Cargo dependencies.
- **Bundled Legal Documentation in Installers:** Configured `tauri.conf.json` (`bundle.licenseFile` + `bundle.resources`), Flathub packaging, and GitHub Release workflows so every installer package distributes `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `MODEL_LICENSE_POLICY.md`, `PRIVACY.md`, `DISCLAIMER.md`, `TRADEMARKS.md`, and `licenses/fonts/*`.
- **Revision-Bound Model License Verification:** Fixed `compute_license_hash` to bind `modelId | modelRevision | licenseType | licenseUrl | licenseTextSha256`, added tamper detection and strict revision matching in `verify_license_acceptance`, and enforced pre-download license verification in `installation_start`.
- **Strict Offline Export License Enforcement:** `export_offline_bundle` now blocks models with unspecified (`unknown`), unverified, `gated`, or redistribution-restricted licenses, and embeds verified license metadata into `bundle-manifest.json`.
- **Legal & Governance Documentation:** Added `NOTICE`, `TRADEMARKS.md`, `PRIVACY.md`, `DISCLAIMER.md`, `MODEL_LICENSE_POLICY.md`, `SECURITY.md`, and `CONTRIBUTING.md`.

## [1.0.0] — General Availability (2026-12-13)

### Highlights (`v0.2.0` → `v1.0.0`)
- **Overview Command Center & Hardware Telemetry Dashboard:** Live SVG donut telemetry for RAM, GPU VRAM, and Target Storage; real Windows/macOS/Linux hardware probing including RAM DDR generation, speed (MHz), manufacturer/model, and storage NVMe/SSD/HDD media type & drive model; multi-backend discovery (`llama.cpp`, `ONNX Runtime`, `MLX`).
- **Multi-Format Discovery & NidusByte License Manager:** Dynamic Hugging Face Hub search for `GGUF`, `Safetensors`, `ONNX`, and `MLX` with cursor pagination, strict available-memory compatibility classification, mandatory license badges, pre-download license confirmation modal, and local acceptance audit log.
- **Modern Downloads Manager:** 4-column KPI strip, Active/History tabs, live speed & ETA, SHA-256 verification badges, drag-and-drop model import, and installed model history.
- **Offline Playground, Document/Vision Analysis & LoRA Studio:** Multi-session persistent chat history, rich Markdown & math rendering, PDF/DOCX/TXT/code document context, multimodal vision (`mmproj`), direct `--lora` execution, custom assistant profiles, pure-Rust GGUF v2/v3 metadata inspector, and local JSONL training dataset curation.
- **Full OpenAI-Compatible Loopback API & Private LAN Web Studio:** Loopback (`127.0.0.1`) OpenAI gateway with real-time **SSE streaming** (`/v1/chat/completions`, `/v1/completions`), `/v1/embeddings`, `/v1/models`, and IDE/SDK templates; plus opt-in RFC-1918 private LAN Web Studio with 6-digit PIN + Bearer auth, Dark/Light corporate themes, and Markdown/math rendering.
- **System Integration, Verified Backups & Standalone CLI:** Minimize-to-System-Tray, opt-in OS login autostart, `.gguf` file association, floating `Ctrl+K` Command Palette, theme-synchronized taskbar/tray icons, SHA-256 workspace backup/restore, air-gapped offline bundles, and standalone `nidusbyte-cli` binary.
- **Corporate Dual-Theme Polish:** Pure corporate turquoise Dark Ink theme and low-glare Soft Paper Light theme with pure corporate olive accents.
- **Distribution & Packaging:** 3-platform GitHub Release workflow building desktop installers + standalone `nidusbyte-cli` + SHA-256 checksums + CycloneDX SBOM, plus `winget`, `Homebrew Cask`, and `Flathub` packaging manifests under `packaging/`.

## [0.1.0] — Pre-Release (Stages 0–9 Complete)

### Stage 0 — Foundation
- Established Tauri 2 + React + TypeScript (strict) + Rust + Vite + pnpm architecture with Apache-2.0 license and ADRs (`0001`–`0004`).
- Added NidusByte brand tokens, WCAG 2.2 AA dark/light themes, locally bundled fonts (Space Grotesk, Inter, JetBrains Mono), TR/EN localization, strict CSP, and least-privilege Tauri capabilities.

### Stage 1 — Hardware Scanner
- Added native OS hardware scanning (`sysinfo` + runtime CPU instruction sets + optional `nvidia-smi`, Windows CIM, macOS `system_profiler`, Linux `lspci`) with honest `null` handling for unknown values and unified memory awareness.

### Stage 2 — Hugging Face Catalog
- Implemented official Hugging Face Hub API integration (search, pagination, model details, file tree), TTL caching, OS keychain token storage (`keyring`), cross-host redirect Authorization protection, 401/403/429 handling, and model card Markdown sanitization.

### Stage 3 — Compatibility Engine
- Implemented split GGUF shard grouping, hard-gate validation, RAM/VRAM/unified-memory working-set estimation, explainable 0–100 scoring, and transparent installation planning.

### Stage 4 — Download Manager & Local Model Store
- Implemented resumable `.part` downloads (`206 Partial Content` resume, `200 OK` safe reset), streaming SHA-256 and GGUF header verification, atomic installation manifests, offline local GGUF import, and explicit confirmation delete.

### Stage 5 — Runtime Supervisor & Playground
- Implemented loopback-only (`127.0.0.1`) `llama.cpp` (`llama-server`) supervision, hardware-aware auto-configuration profiles (`Eco`, `Balanced`, `Performance`), OOM detection with CPU fallback suggestion, and streaming Playground chat with cancellation.

### Stage 6 — MVP Polish
- Added atomic `settings.json` persistence, custom models directory setting, catalog cache clearing, active-model delete protection, live Overview status cards, and accessibility improvements.

### Stage 7 — Benchmark & Opt-in Local API
- Added reproducible local benchmarking (warmup + measured runs, median TTFT & tokens/s, local `benchmarks.json` persistence).
- Added opt-in loopback-only (`127.0.0.1`) Local API gateway (disabled by default) with Bearer API key authentication, request size limit, sliding-window rate limiting, and explicit CORS allowlist.

### Stage 8 — Offline Export/Import & Revision Updates
- Added SHA-256 verified offline bundle export/import with strict path-traversal protection and zero secret/chat leakage.
- Added non-destructive Hugging Face revision update checks preserving older revisions for rollback.

### Stage 9 — Release & Packaging Readiness
- Added 3-platform draft release packaging workflow (`Windows x64`, `Linux x64`, `macOS Apple Silicon`) with SHA-256 checksums, CycloneDX SBOM generation (`pnpm sbom`), `THIRD_PARTY_NOTICES.md`, and `docs/release-checklist.md`.
