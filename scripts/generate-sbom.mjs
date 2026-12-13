#!/usr/bin/env node
/**
 * Generates a lightweight CycloneDX 1.5 JSON SBOM (`sbom.cdx.json`)
 * from `package.json` and `src-tauri/Cargo.lock` with zero external tooling.
 */

import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, "package.json"), "utf8"),
);
const cargoLock = fs.readFileSync(
  path.join(rootDir, "src-tauri", "Cargo.lock"),
  "utf8",
);

const components = [];

// 1. Direct npm dependencies from package.json
for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
  components.push({
    type: "library",
    name,
    version: String(version),
    purl: `pkg:npm/${encodeURIComponent(name)}@${encodeURIComponent(String(version).replace(/^[^0-9]*/, ""))}`,
    scope: "required",
  });
}

// 2. Resolved Rust crates from src-tauri/Cargo.lock
const crateBlocks = cargoLock.split("[[package]]").slice(1);
for (const block of crateBlocks) {
  const nameMatch = block.match(/^name\s*=\s*"([^"]+)"/m);
  const versionMatch = block.match(/^version\s*=\s*"([^"]+)"/m);
  if (!nameMatch || !versionMatch) continue;
  const name = nameMatch[1];
  const version = versionMatch[1];
  if (name === "nidusbyte") continue;

  components.push({
    type: "library",
    name,
    version,
    purl: `pkg:cargo/${encodeURIComponent(name)}@${encodeURIComponent(version)}`,
    scope: "required",
  });
}

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: "application",
      name: pkg.name,
      version: pkg.version,
      licenses: [{ license: { id: "Apache-2.0" } }],
    },
  },
  components,
};

const outPath = path.join(rootDir, "sbom.cdx.json");
fs.writeFileSync(outPath, `${JSON.stringify(sbom, null, 2)}\n`, "utf8");
console.log(
  `Generated ${path.relative(rootDir, outPath)} with ${components.length} components.`,
);
