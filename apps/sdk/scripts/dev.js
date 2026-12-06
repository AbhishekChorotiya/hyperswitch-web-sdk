// Local SDK origin (doc 20 §1): rebuilds the frames and `hyper.js` on change and serves `dist/`
// on port 9050, with the same `/v<version>/…` paths as the CDN.
import { build, preview } from "vite";

const mode = "development";

// Frame rebuilds must not empty the folder, or `hyper.js` disappears until its own rebuild.
await build({
  configFile: "vite.frames.config.js",
  mode,
  build: { watch: {}, emptyOutDir: false },
});
await build({ configFile: "vite.loader.config.js", mode, build: { watch: {} } });
const server = await preview({ configFile: "vite.loader.config.js", mode });
server.printUrls();
