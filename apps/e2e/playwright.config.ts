// Playwright config: Chromium, one worker, and the four dev servers the specs run against.
import { readFileSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

const isCi = Boolean(process.env["CI"]);
// The SDK dev server serves dist/v<version>/ for the version `@openpurchase/js` asks for.
const { version } = JSON.parse(
  readFileSync(new URL("../../packages/js/package.json", import.meta.url), "utf8"),
) as { version: string };

const minutes = (count: number): number => count * 60_000;

export default defineConfig({
  testDir: "./specs",
  fullyParallel: false,
  workers: 1,
  retries: isCi ? 1 : 0,
  forbidOnly: isCi,
  reporter: isCi ? [["github"], ["list"]] : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // Rebuilds the frames and the loader, then serves them with the frame CSP.
      command: "pnpm --filter @openpurchase/sdk dev",
      url: `http://localhost:9050/v${version}/openpurchase.js`,
      reuseExistingServer: !isCi,
      timeout: minutes(5),
    },
    {
      // The merchant page and the mock backend.
      command: "pnpm --filter @repo/playground dev",
      url: "http://localhost:5252/api/backends",
      reuseExistingServer: !isCi,
      timeout: minutes(2),
    },
    {
      // Production mode: the real CSP has no 'unsafe-eval'.
      command:
        "pnpm --filter @repo/example-nextjs build && pnpm --filter @repo/example-nextjs start",
      url: "http://localhost:3000/return",
      reuseExistingServer: !isCi,
      timeout: minutes(6),
    },
    {
      // Dev server only: the POST /api/payments plugin does not exist in a build.
      command: "pnpm --filter @repo/example-vite dev",
      url: "http://localhost:5173/",
      reuseExistingServer: !isCi,
      timeout: minutes(2),
    },
  ],
});
