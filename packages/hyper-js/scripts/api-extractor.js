#!/usr/bin/env node
// Builds the public .d.ts roll-up, or checks/updates the API report (etc/hyper-js.api.md).
import { copyFileSync } from "node:fs";

import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";

const mode = process.argv[2] ?? "--build";
const config = ExtractorConfig.loadFileAndPrepare("api-extractor.json");
const result = Extractor.invoke(config, {
  localBuild: mode === "--update",
  printApiReportDiff: mode === "--check",
});

copyFileSync("dist/hyper-js.d.ts", "dist/hyper-js.d.cts");

const isReportStale = result.apiReportChanged && mode !== "--update";
if (isReportStale && mode === "--check") {
  console.error(
    "The public API changed. Run `pnpm --filter @hyperswitch/hyper-js api:update` and commit etc/hyper-js.api.md.",
  );
}
if (!result.succeeded && !(mode === "--build" && result.errorCount === 0)) process.exitCode = 1;
if (isReportStale && mode === "--check") process.exitCode = 1;
