# ADR-0005: Opt-In OpenRouter API Integration & Enriched Discover Metadata

- **Status:** Proposed
- **Date:** 2026-12-16
- **Deciders:** Project Owner

## Context

NidusByte is a local-first AI desktop application whose default catalog is Hugging Face Hub and whose default inference runs locally on user hardware (`ADR-0002`, `ADR-0004`). However, users who want to compare local models against hosted models, or temporarily use larger frontier models when their hardware cannot run them locally, benefit from an **optional, strictly opt-in** OpenRouter API integration.

In addition, users evaluating models in **Discover (`Keşfet`)** need clearer capacity and cost metadata—specifically **context window**, **input/output token limits**, and (for OpenRouter models) **input/output pricing**—to make informed decisions.

## Decision

1. **Strictly Opt-In & Disabled by Default:**
   - OpenRouter integration is **disabled by default** in Settings (`src/features/settings/SettingsPage.tsx`), configured via a dedicated **OpenRouter API** card placed directly beneath the existing **Hugging Face Access Token (Optional)** card.
   - When disabled, NidusByte behaves identically to its local-first baseline: zero OpenRouter network calls, Hugging Face Hub remains the sole online catalog, and all inference remains 100% local.
   - Enabling OpenRouter requires explicit user opt-in and displays a clear privacy notice stating that prompts sent to an OpenRouter model leave the device and are routed through OpenRouter's API.

2. **Offline Mode Invariant (`ADR-0004`):**
   - When Offline Mode is enabled, all OpenRouter catalog and inference requests are strictly blocked in the Rust backend with `OFFLINE_BLOCKED`.

3. **Architecture & Credential Hygiene:**
   - All OpenRouter HTTP communication (`GET https://openrouter.ai/api/v1/models`, `POST https://openrouter.ai/api/v1/chat/completions`) resides strictly in the Rust backend (`src-tauri/src/adapters/openrouter/`). The React/TypeScript UI communicates exclusively via typed Tauri IPC commands and streaming events.
   - The OpenRouter API key is stored exclusively in the OS Credential Store (`keyring`), never in SQLite, frontend state, logs, crash reports, or workspace backups/exports.
   - Prompts, completions, and API keys are never logged.

4. **Discover (`Keşfet`) Source Switching & Enriched Metadata:**
   - When OpenRouter integration is enabled, Discover exposes a provider/source selector allowing users to browse and select models directly from **OpenRouter** alongside **Hugging Face (Local)**.
   - **Token & Context Metadata (All Models):** Discover cards and model detail modals display **Context Length** and **Input / Output Token Limits** whenever provided by authoritative metadata (OpenRouter API fields `context_length` and `top_provider.max_completion_tokens`; Hugging Face `config.json` / GGUF metadata where available). Missing fields are shown as unknown (`null`) and never fabricated.
   - **Pricing Metadata (OpenRouter Models):** OpenRouter model cards and details additionally display **Input Price** (`pricing.prompt`) and **Output Price** (`pricing.completion`) normalized per 1M tokens (with a clear `Free` indicator when cost is `0`), plus optional sorting/filtering by price and context window.

5. **Clear Execution Boundary in Playground:**
   - Selecting an OpenRouter model in Discover allows launching it directly in **Playground** with a prominent visual badge distinguishing **OpenRouter (Cloud API)** from **Local Inference** so users always know where their prompt is processed.

## Consequences

- Preserves NidusByte's zero-telemetry, local-first guarantee by default while giving power users seamless hybrid access to OpenRouter models.
- Enriches Discover across both local and OpenRouter catalogs with transparent context window and input/output token visibility.
- Keeps security boundaries intact via OS keychain storage, Rust-only networking, typed IPC, and strict Offline Mode enforcement.
