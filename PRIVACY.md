# Tarkon (by NidusByte) Privacy Policy (Local-First & Zero Telemetry)

**Last updated:** 2026-12-19  
**Data Controller / Maintainer:** Berk Semerci & NidusByte Contributors  
**Repository:** https://github.com/NidusByte-Tech/tarkon

Tarkon (by NidusByte) is designed from the ground up with **Privacy by Design** and **Zero Telemetry**. The project does not operate user accounts, analytics servers, crash-collection endpoints, or cloud inference backends.

---

## 1. Data We Do NOT Collect

Tarkon **never** collects, transmits, sells, or shares:

- Prompts, chat transcripts, system instructions, or model outputs
- Hardware profiles (CPU, GPU, RAM, VRAM, disk capacity, or OS details)
- Usage analytics, telemetry events, or crash dumps
- Installed model lists or local file paths
- Hugging Face access tokens or local API keys
- Remote font requests or third-party tracking scripts (all UI fonts are bundled locally)

---

## 2. Data Stored Locally on Your Device

All application state remains strictly on your local machine inside your OS user data directory:

- **Application settings & preferences** (language, theme, offline mode, model storage directory, resource limits)
- **Downloaded or imported AI model files**, integrity manifests, and **local download history** (`download_history.json`)
- **Local chat sessions, assistants, and benchmark metrics**
- **Local model license acceptance records** (`license_acceptances.json`)
- **Optional Hugging Face access token**, stored exclusively in your operating system's native credential store (Windows Credential Manager, macOS Keychain, or Linux Secret Service) — never in plain-text logs, frontend state, or offline model exports

You have full control over this local data and can delete it at any time from within the application or by removing the local application data folder.

---

## 3. Optional Network Activity (User-Controlled)

Network access in Tarkon is strictly **opt-in and user-triggered**:

- **Offline Mode:** When Offline Mode is enabled, Tarkon blocks all application-initiated outbound network requests. Local models continue to run completely offline.
- **Online Mode:** Outbound HTTPS requests occur **only** when you explicitly trigger actions such as:
  - Searching or viewing models on **Hugging Face Hub** (`huggingface.co`), governed by [Hugging Face's Privacy Policy](https://huggingface.co/privacy)
  - Downloading model weights from Hugging Face Hub (and its CDN redirect hosts)
  - Downloading the official `llama.cpp` runtime release or checking for application updates on **GitHub** (`github.com`), governed by [GitHub's Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)

Hardware specifications are **never** sent to Hugging Face or any external server; hardware compatibility scoring runs 100% locally on your device.

---

## 4. Local API & Optional LAN Web Studio

- The local inference server (`llama-server`) and Local API bind strictly to `127.0.0.1` (loopback) by default and are never exposed to the public internet.
- If you explicitly enable the optional PIN-protected LAN Web Studio (from the dedicated **LAN Web** page), traffic stays within your local network under your direct control.

---

## 5. KVKK (Turkey) & GDPR Alignment

Because Tarkon operates as a strictly local desktop application without a central backend or telemetry pipeline, **Berk Semerci & NidusByte Contributors do not collect, receive, or process personal data of end users** within the meaning of Law No. 6698 on the Protection of Personal Data (KVKK) or the EU General Data Protection Regulation (GDPR).

If you interact with third-party services through Tarkon (such as Hugging Face Hub or GitHub), those services act as independent data controllers under their respective privacy policies.

---

## 6. Contact

For privacy questions or compliance inquiries, please open an issue at:
- https://github.com/NidusByte-Tech/tarkon/issues
