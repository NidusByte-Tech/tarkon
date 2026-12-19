#!/usr/bin/env node
/**
 * Generates:
 *  1. `THIRD_PARTY_NOTICES.md` (complete inventory + version-pinned MPL-2.0 source links + OFL-1.1 text)
 *  2. `licenses/npm/NPM_THIRD_PARTY_LICENSES.txt` (verbatim LICENSE/COPYRIGHT/NOTICE texts for bundled npm runtime deps)
 *  3. `licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt` (verbatim LICENSE/COPYRIGHT/NOTICE texts for all resolved Cargo crates)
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

const LICENSE_FILE_REGEX = /^(LICENSE|LICENCE|COPYING|COPYRIGHT|NOTICE)(\.[A-Za-z0-9_-]+)?$/i;

function readVerbatimLegalFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    if (LICENSE_FILE_REGEX.test(ent.name)) {
      try {
        const text = fs.readFileSync(path.join(dir, ent.name), "utf8").trim();
        if (text) {
          results.push({ filename: ent.name, text });
        }
      } catch {
        // Ignore unreadable file
      }
    }
  }
  return results.sort((a, b) => a.filename.localeCompare(b.filename));
}

function readNpmPackageInfo(name) {
  const pkgDir = path.join(rootDir, "node_modules", ...name.split("/"));
  const pkgPath = path.join(pkgDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return { name, version: pkg.dependencies?.[name] ?? "unknown", license: "unknown", repository: "", dir: "" };
  }
  const realDir = fs.realpathSync(pkgDir);
  const j = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const repo = typeof j.repository === "string" ? j.repository : j.repository?.url || j.homepage || "";
  return {
    name: j.name,
    version: j.version,
    license: typeof j.license === "string" ? j.license : j.license?.type || "unknown",
    repository: repo.replace(/^git\+/, "").replace(/\.git$/, ""),
    dir: realDir,
  };
}

function collectRuntimeNpmTree() {
  const visited = new Map();
  const queue = Object.keys(pkg.dependencies ?? {});
  while (queue.length > 0) {
    const depName = queue.shift();
    if (!depName || visited.has(depName)) continue;
    const info = readNpmPackageInfo(depName);
    visited.set(depName, info);
    if (info.dir) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(info.dir, "package.json"), "utf8"));
        for (const sub of Object.keys(j.dependencies ?? {})) {
          if (!visited.has(sub)) queue.push(sub);
        }
      } catch {
        // Ignore
      }
    }
  }
  return [...visited.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function collectCargoCrates() {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--manifest-path", path.join(rootDir, "src-tauri", "Cargo.toml"), "--format-version", "1"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const meta = JSON.parse(raw);
  return meta.packages
    .filter((p) => p.name !== "tarkon")
    .map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license || "unknown",
      repository: p.repository || p.homepage || "",
      dir: p.manifest_path ? path.dirname(p.manifest_path) : "",
    }))
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
}

const directNpm = Object.keys(pkg.dependencies ?? {})
  .sort()
  .map((name) => readNpmPackageInfo(name));
const runtimeNpm = collectRuntimeNpmTree();
const cargoCrates = collectCargoCrates();

// 1. Write verbatim npm runtime license bundle
const npmLicenseChunks = [
  "Tarkon (by NidusByte) — Verbatim Third-Party Frontend Runtime Licenses (npm)\n" +
    "=================================================================\n",
];
let npmTextCount = 0;
for (const p of runtimeNpm) {
  const files = readVerbatimLegalFiles(p.dir);
  npmLicenseChunks.push(
    `\n-----------------------------------------------------------------\n` +
      `Package: ${p.name}@${p.version}\n` +
      `License: ${p.license}\n` +
      `Source:  ${p.repository || "https://www.npmjs.com/package/" + p.name}\n` +
      `-----------------------------------------------------------------\n`,
  );
  if (files.length > 0) {
    npmTextCount++;
    for (const f of files) {
      npmLicenseChunks.push(`[${f.filename}]\n${f.text}\n`);
    }
  } else {
    npmLicenseChunks.push(`(No standalone LICENSE file included in package; declared SPDX: ${p.license})\n`);
  }
}
fs.mkdirSync(path.join(rootDir, "licenses", "npm"), { recursive: true });
fs.writeFileSync(
  path.join(rootDir, "licenses", "npm", "NPM_THIRD_PARTY_LICENSES.txt"),
  npmLicenseChunks.join("\n"),
  "utf8",
);

// 2. Write verbatim Cargo crate license bundle
const cargoLicenseChunks = [
  "Tarkon (by NidusByte) — Verbatim Third-Party Rust Crate Licenses (Cargo)\n" +
    "============================================================\n",
];
let cargoTextCount = 0;
for (const c of cargoCrates) {
  const files = readVerbatimLegalFiles(c.dir);
  cargoLicenseChunks.push(
    `\n------------------------------------------------------------\n` +
      `Crate:   ${c.name}@${c.version}\n` +
      `License: ${c.license}\n` +
      `Crates:  https://crates.io/crates/${c.name}/${c.version}\n` +
      `Source:  ${c.repository || "https://crates.io/crates/" + c.name + "/" + c.version}\n` +
      `------------------------------------------------------------\n`,
  );
  if (files.length > 0) {
    cargoTextCount++;
    for (const f of files) {
      cargoLicenseChunks.push(`[${f.filename}]\n${f.text}\n`);
    }
  } else {
    cargoLicenseChunks.push(`(No standalone LICENSE file in crate tarball; declared SPDX: ${c.license})\n`);
  }
}
fs.mkdirSync(path.join(rootDir, "licenses", "cargo"), { recursive: true });
fs.writeFileSync(
  path.join(rootDir, "licenses", "cargo", "CARGO_THIRD_PARTY_LICENSES.txt"),
  cargoLicenseChunks.join("\n"),
  "utf8",
);

// 3. Write THIRD_PARTY_NOTICES.md with version-specific MPL-2.0 source links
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
  (c) =>
    `| \`${c.name}\` | \`${c.version}\` | ${c.license} | https://crates.io/crates/${c.name}/${c.version} | ${c.repository || "—"} |`,
);

const cargoRows = cargoCrates.map(
  (c) =>
    `| \`${c.name}\` | \`${c.version}\` | ${c.license} | https://crates.io/crates/${c.name}/${c.version} |`,
);

const md = `# Third-Party Notices

Tarkon (by NidusByte) is licensed under the **Apache License, Version 2.0** (see \`LICENSE\` and \`NOTICE\`).
This document provides attribution, license notices, and version-pinned source-availability disclosures for all third-party software, fonts, and runtimes bundled with or invoked by Tarkon.

Verbatim copyright headers and full upstream \`LICENSE\` / \`NOTICE\` texts for all distributed components are preserved in:

- **Bundled Fonts:** \`licenses/fonts/OFL-1.1-*.txt\`
- **Frontend Runtime Dependencies (npm):** \`licenses/npm/NPM_THIRD_PARTY_LICENSES.txt\` (${runtimeNpm.length} packages, ${npmTextCount} with verbatim license texts)
- **Rust Crates (Cargo):** \`licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt\` (${cargoCrates.length} crates, ${cargoTextCount} with verbatim license texts)
- **CycloneDX 1.5 SBOM:** \`sbom.cdx.json\` (regenerated via \`pnpm generate:sbom\`; audited via \`pnpm audit:licenses\`)

---

## 1. Locally Bundled Fonts (SIL Open Font License 1.1 — Zero CDN)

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

AI models discovered from **Hugging Face Hub** or imported locally are **not** covered by Tarkon's Apache-2.0 license. Each model remains governed exclusively by its upstream publisher license and gated access terms. See \`MODEL_LICENSE_POLICY.md\` for full details.

---

## 4. Direct Frontend Runtime Dependencies (npm)

Full verbatim license texts for all direct and transitive frontend runtime dependencies are bundled in \`licenses/npm/NPM_THIRD_PARTY_LICENSES.txt\`.

| Package | Version | License | Upstream |
|---|---|---|---|
${npmRows.join("\n")}

---

## 5. Weak Copyleft (MPL-2.0) & Unicode-3.0 Transitive Rust Crates

The following transitive Rust crates are licensed under the **Mozilla Public License 2.0 (MPL-2.0)**. Tarkon uses these crates unmodified as dependencies. In accordance with MPL-2.0 §3.2, the exact version-pinned source code of each crate is publicly available at the links below:

| Crate | Version | License | Version-Pinned Source (crates.io) | Upstream Repository |
|---|---|---|---|---|
${mplRows.join("\n")}

Additionally, ${unicodeCrates.length} transitive ICU/Unicode Rust crates are licensed under **Unicode-3.0** (compatible with Apache-2.0; full list in Section 6 below).

---

## 6. Complete Resolved Rust Crate Inventory (${cargoCrates.length} Crates)

Full verbatim \`LICENSE\` / \`NOTICE\` texts for these crates are bundled in \`licenses/cargo/CARGO_THIRD_PARTY_LICENSES.txt\`.

| Crate | Version | License | Version-Pinned Source |
|---|---|---|---|
${cargoRows.join("\n")}
`;

fs.writeFileSync(path.join(rootDir, "THIRD_PARTY_NOTICES.md"), md, "utf8");
console.log(
  `Generated THIRD_PARTY_NOTICES.md + verbatim bundles (npm: ${runtimeNpm.length} pkgs / ${npmTextCount} texts; cargo: ${cargoCrates.length} crates / ${cargoTextCount} texts).`,
);
