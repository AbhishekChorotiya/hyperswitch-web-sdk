#!/usr/bin/env node
// Pins the `core/` submodule to a core commit and stages the new pointer (CONTRIBUTING.md).
//   pnpm core:pin main       # the latest core main on GitHub
//   pnpm core:pin 4931bb4    # a commit, branch or tag
// It does not commit: review `git diff --cached`, then commit `chore(core): bump to <sha>`.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const core = resolve(root, "core");

const git = (args, cwd = root) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** @returns {never} */
function fail(message) {
  console.error(message);
  process.exit(1);
}

function resolveCommit(ref) {
  try {
    return git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], core);
  } catch {
    return undefined;
  }
}

const ref = process.argv[2];
if (!ref) fail("Usage: pnpm core:pin <commit | branch | tag>, for example `pnpm core:pin main`.");
if (git(["status", "--porcelain"], core)) {
  fail("core/ has uncommitted changes. Commit or stash them first.");
}

git(["fetch", "--quiet", "origin"], core);
// A branch name means core's remote branch (`main` → `origin/main`), not a stale local one.
const target =
  resolveCommit(`origin/${ref}`) ??
  resolveCommit(ref) ??
  fail(`No core commit, branch or tag named "${ref}".`);
const recorded = git(["rev-parse", "HEAD:core"]);
const short = (sha) => sha.slice(0, 7);

if (git(["rev-parse", "HEAD"], core) !== target) {
  git(["checkout", "--quiet", "--detach", target], core);
  console.log(`core/ is now on ${short(target)} (detached). Before changing core there, run`);
  console.log("`git -C core switch -c <branch>`.\n");
}
git(["add", "core"]);

if (target === recorded) {
  console.log(`core is already pinned to ${short(target)}.`);
  process.exit(0);
}
console.log(`core: ${short(recorded)} → ${short(target)}`);
console.log(
  git(["log", "--oneline", `${recorded}..${target}`], core) || "(moves the pointer back)",
);
if (!git(["branch", "--remotes", "--contains", target], core)) {
  console.warn(`\n${short(target)} is not on core's remote yet: push core before this repo.`);
}
console.log(`\nStaged. Next: git commit -m "chore(core): bump to ${short(target)}"`);
