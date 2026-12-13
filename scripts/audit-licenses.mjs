#!/usr/bin/env node
/**
 * Audits all direct and transitive npm and Cargo dependencies for license compliance,
 * and verifies that every bundled `@fontsource/*` font has its verbatim OFL-1.1 license
 * file under `licenses/fonts/`.
 *
 * Exits with code 1 if any disallowed copyleft/unknown license or missing font license is found.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");

/** Approved single SPDX license identifiers for NidusByte (Apache-2.0) distribution. */
const APPROVED_LICENSES = new Set([
  "0BSD",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC-BY-4.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "MPL-2.0",
  "OFL-1.1",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/**
 * Evaluates an SPDX-like license expression supporting OR / AND / `/` separators.
 * An `OR` (or `/`) expression is compliant if ANY branch is compliant.
 * An `AND` expression is compliant if ALL branches are compliant.
 */
function isLicenseCompliant(expr) {
  if (!expr || typeof expr !== "string") return false;
  const trimmed = expr.trim();
  if (!trimmed) return false;
  if (APPROVED_LICENSES.has(trimmed)) return true;

  // Handle top-level AND first if no parentheses, or strip outer parens
  const clean = trimmed.replace(/^\((.+)\)$/, "$1").trim();

  // Split by AND outside parentheses
  const andParts = splitTopLevel(clean, /\s+AND\s+/i);
  if (andParts.length > 1) {
    return andParts.every((part) => isLicenseCompliant(part));
  }

  // Split by OR or `/` outside parentheses
  const orParts = splitTopLevel(clean, /\s+OR\s+|\s*\/\s*/i);
  if (orParts.length > 1) {
    return orParts.some((part) => isLicenseCompliant(part));
  }

  return APPROVED_LICENSES.has(clean);
}

function splitTopLevel(str, regex) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "(") depth++;
    else if (str[i] === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const rest = str.slice(i);
      const match = rest.match(new RegExp(`^(?:${regex.source})`, regex.flags));
      if (match) {
        parts.push(str.slice(start, i).trim());
        i += match[0].length - 1;
        start = i + 1;
      }
    }
  }
  parts.push(str.slice(start).trim());
  return parts.filter(Boolean);
}

function scanNpmPackages(nodeModulesDir) {
  const packages = new Map();
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.name === ".pnpm" && entry.isDirectory()) {
        for (const pdir of fs.readdirSync(full)) {
          walk(path.join(full, pdir, "node_modules"));
        }
        continue;
      }
      if (entry.name.startsWith("@") && entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.isDirectory()) {
        const pkgJsonPath = path.join(full, "package.json");
        if (fs.existsSync(pkgJsonPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
            if (!parsed.name || !parsed.version) continue;
            const key = `${parsed.name}@${parsed.version}`;
            if (!packages.has(key)) {
              const license =
                typeof parsed.license === "string"
                  ? parsed.license
                  : parsed.license?.type || "MISSING";
              packages.set(key, {
                name: parsed.name,
                version: parsed.version,
                license,
                repository:
                  typeof parsed.repository === "string"
                    ? parsed.repository
                    : parsed.repository?.url || "",
              });
            }
          } catch {
            // Skip unreadable package.json
          }
        }
      }
    }
  }
  walk(nodeModulesDir);
  return [...packages.values()].sort((a, b) =>
    `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`),
  );
}

function scanCargoPackages() {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--manifest-path", path.join(rootDir, "src-tauri", "Cargo.toml"), "--format-version", "1"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const meta = JSON.parse(raw);
  return meta.packages
    .filter((pkg) => pkg.name !== "nidusbyte")
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license || (pkg.license_file ? `FILE:${pkg.license_file}` : "MISSING"),
      repository: pkg.repository || pkg.homepage || "",
    }))
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`));
}

function verifyBundledFontLicenses() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const fontDeps = Object.keys(pkg.dependencies ?? {}).filter((d) =>
    d.startsWith("@fontsource/"),
  );
  const fontsDir = path.join(rootDir, "licenses", "fonts");
  const existing = fs.existsSync(fontsDir) ? fs.readdirSync(fontsDir) : [];
  const missing = [];

  for (const dep of fontDeps) {
    const slug = dep.replace("@fontsource/", "").toLowerCase();
    const matched = existing.find((f) =>
      f.toLowerCase().includes(slug),
    );
    if (!matched) {
      missing.push(dep);
    } else {
      const content = fs.readFileSync(path.join(fontsDir, matched), "utf8");
      if (!content.includes("SIL OPEN FONT LICENSE Version 1.1")) {
        missing.push(`${dep} (missing full SIL OFL-1.1 text in ${matched})`);
      }
    }
  }
  return { fontDeps, missing };
}

const npmPackages = scanNpmPackages(path.join(rootDir, "node_modules"));
const cargoPackages = scanCargoPackages();
const { fontDeps, missing: missingFontLicenses } = verifyBundledFontLicenses();

const npmViolations = npmPackages.filter((p) => !isLicenseCompliant(p.license));
const cargoViolations = cargoPackages.filter((p) => !isLicenseCompliant(p.license));

const summary = {
  npmTotal: npmPackages.length,
  cargoTotal: cargoPackages.length,
  bundledFonts: fontDeps.length,
  npmViolations: npmViolations.length,
  cargoViolations: cargoViolations.length,
  missingFontLicenses: missingFontLicenses.length,
};

console.log("NidusByte Transitive License Audit Summary:");
console.log(JSON.stringify(summary, null, 2));

if (npmViolations.length > 0) {
  console.error("\nDisallowed/unknown npm licenses:");
  for (const v of npmViolations) {
    console.error(`  - ${v.name}@${v.version}: ${v.license}`);
  }
}
if (cargoViolations.length > 0) {
  console.error("\nDisallowed/unknown Cargo crate licenses:");
  for (const v of cargoViolations) {
    console.error(`  - ${v.name}@${v.version}: ${v.license}`);
  }
}
if (missingFontLicenses.length > 0) {
  console.error("\nMissing bundled font OFL-1.1 license files:");
  for (const m of missingFontLicenses) {
    console.error(`  - ${m}`);
  }
}

if (
  npmViolations.length > 0 ||
  cargoViolations.length > 0 ||
  missingFontLicenses.length > 0
) {
  process.exit(1);
}

console.log("\nAll direct and transitive dependencies and bundled font licenses passed compliance audit.");
