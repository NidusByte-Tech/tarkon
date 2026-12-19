# Tarkon (by NidusByte) Disclaimer & Limitation of Liability

**Effective Date:** 2026-12-19  
**Project:** Tarkon by NidusByte (`https://github.com/NidusByte-Tech/tarkon`)

---

## 1. "AS IS" Software Warranty Disclaimer

Tarkon (by NidusByte) is free, open-source software distributed under the **Apache License, Version 2.0** (`LICENSE`). Consistent with Apache-2.0 Sections 7 and 8, the software is provided **"AS IS"**, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied, including without limitation warranties of merchantability, fitness for a particular purpose, accuracy, or non-infringement.

---

## 2. AI Model Outputs & Accuracy

Tarkon is a local orchestration and management tool for running third-party AI models on your own hardware. Tarkon / NidusByte maintainers **do not author, train, host, or endorse** the AI models you download or import.

- AI models may generate inaccurate, incomplete, biased, outdated, or misleading outputs ("hallucinations").
- Model outputs must **not** be relied upon as professional legal, medical, financial, engineering, or safety-critical advice.
- You are solely responsible for verifying outputs before acting on them.

---

## 3. Hardware Resource Usage & System Stability

Running large local AI models requires significant CPU, GPU, RAM, VRAM, disk space, and thermal capacity.

- Hardware compatibility estimates in Tarkon are heuristic approximations based on reported system metrics and model metadata.
- Untested hardware/OS/backend combinations are explicitly marked `unverified` in `docs/support-matrix.md`.
- Tarkon / NidusByte maintainers are not liable for system slowdowns, out-of-memory conditions, GPU driver crashes, thermal throttling, battery drain, or data loss caused by running heavy local workloads.

---

## 4. Third-Party Models, Licenses & Legal Compliance

- You are solely responsible for reviewing and complying with the upstream license terms, acceptable use policies, export controls, and redistribution restrictions of every AI model you download, import, run, or export.
- See `MODEL_LICENSE_POLICY.md` for details on how Tarkon separates application licensing from model licensing.

---

## 5. Unsigned Draft Releases

Unless explicitly stated and cryptographically verifiable in release notes, draft or community builds may be unsigned by OS code-signing authorities. Always verify SHA-256 checksums (`SHA256SUMS-*.txt`) published alongside official GitHub Releases before installing.
