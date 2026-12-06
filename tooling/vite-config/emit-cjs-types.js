#!/usr/bin/env node
// In a `"type": "module"` package TypeScript reads `.d.ts` files as ESM types, so `require`
// users need `.d.cts` copies whose relative imports point at the `.cjs` files.
// Runs after `tsc` has written the declarations into `dist/`.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const outDir = "dist";
const files = await readdir(outDir, { recursive: true });

await Promise.all(
  files
    .filter((file) => file.endsWith(".d.ts"))
    .map(async (file) => {
      const source = await readFile(join(outDir, file), "utf8");
      const cjs = source
        .replace(/(["'])(\.\.?\/[^"']*)\.js\1/g, "$1$2.cjs$1")
        .replace(/\/\/# sourceMappingURL=.*$/m, "");
      await writeFile(join(outDir, file.replace(/\.d\.ts$/, ".d.cts")), cjs);
    }),
);
