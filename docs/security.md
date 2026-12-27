# Tarkon Security Architecture

This document summarizes the security boundaries enforced across Tarkon (see [`docs/PROJECT_SPEC.md`](PROJECT_SPEC.md) §14 for full requirements).

## Core Security Invariants

1. **Zero Telemetry & User-Controlled Network Mode:**
   - No analytics, crash uploads, remote fonts, or remote scripts in either Online or Offline mode.
   - Network access for model installation and usage is user-controlled and toggleable at any time: when Offline Mode is enabled, all application-initiated outbound network requests (catalog, downloads, update checks) are blocked while local models continue running; when Online Mode is enabled, only explicit user-triggered catalog/download/update actions use the network.
2. **Least-Privilege WebView & IPC:**
   - Strict Content Security Policy (CSP) disabling inline scripts, remote scripts, and remote frames.
   - Minimal Tauri capabilities (`src-tauri/capabilities/default.json`); no arbitrary shell execution or unrestricted filesystem access from the UI.
   - All IPC inputs are strongly typed and validated on the Rust side.
3. **Credential Hygiene:**
   - Optional Hugging Face access tokens and opt-in OpenRouter API keys (`ADR-0005`, on hold, not implemented) are stored exclusively in the OS credential store (keychain), never in SQLite, frontend state, logs, URL queries, or offline exports.
   - `Authorization` headers are never forwarded to untrusted redirect hosts.
   - OpenRouter integration is disabled by default and strictly blocked when Offline Mode is active (`OFFLINE_BLOCKED`).
4. **Untrusted Model & Catalog Data:**
   - Model cards and chat Markdown are sanitized (no scripts, iframes, or automatic external images).
   - No `trust_remote_code` and no execution of Python/JS/binaries from model repositories.
   - All file paths are canonicalized and verified against allowed roots to prevent path traversal and symlink escapes.
   - Downloads use `.part` staging, atomic renames, size/format verification, and SHA-256 verification where available.
5. **Local Process & API Isolation:**
   - `llama-server` binds strictly to `127.0.0.1` with dynamic ports and explicit OS argument vectors (no shell string interpolation).
   - Binding to `0.0.0.0` is prohibited in MVP and v1.
   - External Local API access is disabled by default (v1 opt-in with API key, rate limits, and explicit CORS).
6. **Application Updates:**
   - Update checks and installer downloads are user-triggered, blocked in Offline Mode, and restricted to `https://github.com/NidusByte-Tech/tarkon/releases/download/<tag>/<file>`.
   - The installer is hashed while it downloads and compared with the release's `SHA256SUMS-<OS>.txt`; on a missing manifest, a missing entry, or a mismatch the file is deleted and never opened.
   - The manifest is published in the same release as the installer, so this check catches corrupted or swapped assets but does not replace OS code signing (see `docs/release-checklist.md` §2).
