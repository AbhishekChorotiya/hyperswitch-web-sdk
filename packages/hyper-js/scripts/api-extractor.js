#!/usr/bin/env node
// Runs API Extractor (`api-extractor.json`).
//   node scripts/api-extractor.js           # build: writes the `.d.ts` roll-up, leaves the report alone
//   node scripts/api-extractor.js --check   # CI: fails when the API report differs from etc/
//   node scripts/api-extractor.js --update  # writes etc/hyper-js.api.md after a public API change
import { copyFileSync } from "node:fs";

import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";

const mode = process.argv[2] ?? "--build";
const config = ExtractorConfig.loadFileAndPrepare("api-extractor.json");
const result = Extractor.invoke(config, {
  // `localBuild` updates the report; only `--update` may do that.
  localBuild: mode === "--update",
  printApiReportDiff: mode === "--check",
});

// `require` users need a `.d.cts`; the roll-up has no relative imports, so a copy is enough.
copyFileSync("dist/hyper-js.d.ts", "dist/hyper-js.d.cts");

const isReportStale = result.apiReportChanged && mode !== "--update";
if (isReportStale && mode === "--check") {
  console.error(
    "The public API changed. Run `pnpm --filter @hyperswitch/hyper-js api:update` and commit etc/hyper-js.api.md.",
  );
}
if (!result.succeeded && !(mode === "--build" && result.errorCount === 0)) process.exitCode = 1;
if (isReportStale && mode === "--check") process.exitCode = 1;
