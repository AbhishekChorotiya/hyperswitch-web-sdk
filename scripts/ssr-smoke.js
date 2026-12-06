#!/usr/bin/env node
// `pnpm ssr:smoke` (doc 27 §9, doc 29 §10). Run after `pnpm build`.
// Imports the built ESM and CJS entry of every published package in plain Node, with no DOM,
// and fails if importing reads `window`, `document`, `navigator` or `location`, or if
// `loadHyper()` does not resolve to `null` on the server.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const browserGlobals = ["window", "document", "navigator", "location"];
const publishableKey = `pk_snd_${"a".repeat(32)}`;

const packageDirs = readdirSync(join(root, "packages"))
  .map((dir) => join(root, "packages", dir))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .filter((dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).private !== true);

const failures = [];
for (const dir of packageDirs) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const entry = pkg.exports?.["."];
  const builds = [
    ["esm", entry?.import?.default, (file) => import(pathToFileURL(file).href)],
    ["cjs", entry?.require?.default, (file) => createRequire(file)(file)],
  ];
  for (const [format, relativePath, load] of builds) {
    const label = `${pkg.name} (${format})`;
    try {
      if (typeof relativePath !== "string") throw new Error(`no ${format} entry in "exports"`);
      const file = join(dir, relativePath);
      if (!existsSync(file)) throw new Error(`${relativePath} is missing; run \`pnpm build\``);
      await checkModule(await withoutBrowserGlobals(() => load(file)));
      console.log(`ok   ${label}`);
    } catch (error) {
      failures.push(label);
      console.error(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

if (packageDirs.length === 0) {
  console.error("No published packages found under packages/.");
  process.exitCode = 1;
} else if (failures.length > 0) {
  console.error(`\nSSR import smoke test failed for: ${failures.join(", ")} (doc 27 §1).`);
  process.exitCode = 1;
} else {
  console.log(`\nSSR import smoke test passed on Node ${process.versions.node}.`);
}

/** Runs `load` while every browser global throws on access, and records accesses it swallowed. */
async function withoutBrowserGlobals(load) {
  const touched = new Set();
  const originals = new Map(
    browserGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  for (const name of browserGlobals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() {
        touched.add(name);
        throw new Error(`\`${name}\` was read at import time`);
      },
    });
  }
  try {
    const result = await load();
    if (touched.size > 0) throw new Error(`import read ${[...touched].join(", ")}`);
    return result;
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

async function checkModule(module) {
  for (const name of ["loadHyper", "IntegrationError", "isHyperError"]) {
    if (typeof module[name] !== "function") throw new Error(`\`${name}\` is not exported`);
  }
  const hyper = await module.loadHyper(publishableKey);
  if (hyper !== null) throw new Error(`loadHyper() resolved to ${String(hyper)}, expected null`);
}
