// Local SDK origin (doc 20 §1): rebuilds `hyper.js` on change and serves `dist/` on port 9050,
// with the same `/v<version>/hyper.js` paths as the CDN.
import { build, preview } from "vite";

const configFile = "vite.loader.config.js";
const mode = "development";

await build({ configFile, mode, build: { watch: {} } });
const server = await preview({ configFile, mode });
server.printUrls();
