#!/usr/bin/env node
/**
 * Generates a CycloneDX 1.5 JSON SBOM (`sbom.cdx.json`) with SPDX license metadata
 * from `package.json`, resolved `node_modules`, and `cargo metadata`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, "package.json"), "utf8"),
);

const components = [];

// 1. Resolved direct npm runtime dependencies from package.json + node_modules
for (const [name, versionRange] of Object.entries(pkg.dependencies ?? {})) {
  const pkgJsonPath = path.join(rootDir, "node_modules", ...name.split("/"), "package.json");
  let resolvedVersion = String(versionRange).replace(/^[^0-9]*/, "");
  let licenseExpr = undefined;

  if (fs.existsSync(pkgJsonPath)) {
    try {
      const depPkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
      if (depPkg.version) resolvedVersion = String(depPkg.version);
      if (typeof depPkg.license === "string" && depPkg.license.trim()) {
        licenseExpr = depPkg.license.trim();
      } else if (depPkg.license?.type) {
        licenseExpr = String(depPkg.license.type).trim();
      }
    } catch {
      // Fall back to package.json range
    }
  }

  const component = {
    type: "library",
    name,
    version: resolvedVersion,
    purl: `pkg:npm/${encodeURIComponent(name)}@${encodeURIComponent(resolvedVersion)}`,
    scope: "required",
  };
  if (licenseExpr) {
    component.licenses = [{ expression: licenseExpr }];
  }
  components.push(component);
}

// 2. Resolved Rust crates (direct + transitive) via cargo metadata (falls back to Cargo.lock)
let cargoAdded = false;
try {
  const rawMeta = execFileSync(
    "cargo",
    [
      "metadata",
      "--manifest-path",
      path.join(rootDir, "src-tauri", "Cargo.toml"),
      "--format-version",
      "1",
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const meta = JSON.parse(rawMeta);
  const crates = meta.packages
    .filter((p) => p.name !== "nidusbyte")
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));

  for (const crate of crates) {
    const component = {
      type: "library",
      name: crate.name,
      version: crate.version,
      purl: `pkg:cargo/${encodeURIComponent(crate.name)}@${encodeURIComponent(crate.version)}`,
      scope: "required",
    };
    if (crate.license && String(crate.license).trim()) {
      component.licenses = [{ expression: String(crate.license).trim() }];
    }
    components.push(component);
  }
  cargoAdded = true;
} catch {
  // Fallback when cargo is unavailable in a frontend-only environment
}

if (!cargoAdded) {
  const cargoLock = fs.readFileSync(
    path.join(rootDir, "src-tauri", "Cargo.lock"),
    "utf8",
  );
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
