#!/usr/bin/env node
/**
 * Checks that the TypeScript IPC layer (`src/lib/ipc/`) and the Rust command layer
 * (`src-tauri/src/`) still describe the same contract. Static text analysis only: it builds
 * nothing and needs no dependencies.
 *
 * Verified:
 *   1. Every `#[tauri::command]` is registered in `generate_handler!`, and vice versa.
 *   2. Every command the UI invokes exists, and every registered command is invoked.
 *   3. Argument names passed by the UI match the Rust parameters (camelCase <-> snake_case),
 *      and no required Rust parameter is left out.
 *   4. `ErrorCode` has the same members on both sides.
 *   5. Structs/interfaces that share a name have the same field names.
 *   6. Every event the backend emits is listened to by the UI (or listed in
 *      `UNUSED_EVENTS` with a reason), and every event the UI listens to is emitted.
 *
 * Not verified: field and argument *types*, and types whose names differ between the two sides.
 *
 * Usage: node scripts/check-ipc-contract.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUST_SRC = path.join(root, "src-tauri", "src");
const TS_SRC = path.join(root, "src");
const TS_TYPES = path.join(TS_SRC, "lib", "ipc", "types.ts");

/** Rust parameter types injected by Tauri rather than sent by the UI. */
const INJECTED_PARAM = /\b(State|AppHandle|Window|WebviewWindow|Webview)\b/;

/** Backend events the UI deliberately does not listen to. */
const UNUSED_EVENTS = new Map([
  ["download:state", "same payload as download:progress, which the UI uses"],
  ["hardware:updated", "the UI uses the snapshot returned by the scan command"],
  ["benchmark:progress", "the UI shows only the final result"],
]);

const errors = [];
const fail = (message) => errors.push(message);

function walk(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const rel = (file) => path.relative(root, file).replaceAll("\\", "/");
const snakeToCamel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascalToScreaming = (s) =>
  s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

/** Removes comments so braces and commas inside them cannot confuse the scanners. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, (m, lead) => lead);
}

/** Returns the index just past the bracket that closes the one at `open`. */
function matchBracket(text, open, openCh, closeCh) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === openCh) depth++;
    else if (text[i] === closeCh && --depth === 0) return i + 1;
  }
  return -1;
}

