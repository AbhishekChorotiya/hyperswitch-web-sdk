#!/usr/bin/env node
// Checks dist: every JS file starts with "use client" and none reads window, document or navigator (doc 27 §8).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dist = join(import.meta.dirname, "..", "dist");
const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.c?js$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name));

const failures = [];
for (const file of files) {
  const source = readFileSync(file, "utf8");
  if (!/^\s*(["'])use client\1;?/.test(source)) failures.push(`${file}: missing "use client"`);
  const code = source
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    .replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
  const global = /(?<![.\w$])(window|document|navigator)\b/.exec(code);
  if (global) failures.push(`${file}: reads the global \`${global[1]}\``);
}
if (files.length === 0) failures.push("dist has no JS files; run `vite build` first");

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    `ok   ${files.length} dist files start with "use client" and read no browser globals`,
  );
}
