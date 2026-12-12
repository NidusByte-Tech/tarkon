# ADR-0004: User-Controlled Flexible Network Mode (Online / Offline)

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** Project Owner

## Context

Users have different operational needs when installing and running local AI models:
- Some users want strict offline / air-gapped operation once models are installed (or want to import local GGUF / offline bundles without ever touching the internet).
- Other users prefer keeping network access enabled during installation and daily use so they can browse Hugging Face, download additional quantizations, or check for model/runtime updates on demand.

## Decision

1. **User-Controlled Flexibility:** Whether NidusByte operates with network access enabled (**Online**) or disabled (**Offline**) during model installation and usage is strictly a user choice that can be toggled at any time in Settings (and surfaced clearly in the top status bar).
2. **Installation Flexibility:**
   - **Online:** Discover and download models/runtimes from Hugging Face Hub and verified runtime channels.
   - **Offline:** Import local GGUF files or verified offline export bundles without requiring network connectivity.
3. **Execution Invariant:** Regardless of Online or Offline mode, model inference remains local on the user's machine; NidusByte never performs cloud inference, telemetry, or unauthorized data transmission.
4. **Enforcement:** When Offline Mode is enabled by the user, all application-level outbound HTTP clients (catalog, downloads, update checks) block requests cleanly with an explicit `OFFLINE_BLOCKED` error and actionable message.

## Consequences

- Accommodates both strict privacy/offline workflows and convenient connected model management without forcing a single rigid mode.
- Keeps security and privacy guarantees intact in both modes.