/** Splits on commas that are not nested inside any bracket pair. */
function splitTopLevel(text, separator = ",") {
  const parts = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    // `->` and `=>` are arrows, not closing angle brackets.
    const isArrow = ch === ">" && (text[i - 1] === "-" || text[i - 1] === "=");
    if ("([{<".includes(ch)) depth++;
    else if (")]}".includes(ch) || (ch === ">" && !isArrow)) depth--;
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

// ---------------------------------------------------------------- Rust side

const rustFiles = walk(RUST_SRC, [".rs"]);
const rustCommands = new Map(); // name -> { file, params: [{ name, optional }] }
const rustStructs = new Map(); // name -> { file, fields: Set<string> }
let rustErrorCodes = null;

for (const file of rustFiles) {
  const source = stripComments(fs.readFileSync(file, "utf8"));

  const commandRe = /#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*pub\s+(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g;
  for (let m; (m = commandRe.exec(source)); ) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(source, open, "(", ")");
    const params = splitTopLevel(source.slice(open + 1, close - 1))
      .map((param) => {
        const colon = param.indexOf(":");
        return {
          name: param.slice(0, colon).replace(/^mut\s+/, "").trim(),
          type: param.slice(colon + 1).trim(),
        };
      })
      .filter((p) => !INJECTED_PARAM.test(p.type))
      .map((p) => ({ name: p.name, optional: /^Option\s*</.test(p.type) }));
    rustCommands.set(m[1], { file: rel(file), params });
  }

  const structRe = /((?:#\[[^\]]*\]\s*)*)pub\s+struct\s+(\w+)\s*\{/g;
  for (let m; (m = structRe.exec(source)); ) {
    const attrs = m[1];
    if (!/Serialize|Deserialize/.test(attrs)) continue;
    const camel = /rename_all\s*=\s*"camelCase"/.test(attrs);
    const open = m.index + m[0].length - 1;
    const close = matchBracket(source, open, "{", "}");
    const fields = new Set();
    let flattened = false;
    for (const part of splitTopLevel(source.slice(open + 1, close - 1))) {
      const field = part.match(/((?:#\[[^\]]*\]\s*)*)pub\s+(?:r#)?(\w+)\s*:/s);
      if (!field) continue;
      const fieldAttrs = field[1];
      if (/serde\([^)]*\bflatten\b/.test(fieldAttrs)) {
        flattened = true;
        continue;
      }
      if (/serde\([^)]*\bskip\b(?!_)/.test(fieldAttrs)) continue;
      const renamed = fieldAttrs.match(/serde\([^)]*\brename\s*=\s*"([^"]+)"/);
      fields.add(renamed ? renamed[1] : camel ? snakeToCamel(field[2]) : field[2]);
    }
    // A flattened member pulls in fields this scanner cannot see; skip rather than guess.
    if (!flattened) rustStructs.set(m[2], { file: rel(file), fields });
  }

  const errorEnum = source.match(/pub\s+enum\s+ErrorCode\s*\{([^}]*)\}/);
  if (errorEnum) {
    rustErrorCodes = new Set(
      splitTopLevel(errorEnum[1]).map((v) => pascalToScreaming(v.match(/\w+$/)[0])),
    );
  }
}

const libSource = stripComments(
  fs.readFileSync(path.join(RUST_SRC, "desktop.rs"), "utf8"),
);
const handlerStart = libSource.indexOf("generate_handler![");
if (handlerStart < 0) fail("src-tauri/src/desktop.rs: generate_handler![...] not found.");
const handlerOpen = libSource.indexOf("[", handlerStart);
const handlerBody = libSource.slice(
  handlerOpen + 1,
  matchBracket(libSource, handlerOpen, "[", "]") - 1,
);
const registered = new Set(
  splitTopLevel(handlerBody).map((entry) => entry.split("::").pop().trim()),
);

// ------------------------------------------------------------ TypeScript side

const tsFiles = walk(TS_SRC, [".ts", ".tsx"]).filter(
  (f) => !/\.test\.tsx?$/.test(f) && !f.endsWith(".d.ts"),
);
const invocations = []; // { command, keys: Set | null, file }

for (const file of tsFiles) {
  const source = stripComments(fs.readFileSync(file, "utf8"));
  const invokeRe = /\b(invokeTyped|invoke)\s*(<)?/g;
  for (let m; (m = invokeRe.exec(source)); ) {
    let cursor = m.index + m[0].length;
    if (m[2]) cursor = matchBracket(source, cursor - 1, "<", ">");
    if (cursor < 0) continue;
    const call = source.slice(cursor).match(/^\s*\(\s*(["'`])([a-z0-9_]+)\1\s*(,\s*)?/);
    if (!call) continue; // declaration, or a call whose command is not a string literal
    let keys = new Set();
    if (call[3]) {
      const argStart = cursor + call[0].length;
      if (source[argStart] === "{") {
        const body = source.slice(
          argStart + 1,
          matchBracket(source, argStart, "{", "}") - 1,
        );
        for (const part of splitTopLevel(body)) {
          if (part.startsWith("...")) keys = null;
          else if (keys) keys.add(part.match(/^["']?(\w+)["']?/)[1]);
        }
      } else if (source[argStart] !== ")") {
        keys = null; // arguments built elsewhere; names cannot be checked statically
      }
    }
    invocations.push({ command: call[2], keys, file: rel(file) });
  }
}

const tsTypesSource = stripComments(fs.readFileSync(TS_TYPES, "utf8"));
const tsInterfaces = new Map(); // name -> Set<string>
const interfaceRe = /export\s+interface\s+(\w+)\s*(?:extends\s+[\w\s,<>]+)?\{/g;
for (let m; (m = interfaceRe.exec(tsTypesSource)); ) {
  if (/extends/.test(m[0])) continue; // inherited fields are not visible here
  const open = m.index + m[0].length - 1;
  const close = matchBracket(tsTypesSource, open, "{", "}");
  const fields = new Set();
  for (const part of splitTopLevel(tsTypesSource.slice(open + 1, close - 1), ";")) {
    const field = part.match(/^(?:readonly\s+)?["']?(\w+)["']?\??\s*:/);
    if (field) fields.add(field[1]);
  }
  tsInterfaces.set(m[1], fields);
}
const tsErrorCodeMatch = tsTypesSource.match(/export\s+type\s+ErrorCode\s*=([^;]+);/);
const tsErrorCodes = new Set(
  [...(tsErrorCodeMatch?.[1] ?? "").matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]),
);

// ------------------------------------------------------------------ Checks

for (const [name, command] of rustCommands) {
  if (!registered.has(name)) {
    fail(`${command.file}: #[tauri::command] \`${name}\` is not registered in generate_handler!.`);
  }
}
for (const name of registered) {
  if (!rustCommands.has(name)) {
    fail(`src-tauri/src/desktop.rs: generate_handler! lists \`${name}\`, which has no #[tauri::command] definition.`);
  }
}

const invokedCommands = new Set(invocations.map((i) => i.command));
for (const name of registered) {
  if (!invokedCommands.has(name)) {
    fail(`Rust command \`${name}\` is registered but never invoked from src/.`);
  }
}

for (const { command, keys, file } of invocations) {
  const rust = rustCommands.get(command);
  if (!rust || !registered.has(command)) {
    fail(`${file}: invokes \`${command}\`, which is not a registered Rust command.`);
    continue;
  }
  if (keys === null) continue;
  const expected = new Map(rust.params.map((p) => [snakeToCamel(p.name), p]));
  for (const key of keys) {
    if (!expected.has(key)) {
      fail(`${file}: \`${command}\` is called with argument \`${key}\`, but ${rust.file} expects { ${[...expected.keys()].join(", ")} }.`);
    }
  }
  for (const [key, param] of expected) {
    if (!param.optional && !keys.has(key)) {
      fail(`${file}: \`${command}\` is called without required argument \`${key}\` (${rust.file}).`);
    }
  }
}

if (!rustErrorCodes) {
  fail("Rust `ErrorCode` enum not found.");
} else {
  for (const code of rustErrorCodes) {
    if (!tsErrorCodes.has(code)) fail(`src/lib/ipc/types.ts: ErrorCode is missing "${code}" (defined in Rust).`);
  }
  for (const code of tsErrorCodes) {
    if (!rustErrorCodes.has(code)) fail(`src/lib/ipc/types.ts: ErrorCode "${code}" does not exist in Rust.`);
  }
}

let comparedTypes = 0;
for (const [name, tsFields] of tsInterfaces) {
  const rust = rustStructs.get(name);
  if (!rust) continue;
  comparedTypes++;
  const missingInTs = [...rust.fields].filter((f) => !tsFields.has(f));
  const missingInRust = [...tsFields].filter((f) => !rust.fields.has(f));
  if (missingInTs.length) {
    fail(`src/lib/ipc/types.ts: interface ${name} is missing field(s) ${missingInTs.join(", ")} present in ${rust.file}.`);
  }
  if (missingInRust.length) {
    fail(`src/lib/ipc/types.ts: interface ${name} has field(s) ${missingInRust.join(", ")} that ${rust.file} does not define.`);
  }
}

const rustEvents = new Set();
for (const file of walk(RUST_SRC, [".rs"])) {
  const source = stripComments(fs.readFileSync(file, "utf8"));
  for (const [, name] of source.matchAll(/\.emit(?:_to\(\s*[^,]+,|\()\s*"([^"]+)"/g)) rustEvents.add(name);
}
const uiListened = new Set();
const uiEmitted = new Set();
const eventConstants = new Map();
for (const file of walk(TS_SRC, [".ts", ".tsx"])) {
  if (/\.test\.tsx?$/.test(file)) continue;
  const source = stripComments(fs.readFileSync(file, "utf8"));
  for (const [, key, value] of source.matchAll(/const ([A-Z_]+_EVENT) = "([^"]+)"/g)) {
    eventConstants.set(key, value);
  }
  // `listen` and the local `register`/`reg` helpers around it.
  for (const [, literal, constant] of source.matchAll(
    /\b(?:listen|register|reg)(?:<[^(]*>)?\(\s*(?:"([^"]+)"|([A-Z_]+_EVENT))/g,
  )) {
    uiListened.add(literal ?? constant);
  }
  for (const [, literal, constant] of source.matchAll(/\bemit\(\s*(?:"([^"]+)"|([A-Z_]+_EVENT))/g)) {
    uiEmitted.add(literal ?? constant);
  }
}
const resolveEvent = (name) => eventConstants.get(name) ?? name;
const listened = new Set([...uiListened].map(resolveEvent));
const emitted = new Set([...rustEvents, ...[...uiEmitted].map(resolveEvent)]);
for (const name of rustEvents) {
  if (!listened.has(name) && !UNUSED_EVENTS.has(name)) {
    fail(`Event "${name}" is emitted by the backend but nothing in the UI listens to it.`);
  }
}
for (const name of listened) {
  if (!emitted.has(name)) fail(`Event "${name}" is listened to by the UI but never emitted.`);
  if (UNUSED_EVENTS.has(name)) fail(`Event "${name}" is used by the UI; remove it from UNUSED_EVENTS.`);
}

if (errors.length) {
  console.error(`IPC contract check failed with ${errors.length} problem(s):\n`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(
  `IPC contract OK: ${registered.size} commands, ${invocations.length} call sites, ` +
    `${rustErrorCodes.size} error codes, ${comparedTypes} shared types, ${rustEvents.size} events compared.`,
);
