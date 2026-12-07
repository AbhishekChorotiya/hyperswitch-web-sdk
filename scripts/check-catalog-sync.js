#!/usr/bin/env node
// Core resolves `catalog:` against its own pnpm-workspace.yaml when developed standalone and
// against this repo's when built as the submodule (doc 29 §3.3). Renovate updates the two repos
// independently, so shared entries can drift apart; this check fails CI when they disagree.
// The pinned Node version (.node-version) must agree for the same reason.
//   node scripts/check-catalog-sync.js
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SHARED_SETTINGS = [
  "catalogMode",
  "minimumReleaseAge",
  "blockExoticSubdeps",
  "strictDepBuilds",
  "trustPolicy",
];

/** Reads the top-level scalar settings and the `catalog:` block of a pnpm-workspace.yaml. */
function parseWorkspace(path) {
  const settings = new Map();
  const catalog = new Map();
  let isInCatalog = false;
  for (const rawLine of readFileSync(path, "utf8").split("\n")) {
    const line = rawLine.replace(/(^|\s)#.*$/, "").trimEnd();
    if (!line) continue;
    const match = /^(\s*)(?:"([^"]+)"|([^\s:]+)):\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, indent, quotedKey, bareKey, value] = match;
    const key = quotedKey ?? bareKey;
    if (indent === "") {
      isInCatalog = key === "catalog";
      if (value) settings.set(key, value);
    } else if (isInCatalog && value) {
      catalog.set(key, value);
    }
  }
  return { settings, catalog };
}

const root = resolve(import.meta.dirname, "..");
const web = parseWorkspace(resolve(root, "pnpm-workspace.yaml"));
const core = parseWorkspace(resolve(root, "core/pnpm-workspace.yaml"));

const problems = [];
for (const [name, coreVersion] of core.catalog) {
  const webVersion = web.catalog.get(name);
  if (webVersion === undefined) {
    problems.push(`catalog: ${name} is pinned in core (${coreVersion}) but missing here`);
  } else if (webVersion !== coreVersion) {
    problems.push(`catalog: ${name} is ${webVersion} here but ${coreVersion} in core`);
  }
}
for (const key of SHARED_SETTINGS) {
  const webValue = web.settings.get(key) ?? "(unset)";
  const coreValue = core.settings.get(key) ?? "(unset)";
  if (webValue !== coreValue) problems.push(`${key}: ${webValue} here but ${coreValue} in core`);
}
const webNode = readFileSync(resolve(root, ".node-version"), "utf8").trim();
const coreNode = readFileSync(resolve(root, "core/.node-version"), "utf8").trim();
if (webNode !== coreNode) problems.push(`.node-version: ${webNode} here but ${coreNode} in core`);

if (problems.length > 0) {
  console.error("pnpm-workspace.yaml and core/pnpm-workspace.yaml disagree:");
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error("Core must build against the same versions in both repos; update both together.");
  process.exit(1);
}
console.log(`catalogs in sync: all ${core.catalog.size} core entries match the web catalog`);
