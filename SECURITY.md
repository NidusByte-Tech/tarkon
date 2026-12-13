# Security Policy

## Supported Versions

Security fixes are provided for the latest release on the `main` branch.

| Version | Supported |
|---|---|
| `1.0.x` (latest) | Yes |
| `< 1.0.0` | No — please upgrade to the latest release |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, please report them privately using **GitHub Security Advisories**:

1. Go to https://github.com/berksemerci/nidusbyte/security/advisories/new
2. Provide:
   - A clear description of the vulnerability and affected component (e.g., IPC command, download verification, offline bundle import, credential handling, local API, or LAN Web Studio).
   - Step-by-step reproduction instructions or a minimal proof of concept.
   - Affected OS, architecture, and NidusByte version.
   - Potential impact and any suggested remediation.

### Response Expectations

- **Initial acknowledgment:** Within 72 hours.
- **Triage & severity assessment:** Within 7 days.
- **Coordinated disclosure:** We will work with you to validate, patch, and publish a coordinated advisory once a fix is released.

---

## Security Architecture

For details on NidusByte's threat model, CSP boundaries, OS keychain storage, path-traversal guards, SHA-256 verification, and loopback isolation, see [`docs/security.md`](docs/security.md).
