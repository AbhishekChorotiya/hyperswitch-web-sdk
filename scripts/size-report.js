#!/usr/bin/env node
// Prints the size of every SDK artifact as a Markdown table (doc 15 §3).
// In CI the table goes to the job summary; locally it is printed.
//   node scripts/size-report.js   (after `pnpm build`)
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";

const sdk = resolve(import.meta.dirname, "../apps/sdk");
const results = JSON.parse(
  execFileSync("pnpm", ["--silent", "run", "size:json"], { cwd: sdk, encoding: "utf8" }),
);

const kB = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;
const rows = results.map(
  ({ name, size, sizeLimit, passed }) =>
    `| ${name} | ${kB(size)} | ${sizeLimit === undefined ? "–" : kB(sizeLimit)} | ${
      passed === false ? "❌" : "✅"
    } |`,
);
const table = [
  "### Bundle size (brotli)",
  "",
  "| Artifact | Size | Hard limit | |",
  "|---|---|---|---|",
  ...rows,
  "",
].join("\n");

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
console.log(table);
if (results.some(({ passed }) => passed === false)) process.exit(1);
