# Tarkon (by NidusByte) Release Checklist & Open Blockers

Per [`docs/PROJECT_SPEC.md`](PROJECT_SPEC.md) §14 and §19, **`v1.0.0`** must not be published until the project owner completes and signs off on the following real-device and infrastructure checks:

## 1. Real-Device Platform QA
- [ ] **Windows x64** (`x86_64-pc-windows-msvc`): fresh installer run, live hardware scan (CPU-only + NVIDIA/AMD GPU), Hugging Face download + resume, real `llama-server` GGUF inference while offline, uninstall preserving user models by default.
- [ ] **Linux x64** (AppImage & `.deb`): fresh install, live hardware scan, Vulkan/CUDA/CPU `llama-server` smoke test, offline inference verification.
- [ ] **macOS Apple Silicon** (`aarch64-apple-darwin`, DMG): fresh install, unified memory hardware scan, Metal `llama-server` smoke test, offline inference verification.

## 2. Signing, Notarization & Supply Chain
- [ ] Configure Windows Authenticode signing certificate in release CI (until configured, bundles are explicitly marked **`unsigned`**).
- [ ] Configure Apple Developer ID Application signing & notarization credentials for macOS DMG.
- [ ] Run `corepack pnpm generate:sbom` and verify `sbom.cdx.json` + `SHA256SUMS-*.txt` accompany release artifacts.
- [ ] Verify pinned `llama.cpp` runtime release checksums per target platform.
- [ ] Confirm each platform's `SHA256SUMS-<OS>.txt` (`Windows`, `Linux`, `macOS`) is attached to the release and lists the installer: the in-app updater refuses to open an installer it cannot match against that file.

## 3. Legal, Brand & Accessibility Sign-Off
- [ ] Confirm trademark/domain/motto clearance for `TARKON`, the `NidusByte` parent brand, and `Awaken Intelligence.`.
- [ ] Manual visual verification of small app icons (`16x16`–`64x64`) and WCAG 2.2 AA contrast audit in dark and light themes across TR/EN locales.

## 4. Mandatory Pre-Release License & Legal Review (Every Release)
Before tagging and publishing **any** release (`vX.Y.Z`), verify:
- [ ] Run `node scripts/audit-licenses.mjs` and confirm `0` npm violations, `0` Cargo violations, and `0` missing license artifacts.
- [ ] Review `PRIVACY.md` for any new locally stored files/state, optional network endpoints, or UI features (e.g., LAN Web, AI Engine, Downloads history).
- [ ] Review `NOTICE`, `MODEL_LICENSE_POLICY.md`, `DISCLAIMER.md`, and `TRADEMARKS.md` for any newly exposed runtimes, model formats, brand assets, or UI disclosures.
- [ ] Confirm `THIRD_PARTY_NOTICES.md` and `sbom.cdx.json` are up to date (and regenerated per platform in `.github/workflows/release.yml`).
- [ ] Confirm version strings match across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, `CHANGELOG.md`, `packaging/*`, and fallback UI labels.
