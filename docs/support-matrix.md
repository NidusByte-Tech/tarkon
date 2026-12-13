# NidusByte Platform & Backend Support Matrix

> Last updated: 2026-12-13 (Stage 9 — Release & Packaging Ready, `v0.1.0`)

Untested combinations are explicitly marked **`unverified`**. CI build success alone does not verify GPU inference performance. Unsigned draft bundles are never advertised as signed.

## Operating Systems

| Platform | Target Triple | Build & Test Status | Hardware Scan QA | Runtime / Inference QA | Installer / Signing |
|---|---|---|---|---|---|
| Windows x64 | `x86_64-pc-windows-msvc` / `x86_64-pc-windows-gnu` | Verified (`pnpm` + `cargo test/clippy` + live `tauri dev`) | Verified (live scan test) | Mock loopback SSE verified; real `llama-server` `unverified` | Draft CI (NSIS/MSI, **`unsigned`**) |
| Linux x64 | `x86_64-unknown-linux-gnu` | CI (`ubuntu-latest`) | Fixture tests only (`unverified` on real host) | `unverified` | Draft CI (AppImage/deb, **`unsigned`**) |
| macOS Apple Silicon | `aarch64-apple-darwin` | CI (`macos-latest`) | Fixture tests only (`unverified` on real host) | `unverified` | Draft CI (DMG, **`unsigned`**) |

## Acceleration Backends (Planned for `llama.cpp`)

| Backend | Target Platforms | Verification Status | Notes |
|---|---|---|---|
| CPU (fallback) | Windows x64, Linux x64, macOS Apple Silicon | `unverified` | Baseline fallback |
| Metal | macOS Apple Silicon | `unverified` | Unified memory aware |
| CUDA | Windows x64, Linux x64 (NVIDIA) | `unverified` | Requires user-installed NVIDIA driver |
| Vulkan | Windows x64, Linux x64 (AMD/Intel/NVIDIA) | `unverified` | Evaluated per tested driver |
| ROCm / HIP | Linux x64 / Windows x64 (AMD) | `unverified` | Only enabled on verified combinations |
