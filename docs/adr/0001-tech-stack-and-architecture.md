# ADR-0001: Technology Stack and Application Architecture

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** Project Owner

## Context

NidusByte is a cross-platform desktop application (Windows x64, Linux x64, macOS Apple Silicon) that scans local hardware, queries the Hugging Face Hub, downloads large model files, and supervises local LLM runtimes. It requires:

- A low memory footprint so desktop UI overhead does not compete with local LLM weights and KV cache.
- Modern, accessible, responsive desktop UI with dark/light themes and Turkish/English localization.
- Strong OS-level security boundaries, native hardware inspection, streaming HTTP downloads, SQLite persistence, and OS keychain integration.

## Decision

1. **Desktop & Backend Runtime:** **Tauri 2** with a **Rust** application core (`src-tauri/`).
2. **Frontend:** **React 19** + **TypeScript (strict)** + **Vite**, managed with **pnpm**.
3. **Styling & UI Foundation:** **Tailwind CSS v4** paired with CSS custom properties for NidusByte brand tokens (`src/styles/tokens.css`), **Lucide React** for crisp vector iconography, and accessible semantic primitives.
4. **Typography:** Local bundled fonts via `@fontsource/space-grotesk`, `@fontsource/inter`, and `@fontsource/jetbrains-mono` — zero remote CDN requests.
5. **Localization:** `i18next` + `react-i18next` with `tr` and `en` namespaces; zero hardcoded UI strings.
6. **Persistence & Secrets (upcoming stages):** SQLite (via `rusqlite` or `sqlx`, finalized in Stage 1/2) for local manifests and cache; OS credential store for optional Hugging Face tokens.
7. **Strict Layer Separation:**
   - UI interacts with the backend strictly through typed Tauri IPC commands and events (`src/lib/ipc/` ↔ `src-tauri/src/commands/`).
   - `src-tauri/src/domain/` remains pure and independent of HTTP, OS, and SQLite implementations.
   - All network, filesystem, process, and credential operations remain in Rust.

## Alternatives Considered

- **Electron:** Rejected due to higher baseline RAM usage and bundle size, which directly competes with local AI model memory budgets.
- **Pure Native UI (SwiftUI / WinUI / GTK):** Rejected due to tripling UI maintenance cost across Windows, Linux, and macOS.

## Consequences

- Minimal idle memory footprint and small native installers.
- Strong compile-time safety across Rust domain/services and TypeScript strict UI.
- Developers need both Node.js (pnpm) and Rust toolchains; end users receive native installers with no runtime prerequisites.
