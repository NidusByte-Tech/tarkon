# ADR-0003: Licensing and Initial Distribution Matrix

- **Status:** Accepted
- **Date:** 2026-12-12
- **Deciders:** Project Owner

## Context

NidusByte is distributed as free, open-source desktop software across multiple operating systems. Clear licensing and honest platform support commitments are required before public releases.

## Decision

1. **License:** **Apache License, Version 2.0** (`LICENSE`). Third-party dependencies and downloaded AI models remain governed by their own respective licenses.
2. **Initial Distribution Matrix:**
   - **Windows x64** (installer format MSI/NSIS to be finalized in Stage 9)
   - **Linux x64** (AppImage / `.deb` to be finalized in Stage 9)
   - **macOS Apple Silicon** (`aarch64-apple-darwin`, DMG)
3. **Verification Honesty:** Any OS/architecture/GPU backend combination not tested on real hardware must be marked `unverified` in `docs/support-matrix.md`.
4. **Code Signing:** Release artifacts will not be advertised as signed/notarized until valid OS signing certificates and notarization pipelines are configured and verified.

## Consequences

- Permissive open-source adoption with explicit patent grant via Apache-2.0.
- Focused QA matrix for initial releases without overpromising unsupported architectures.
