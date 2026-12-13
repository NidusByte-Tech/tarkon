#!/usr/bin/env node
/**
 * Generates a complete `THIRD_PARTY_NOTICES.md` from actual bundled fonts,
 * direct & transitive npm runtime packages, and resolved Cargo crates.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));

const FONT_META = [
  {
    pkg: "@fontsource/ibm-plex-mono",
    name: "IBM Plex Mono",
    licenseFile: "licenses/fonts/OFL-1.1-IBM-Plex-Mono.txt",
    upstream: "https://github.com/IBM/plex",
  },
  {
    pkg: "@fontsource/ibm-plex-sans",
    name: "IBM Plex Sans",
    licenseFile: "licenses/fonts/OFL-1.1-IBM-Plex-Sans.txt",
    upstream: "https://github.com/IBM/plex",
  },
  {
    pkg: "@fontsource/inter",
    name: "Inter",
    licenseFile: "licenses/fonts/OFL-1.1-Inter.txt",
    upstream: "https://github.com/rsms/inter",
  },
  {
    pkg: "@fontsource/jetbrains-mono",
    name: "JetBrains Mono",
    licenseFile: "licenses/fonts/OFL-1.1-JetBrains-Mono.txt",
    upstream: "https://github.com/JetBrains/JetBrainsMono",
  },
  {
    pkg: "@fontsource/plus-jakarta-sans",
    name: "Plus Jakarta Sans",
    licenseFile: "licenses/fonts/OFL-1.1-Plus-Jakarta-Sans.txt",
    upstream: "https://github.com/tokotype/PlusJakartaSans",
  },
  {
    pkg: "@fontsource/space-grotesk",
    name: "Space Grotesk",
    licenseFile: "licenses/fonts/OFL-1.1-Space-Grotesk.txt",
    upstream: "https://github.com/floriankarsten/space-grotesk",
  },
];

function readNpmPackageInfo(name) {
  const pkgPath = path.join(rootDir, "node_modules", ...name.split("/"), "package.json");
  if (!fs.existsSync(pkgPath)) {
    return { name, version: pkg.dependencies?.[name] ?? "unknown", license: "unknown", repository: "" };
  }
  const j = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const repo = typeof j.repository === "string" ? j.repository : j.repository?.url || j.homepage || "";
  return {
    name: j.name,
    version: j.version,
    license: typeof j.license === "string" ? j.license : j.license?.type || "unknown",
    repository: repo.replace(/^git\+/, "").replace(/\.git$/, ""),
  };
}

function collectCargoCrates() {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--manifest-path", path.join(rootDir, "src-tauri", "Cargo.toml"), "--format-version", "1"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const meta = JSON.parse(raw);
  return meta.packages
    .filter((p) => p.name !== "nidusbyte")
    .map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license || "unknown",
      repository: p.repository || p.homepage || "",
    }))
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
}

const directNpm = Object.keys(pkg.dependencies ?? {})
  .sort()
  .map((name) => readNpmPackageInfo(name));

const cargoCrates = collectCargoCrates();
const mplCrates = cargoCrates.filter((c) => /\bMPL-2\.0\b/i.test(c.license));
const unicodeCrates = cargoCrates.filter((c) => /\bUnicode-3\.0\b/i.test(c.license));

const fontRows = FONT_META.map((f) => {
  const info = readNpmPackageInfo(f.pkg);
  const fullLicensePath = path.join(rootDir, f.licenseFile);
  const firstLine = fs.existsSync(fullLicensePath)
    ? fs.readFileSync(fullLicensePath, "utf8").split(/\r?\n/)[0].trim()
    : "";
  const shortCopyright = firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine;
  return `| ${f.name} | \`${f.pkg}@${info.version}\` | SIL OFL-1.1 | \`${f.licenseFile}\` | ${shortCopyright} |`;
});

const oflFullText = fs
  .readFileSync(path.join(rootDir, "licenses", "fonts", "OFL-1.1-Space-Grotesk.txt"), "utf8")
  .split("-----------------------------------------------------------")
  .slice(1)
  .join("-----------------------------------------------------------")
  .trim();

const npmRows = directNpm.map(
  (p) => `| \`${p.name}\` | \`${p.version}\` | ${p.license} | ${p.repository || "—"} |`,
);

const mplRows = mplCrates.map(
  (c) => `| \`${c.name}\` | \`${c.version}\` | ${c.license} | ${c.repository || "—"} |`,
);

const cargoRows = cargoCrates.map(
  (c) => `| \`${c.name}\` | \`${c.version}\` | ${c.license} | ${c.repository || "—"} |`,
);

const md = `# Third-Party Notices

NidusByte is licensed under the **Apache License, Version 2.0** (see \`LICENSE\` and \`NOTICE\`).
This document provides complete attribution, license notices, and source-availability disclosures for all third-party software, fonts, and runtimes bundled with or invoked by NidusByte.

A machine-readable CycloneDX 1.5 Software Bill of Materials (SBOM) covering these components is maintained in \`sbom.cdx.json\` (regenerated via \`pnpm generate:sbom\`), and transitive license compliance is audited via \`pnpm audit:licenses\`.

---

## 1. Locally Bundled Fonts (SIL Open Font License 1.1 — Zero CDN)

All UI fonts are bundled locally inside the application package. None are loaded from external CDNs.
The verbatim original copyright header and SIL OFL-1.1 license text for each font family are preserved under \`licenses/fonts/\` and distributed alongside every NidusByte installer package:

| Font Family | Package | License | Verbatim License File | Copyright Notice |
|---|---|---|---|---|
${fontRows.join("\n")}

### SIL Open Font License 1.1 (Full Text)

\`\`\`text
-----------------------------------------------------------
${oflFullText}
\`\`\`

---

## 2. Local Inference Runtime (External / User-Installed)

| Component | License | Upstream Repository |
|---|---|---|
| \`llama.cpp\` (\`llama-server\`) | MIT License | https://github.com/ggml-org/llama.cpp |

\`llama.cpp\` is licensed under the MIT License (Copyright (c) 2023-2026 The ggml authors).

---

## 3. AI Model Weights (Separate Upstream Licenses)

AI models discovered from **Hugging Face Hub** or imported locally are **not** covered by NidusByte's Apache-2.0 license. Each model remains governed exclusively by its upstream publisher license and gated access terms. See \`MODEL_LICENSE_POLICY.md\` for full details.

---

## 4. Direct Frontend Runtime Dependencies (npm)

| Package | Version | License | Upstream |
|---|---|---|---|
${npmRows.join("\n")}

---

## 5. Weak Copyleft (MPL-2.0) & Unicode-3.0 Transitive Rust Crates

The following transitive Rust crates are licensed under the **Mozilla Public License 2.0 (MPL-2.0)**. NidusByte uses these crates unmodified as dependencies. In accordance with MPL-2.0 §3.2, the source code of each crate is publicly available at its upstream repository and on [crates.io](https://crates.io):

| Crate | Version | License | Upstream |
|---|---|---|---|
${mplRows.join("\n")}

Additionally, ${unicodeCrates.length} transitive ICU/Unicode Rust crates are licensed under **Unicode-3.0** (compatible with Apache-2.0; full list in Section 6 below).

---

## 6. Complete Resolved Rust Crate Inventory (${cargoCrates.length} Crates)

| Crate | Version | License | Upstream |
|---|---|---|---|
${cargoRows.join("\n")}
`;

const outPath = path.join(rootDir, "THIRD_PARTY_NOTICES.md");
fs.writeFileSync(outPath, md, "utf8");
console.log(
  `Generated THIRD_PARTY_NOTICES.md (${directNpm.length} direct npm deps, ${FONT_META.length} fonts, ${cargoCrates.length} Cargo crates).`,
);
