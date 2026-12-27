#!/usr/bin/env node
/**
 * Packs the server build of `tarkon-cli` (no desktop, static) with legal files that describe
 * exactly this program. The files in the root of the repository describe the desktop application.
 *
 *   bin/tarkon-cli
 *   legal/LICENSE  legal/NOTICES  legal/sbom.cdx.json  legal/RUST_STANDARD_LIBRARY.html
 *
 * Usage: node scripts/package-server.mjs --binary <file> --musl-copyright <file> --out <new folder>
 * `scripts/build-server.sh` does the whole build.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const TARGET = "x86_64-unknown-linux-musl";
const LEGAL_FILE = /^(LICEN[CS]E|COPYING|COPYRIGHT|NOTICE|UNLICENSE)([.\-_].*)?$/i;

const { values: args } = parseArgs({
  options: {
    binary: { type: "string" },
    "musl-copyright": { type: "string" },
    out: { type: "string" },
  },
});
for (const name of ["binary", "musl-copyright", "out"]) {
  if (!args[name]) throw new Error(`--${name} is required.`);
}

const rootDir = path.resolve(import.meta.dirname, "..");
const run = (program, list) =>
  execFileSync(program, list, { cwd: rootDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8").trim();

/** Everything linked into the program: normal dependencies for this target and these features. */
function linkedCrates() {
  const meta = JSON.parse(
    run("cargo", [
      "metadata",
      "--locked",
      "--manifest-path",
      path.join("src-tauri", "Cargo.toml"),
      "--format-version",
      "1",
      "--no-default-features",
      "--filter-platform",
      TARGET,
    ]),
  );
  const packages = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const root = meta.resolve.root;
  const seen = new Set();
  const queue = [root];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((kind) => kind.kind === null)) queue.push(dep.pkg);
    }
  }
  seen.delete(root);
  const crates = [...seen]
    .map((id) => packages.get(id))
    .sort((a, b) => (`${a.name}@${a.version}` < `${b.name}@${b.version}` ? -1 : 1));
  return { version: packages.get(root).version, crates };
}

function legalTexts(crate) {
  const dir = path.dirname(crate.manifest_path);
  const texts = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LEGAL_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => `[${name}]\n${read(dir, name)}`);
  if (!crate.license || texts.length === 0) {
    throw new Error(`${crate.name} ${crate.version} has no licence name or no licence text.`);
  }
  return texts;
}

const { version, crates } = linkedCrates();
const rustVersion = run("rustc", ["-vV"]).match(/^release: (.+)$/m)[1];
const rustLegal = path.join(run("rustc", ["--print", "sysroot"]), "share", "doc", "rust");
const muslCopyright = read(args["musl-copyright"]);
if (!/musl/i.test(muslCopyright)) throw new Error("--musl-copyright is not musl's copyright file.");
// The time of the commit, so that packing the same commit again gives the same files.
const timestamp = new Date(Number(run("git", ["log", "-1", "--format=%ct"])) * 1000).toISOString();

const line = "-".repeat(72);
const cratesIo = (crate) => `https://crates.io/crates/${crate.name}/${crate.version}`;
const notices = [
  read(rootDir, "NOTICE"),
  `${line}
The section above about third-party components, and the files it names, describe the desktop
application. For this program, only the rest of this file applies.

This file belongs to the server build of tarkon-cli ${version} (${TARGET}).
It lists everything that is linked into the program: ${crates.length} Rust crates, the Rust standard library
and the musl C library. llama-server is not part of it.

Source code of every crate, including those under MPL-2.0, is at the address next to its name.`,
  crates.map((c) => `${c.name} ${c.version} | ${c.license} | ${cratesIo(c)}`).join("\n"),
  `${line}\nRust standard library ${rustVersion} | MIT OR Apache-2.0 | https://github.com/rust-lang/rust
Its notices, and those of the crates inside it, are in RUST_STANDARD_LIBRARY.html.`,
  `${line}\nmusl C library | MIT | https://musl.libc.org\n${line}\n${muslCopyright}`,
  ...crates.map(
    (c) => `${line}\n${c.name} ${c.version} | ${c.license}\n${line}\n${legalTexts(c).join("\n\n")}`,
  ),
];

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    timestamp,
    component: {
      type: "application",
      name: "tarkon-cli",
      version,
      description: `Server build for ${TARGET}`,
      licenses: [{ license: { id: "Apache-2.0" } }],
    },
  },
  components: [
    ...crates.map((c) => ({
      type: "library",
      name: c.name,
      version: c.version,
      purl: `pkg:cargo/${c.name}@${encodeURIComponent(c.version)}`,
      scope: "required",
      // Older crates write "MIT/Apache-2.0", which is not valid SPDX.
      licenses: [{ expression: c.license.replace(/\s*\/\s*/g, " OR ") }],
    })),
    {
      type: "library",
      name: "rust-std",
      version: rustVersion,
      scope: "required",
      licenses: [{ expression: "MIT OR Apache-2.0" }],
    },
    {
      type: "library",
      name: "musl",
      description: `As supplied with Rust ${rustVersion}`,
      scope: "required",
      licenses: [{ expression: "MIT" }],
    },
  ],
};

const out = path.resolve(args.out);
fs.mkdirSync(out); // Fails if it exists, so nothing old is packed.
fs.mkdirSync(path.join(out, "bin"));
fs.mkdirSync(path.join(out, "legal"));
fs.copyFileSync(args.binary, path.join(out, "bin", "tarkon-cli"));
fs.copyFileSync(path.join(rootDir, "LICENSE"), path.join(out, "legal", "LICENSE"));
fs.copyFileSync(
  path.join(rustLegal, "COPYRIGHT-library.html"),
  path.join(out, "legal", "RUST_STANDARD_LIBRARY.html"),
);
fs.writeFileSync(path.join(out, "legal", "NOTICES"), `${notices.join("\n\n")}\n`);
fs.writeFileSync(path.join(out, "legal", "sbom.cdx.json"), `${JSON.stringify(sbom, null, 2)}\n`);
console.log(`Packed tarkon-cli ${version} with ${crates.length} crates in ${out}`);
