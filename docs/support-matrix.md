# Tarkon Platform & Backend Support Matrix

> Last updated: 2027-01-02 (`v1.3.2` — Models Keep Answering; Server Engine on `main`, planned for `v1.4.0`)

Untested platform, hardware, or GPU backend combinations are explicitly marked **`unverified`**. CI build success alone does not verify real-hardware GPU inference performance. Unsigned bundles are never advertised as signed.

## Operating Systems

| Platform | Target Triple | Build & Test Status | Hardware Scan QA | Runtime / Inference QA | Installer / Signing |
|---|---|---|---|---|---|
| Windows x64 | `x86_64-pc-windows-msvc` | Verified (`pnpm` + `cargo test/clippy` + `audit:licenses` + live `tauri dev`) | Verified (live Windows host scan) | Loopback SSE mock verified; real `llama-server` host QA `unverified` | NSIS / MSI + `tarkon-cli` + bundled `legal/` (**`unsigned`** until signing cert configured) |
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
| `ONNX Runtime GenAI` | Windows x64, Linux x64, macOS Apple Silicon | Implemented (real binary discovery) | Implemented since `v1.2.0` (loopback `127.0.0.1`, user-installed runtime) | Launch-argument and health-probe unit tests only; real inference `unverified` | ONNX Runtime GenAI server; manual install guide on the AI Engine page |
| `MLX LM` | macOS Apple Silicon | Implemented (real runtime discovery) | Implemented since `v1.2.0` (loopback `127.0.0.1`, user-installed runtime) | Launch-argument and health-probe unit tests only; real inference `unverified` | MLX LM server; manual install guide on the AI Engine page |

## Manual Feature Checks

Run on 2026-12-22 on one Windows 11 x64 machine (RTX 5060) with a development build of `v1.3.1` before its release and `unsloth/Qwen3.5-4B-GGUF` (Q6_K_XL). Not repeated on Linux or macOS (`unverified`).

| Feature | Result |
|---|---|
| Send, edit and resend, regenerate, branch | Works |
| Chat rename, pin, Markdown export | Works |
| Answer from a knowledge source, shown in the Playground and the widget | Works |
| Widget and Playground continue the same chat | Works |
| Model comparison | Works. Both entries pointed to the same model file; two different models are `unverified` |
| Global shortcut `Ctrl+Shift+Space` | Works, sent as simulated key presses. Found and fixed: main window not restored, answer area cut off |
| Tray menu language (Turkish and English) | Works |
| Workspace backup contains knowledge sources | Export checked in the app; restore covered by a unit test only |
| Tool call display in the widget | `unverified` in the app; the question shown for tool results is unit-tested |
| Download queue, priority and speed limit | Tested in code against a loopback server; `unverified` with real downloads |
| Published Windows installer, in-app update from `v1.2.5` | `unverified` |
| 300 answers in a row from one running model | Works with `llama-server` build 13171 on 2027-01-02, run through the runtime code, not in the application window. Before the fix, an engine started the same way stopped after 123 |

## Server Engine

`tarkon-cli serve`, described in [`server-engine.md`](server-engine.md).

| Check | Result |
|---|---|
| Automated `serve` tests with a stand-in for `llama-server` | Pass in CI on Linux, Windows and macOS, and on Linux also as the static build |
| Static Linux x64 package | Built and checked in CI: version, no dynamic libraries, legal files |
| Real `llama-server` and `unsloth/Qwen3.5-4B-GGUF` on Windows 11 (2027-01-01, development build) | Works: health from 503 to 200, request without the key refused, chat answered, two streamed answers at the same time, no process left after `serve` was ended |
| Real `llama-server` and a small model in an Ubuntu 24.04 container without network, read-only, unprivileged user | Run on 2026-12-22 and recorded in the OTAVYA component contract: health, key check, loopback only and exit code 0. `libgomp` was supplied separately |
| Linux with an NVIDIA GPU | `unverified` |
| Installed on a real server | `unverified` |
