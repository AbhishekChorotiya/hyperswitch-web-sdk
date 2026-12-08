#!/usr/bin/env node
// Turbo runs a task only in packages whose package.json spells that script exactly, and
// silently skips the rest — a typo (`tests`, `type-check`) drops a package from CI with no
// signal. Every runtime workspace package must define the baseline tasks (doc 29 §3.3).
// core/tooling/* packages are config-only (no sources of their own) and exempt.
//   node scripts/check-workspace-scripts.js
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const REQUIRED_SCRIPTS = ["typecheck", "lint", "test"];
// No unit tests of their own: the playground is exercised in the browser (E2E later, doc 18),
// and wire's typecheck is its check (doc 29 §7.2).
const EXEMPT = new Map([
  ["apps/playground", new Set(["test"])],
  ["core/packages/wire", new Set(["test"])],
]);
const PACKAGE_GROUPS = ["apps", "packages", "core/packages"];

const root = resolve(import.meta.dirname, "..");
const problems = [];
for (const group of PACKAGE_GROUPS) {
  for (const entry of readdirSync(resolve(root, group), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = `${group}/${entry.name}`;
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(resolve(root, dir, "package.json"), "utf8"));
    } catch {
      problems.push(`${dir}: no readable package.json`);
      continue;
    }
    for (const script of REQUIRED_SCRIPTS) {
      if (EXEMPT.get(dir)?.has(script)) continue;
      if (typeof pkg.scripts?.[script] !== "string") {
        problems.push(`${dir} (${pkg.name}): missing the "${script}" script`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error("Workspace packages missing baseline scripts (turbo would skip them silently):");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`workspace scripts ok: every runtime package defines ${REQUIRED_SCRIPTS.join(", ")}`);
