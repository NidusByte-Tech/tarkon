# NidusByte Platform & Backend Support Matrix

> Last updated: 2026-12-12 (Stage 1 — Hardware Scanner)

Untested combinations are explicitly marked **`unverified`**. CI build success alone does not verify GPU inference performance.

## Operating Systems

| Platform | Target Triple | Build Status | Hardware Scan QA | Runtime / Inference QA | Installer / Signing |
|---|---|---|---|---|---|
| Windows x64 | `x86_64-pc-windows-msvc` / `x86_64-pc-windows-gnu` | Stage 1 verified (`pnpm` + `cargo test/clippy`) | Verified (live scan test) | `unverified` | `unverified` |
| Linux x64 | `x86_64-unknown-linux-gnu` | CI verified (`ubuntu-latest`) | Fixture tests only (`unverified` on real host) | `unverified` | `unverified` |
| macOS Apple Silicon | `aarch64-apple-darwin` | CI verified (`macos-14`) | Fixture tests only (`unverified` on real host) | `unverified` | `unverified` |

## Acceleration Backends (Planned for `llama.cpp`)

| Backend | Target Platforms | Verification Status | Notes |
|---|---|---|---|
| CPU (fallback) | Windows x64, Linux x64, macOS Apple Silicon | `unverified` | Baseline fallback |
| Metal | macOS Apple Silicon | `unverified` | Unified memory aware |
| CUDA | Windows x64, Linux x64 (NVIDIA) | `unverified` | Requires user-installed NVIDIA driver |
| Vulkan | Windows x64, Linux x64 (AMD/Intel/NVIDIA) | `unverified` | Evaluated per tested driver |
| ROCm / HIP | Linux x64 / Windows x64 (AMD) | `unverified` | Only enabled on verified combinations |
