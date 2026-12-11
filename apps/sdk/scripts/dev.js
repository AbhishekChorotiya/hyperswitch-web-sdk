// Dev server: rebuilds openpurchase.js and the frames on change, serving dist/ at /v<version>/, port 9050.
import { rmSync } from "node:fs";
import { resolve } from "node:path";

import { build, preview } from "vite";

const mode = "development";

// Start clean once: watch rebuilds and version bumps both leave old chunks that `pnpm size` would measure.
rmSync(resolve(import.meta.dirname, "../dist"), { recursive: true, force: true });
// Frame rebuilds must not empty the folder, or `openpurchase.js` disappears until its own rebuild.
await build({
  configFile: "vite.frames.config.js",
  mode,
  build: { watch: {}, emptyOutDir: false },
});
await build({ configFile: "vite.loader.config.js", mode, build: { watch: {} } });
const server = await preview({ configFile: "vite.loader.config.js", mode });
server.printUrls();
