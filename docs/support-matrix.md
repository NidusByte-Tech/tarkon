# NidusByte Platform & Backend Support Matrix

> Last updated: 2026-12-13 (`v1.0.3` — Backend Upstream License Verification & Per-Platform Notice Bundling)

Untested platform, hardware, or GPU backend combinations are explicitly marked **`unverified`**. CI build success alone does not verify real-hardware GPU inference performance. Unsigned bundles are never advertised as signed.

## Operating Systems

| Platform | Target Triple | Build & Test Status | Hardware Scan QA | Runtime / Inference QA | Installer / Signing |
|---|---|---|---|---|---|
| Windows x64 | `x86_64-pc-windows-msvc` | Verified (`pnpm` + `cargo test/clippy` + `audit:licenses` + live `tauri dev`) | Verified (live Windows host scan) | Loopback SSE mock verified; real `llama-server` host QA `unverified` | NSIS / MSI + `nidusbyte-cli` + bundled `legal/` (**`unsigned`** until signing cert configured) |
| Linux x64 | `x86_64-unknown-linux-gnu` | CI (`ubuntu-latest`) | Fixture tests only (`unverified` on real host) | `unverified` | AppImage / `.deb` / Flathub manifest + bundled `legal/` (**`unsigned`**) |
| macOS Apple Silicon | `aarch64-apple-darwin` | CI (`macos-latest`) | Fixture tests only (`unverified` on real host) | `unverified` | DMG + Homebrew Cask manifest + bundled `legal/` (**`unsigned`** unless Apple secrets configured) |

## Inference Backends

| Backend | Target Platforms | Detection Status | Execution Status | Verification Status | Notes |
|---|---|---|---|---|---|
| `llama.cpp` (`llama-server`, CPU fallback) | Windows x64, Linux x64, macOS Apple Silicon | Implemented | Implemented (loopback `127.0.0.1`) | Mock SSE verified; real hardware `unverified` | Baseline fallback; HTTPS + SHA-256 + archive traversal checked installer |
| `llama.cpp` (Metal) | macOS Apple Silicon | Implemented | Implemented | `unverified` | Unified memory aware |
| `llama.cpp` (CUDA) | Windows x64, Linux x64 (NVIDIA) | Implemented | Implemented | `unverified` | Requires user-installed NVIDIA driver |
| `llama.cpp` (Vulkan) | Windows x64, Linux x64 (AMD/Intel/NVIDIA) | Implemented | Implemented | `unverified` | Evaluated per tested driver |
| `llama.cpp` (ROCm / HIP) | Linux x64 / Windows x64 (AMD) | Implemented | Planned / opt-in | `unverified` | Only enabled on verified combinations |
| `ONNX Runtime` | Windows x64, Linux x64, macOS Apple Silicon | Implemented (real binary/lib discovery) | Planned (`v1.2.0`) | `unverified` | Discovery only in `v1.0.x` |
| `MLX` | macOS Apple Silicon | Implemented (real runtime discovery) | Planned (`v1.2.0`) | `unverified` | Discovery only in `v1.0.x` |
