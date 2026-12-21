# ADR-0006: JSON File Persistence Instead of SQLite (v1.x)

- **Status:** Proposed — documents the shipped `v1.2.x` behavior; awaiting Project Owner sign-off
- **Date:** 2026-12-21
- **Deciders:** Project Owner

## Context

[`docs/PROJECT_SPEC.md`](../PROJECT_SPEC.md) §4.2 and §11 propose SQLite (with versioned migrations) plus local manifests as the storage layer, and ADR-0001 lists SQLite in the suggested stack. The implementation never adopted it: `src-tauri/Cargo.toml` has no SQLite dependency and there is no `src-tauri/migrations/` directory. Until now this difference was not recorded anywhere.

What Tarkon actually persists under the app-data root (`tarkon/`, falling back to a pre-existing legacy `nidusbyte/` directory):

| Data | Location |
|---|---|
| Settings | `settings.json` (written to `settings.json.tmp`, then renamed) |
| Download history | `downloads_history.json` |
| Benchmark results | `benchmarks.json` |
| Per-model preferences | `model_prefs.json` |
| Chat sessions | `chats/<id>.json` |
| Curated training examples | `training_examples.jsonl` |
| Installed models | `models/` with a `manifest.json` per installation |
| Secrets | OS credential store only (never on disk) |

## Decision

1. For the `v1.x` line, structured JSON files under the app-data root are the persistence layer. No SQLite database is created.
2. Every write of a JSON state file must go through a temporary file followed by an atomic rename, so a crash cannot leave a truncated file.
3. Each file's schema must stay backward compatible within `v1.x`: new fields are optional with defaults, and unknown fields are tolerated on read.
4. SQLite is reconsidered when a feature needs indexed queries or transactions across entities. The first such feature on the roadmap is the `v1.4.0` Local Knowledge vector index; adopting it requires a follow-up ADR covering the migration from these JSON files.

## Consequences

- No native database dependency to build, bundle, license-audit, or migrate; state files stay human-inspectable and trivially included in workspace backups.
- No cross-file transactions: operations touching several files (for example deleting a model and its preferences) are not atomic as a group.
- Whole-file rewrites scale poorly; chat history and download history grow without an index, which is acceptable at current sizes but is a known limit.
- The spec's `db/nidusbyte.sqlite` path and "DB migration" requirements in §11 describe the target design, not the current product. §11 now links here.

## Alternatives Considered

- **Adopt SQLite now (`rusqlite` bundled):** matches the spec, but adds a native dependency and a one-way data migration for every existing install with no feature that currently needs it.
- **Keep the difference undocumented:** rejected; the spec is the stated technical reference and must not describe storage that does not exist.
