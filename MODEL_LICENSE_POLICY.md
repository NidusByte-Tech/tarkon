# NidusByte Model License Policy

**Last updated:** 2026-12-14

NidusByte is licensed under the **Apache License, Version 2.0** (`LICENSE`). That license applies **only to the NidusByte application source code and documentation** — **never** to third-party AI model weights, tokenizers, or model artifacts discovered, downloaded, imported, or run through NidusByte.

---

## 1. Strict Separation of Licenses

- **Application Code:** Apache-2.0 (`LICENSE`).
- **Bundled Fonts & Libraries:** Governed by their respective open-source licenses (`THIRD_PARTY_NOTICES.md`, `licenses/fonts/`).
- **External Local Runtimes:** `llama.cpp` (MIT License) and, where optionally installed by the user via the **AI Engine** page or system PATH, `MLX LM` (MIT License) and `ONNX Runtime GenAI` (MIT License). These external runtimes are separate third-party software and are not bundled inside the NidusByte source code.
- **AI Model Weights:** Governed exclusively by each model's upstream publisher license on Hugging Face Hub or the original provider of a locally imported file.

---

## 2. Pre-Download License Verification & Local Acceptance Registry

Before NidusByte downloads a model from Hugging Face Hub:

1. **License Visibility:** NidusByte displays the model's detected license identifier, usage guidance, publisher, and direct link to the upstream model card / license page.
2. **Unspecified Licenses Blocked:** Models whose license is missing or `unknown` are blocked from license acceptance and download.
3. **Revision-Bound Acceptance:** When you explicitly accept a model's license, NidusByte records the acceptance locally on your device (`license_acceptances.json`) bound to:
   - `modelId` (Hugging Face repository ID)
   - `modelRevision` (exact commit SHA / revision)
   - `licenseType` and `licenseUrl`
   - `licenseHash` (SHA-256 digest of `modelId | modelRevision | licenseType | licenseUrl | licenseTextDigest`)
   - `acceptedAt` timestamp and `acceptanceTextVersion`
4. **Backend Enforcement:** The Rust backend verifies that a valid acceptance record exists for the exact `(modelId, modelRevision)` before starting a Hugging Face download. If a model's revision or license terms change, a fresh acceptance is required.
5. **Gated Models:** NidusByte never bypasses Hugging Face gated-repository protections. Access to gated models requires your own Hugging Face account authorization and personal access token.

---

## 3. Offline Model Export & Redistribution Policy

NidusByte's Offline Export feature packages an installed model into a SHA-256 verified directory bundle (`bundle-manifest.json` + model files) for offline transfer.

To prevent accidental violation of upstream model licenses, NidusByte enforces the following strict rules during offline export:

1. **Unspecified (`unknown`) Licenses:** Export is **blocked**.
2. **Restricted / Gated / ShareAlike / AUP Licenses** (including gated repositories, custom/other non-permissive licenses, non-commercial licenses such as `cc-by-nc*`, ShareAlike/copyleft licenses such as `cc-by-sa*`, RAIL / Acceptable Use Policy licenses such as `openrail` and `bigscience-bloom-rail-1.0`, and restricted family licenses such as Llama Community / Gemma / Qwen Research / DeepSeek restricted variants): Export is **blocked**.
3. **Unconditionally Redistributable Permissive Licenses** (such as `apache-2.0`, `mit`, `bsd-2-clause`, `bsd-3-clause`, `isc`, `cc0-1.0`, `unlicense`, `0bsd`, `zlib`, `bsl-1.0`, `cc-by-4.0`, `cc-by-3.0` when `gated == false`): Export is permitted and embeds the model's `licenseType`, `licenseUrl`, `licenseHash`, `licensePolicy`, a mandatory `redistributionNotice` inside `bundle-manifest.json`, and a `legal/` directory (`legal/MODEL_LICENSE.txt`, `legal/ATTRIBUTION.md`, plus any upstream `LICENSE*`/`NOTICE*`/`MODEL_CARD.md` files).

Even when an export is permitted, **you remain solely responsible** for complying with all upstream attribution, notice, and redistribution obligations when sharing model files outside your own devices.

---

## 4. Reporting License Metadata Issues

NidusByte relies on metadata published by model authors on Hugging Face Hub. If you encounter inaccurate license metadata for a model, please report it to the upstream model publisher on Hugging Face Hub. If you discover a bug in NidusByte's license enforcement logic, please open an issue at:
- https://github.com/berksemerci/nidusbyte/issues
