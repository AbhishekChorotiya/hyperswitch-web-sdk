#!/usr/bin/env node
// Installs the Lefthook git hooks for this repo and for the `core/` submodule.
// Runs on `pnpm install` (the `prepare` script); safe to run again by hand:
//   node scripts/setup-hooks.js
//
// core.hooksPath is set to each repo's real git folder. In a submodule `.git`
// is a file, so the default `.git/hooks` does not resolve, and a setting here
// also takes precedence over a global hooksPath (for example a company hook).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

if (process.env.CI) process.exit(0);

const root = resolve(import.meta.dirname, "..");
const core = resolve(root, "core");

const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

function installHooks(dir) {
  const gitDir = run("git", ["rev-parse", "--absolute-git-dir"], dir);
  run("git", ["config", "core.hooksPath", resolve(gitDir, "hooks")], dir);
  run("pnpm", ["exec", "lefthook", "install", "--force"], dir);
  console.log(`git hooks installed: ${dir}`);
}

installHooks(root);

// Core's hooks run its own Prettier, ESLint and commitlint, so it needs its own install.
if (!existsSync(resolve(core, "package.json"))) {
  console.warn("core/ is empty; run `git submodule update --init`, then `pnpm install` again");
  process.exit(0);
}
if (!existsSync(resolve(core, "node_modules"))) {
  run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], core);
}
installHooks(core);
