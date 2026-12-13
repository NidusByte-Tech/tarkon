#!/usr/bin/env node
/**
 * Verifies every `SHA256SUMS-*.txt` file in a release directory against the actual
 * artifact files on disk, and confirms required legal & SBOM files are present.
 *
 * Usage: node scripts/verify-release-checksums.mjs <release-dir> [--require-legal]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dirArg = args.find((a) => !a.startsWith("--"));
const requireLegal = args.includes("--require-legal");

if (!dirArg) {
  console.error("Usage: node scripts/verify-release-checksums.mjs <release-dir> [--require-legal]");
  process.exit(1);
}

const releaseDir = path.resolve(dirArg);
if (!fs.existsSync(releaseDir)) {
  console.error(`Release directory does not exist: ${releaseDir}`);
  process.exit(1);
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

const entries = fs.readdirSync(releaseDir);
const checksumFiles = entries.filter((f) => /^SHA256SUMS.*\.txt$/i.test(f));

if (checksumFiles.length === 0) {
  console.error(`No SHA256SUMS*.txt files found in ${releaseDir}`);
  process.exit(1);
}

let verifiedCount = 0;
let failures = 0;

for (const sumFile of checksumFiles) {
  const raw = fs.readFileSync(path.join(releaseDir, sumFile), "utf8");
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) {
      console.error(`Malformed checksum line in ${sumFile}: ${line}`);
      failures++;
      continue;
    }
    const [, expectedHash, fileName] = match;
    const targetPath = path.join(releaseDir, fileName.trim());
    if (!fs.existsSync(targetPath)) {
      console.error(`Missing artifact referenced in ${sumFile}: ${fileName}`);
      failures++;
      continue;
    }
    const actualHash = sha256File(targetPath);
    if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
      console.error(`SHA-256 mismatch for ${fileName}: expected ${expectedHash}, got ${actualHash}`);
      failures++;
    } else {
      verifiedCount++;
    }
  }
}

if (requireLegal) {
  const required = [
    "sbom.cdx.json",
    "LICENSE",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    "MODEL_LICENSE_POLICY.md",
    "PRIVACY.md",
    "DISCLAIMER.md",
    "TRADEMARKS.md",
  ];
  for (const file of required) {
    if (!fs.existsSync(path.join(releaseDir, file))) {
      console.error(`Missing required legal/SBOM release artifact: ${file}`);
      failures++;
    }
  }
}

if (failures > 0) {
  console.error(`Release verification failed with ${failures} error(s).`);
  process.exit(1);
}

console.log(`Verified ${verifiedCount} artifact checksum(s) across ${checksumFiles.length} checksum file(s).`);
