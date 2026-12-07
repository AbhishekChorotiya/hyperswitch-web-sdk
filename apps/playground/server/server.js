// The playground's Express server: the merchant page and the merchant API (`/api`) on one origin,
// like the ReScript demo app's `server.js`.
//
//   node server/server.js          development: the page through Vite (HMR)
//   node server/server.js --prod   the built page from `dist/` (`pnpm build` first)
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import express from "express";

import { merchantApi } from "./merchant-api.js";

const port = Number(process.env.PORT ?? 5252);
const isProduction = process.argv.includes("--prod");
const root = fileURLToPath(new URL("..", import.meta.url));
const origin = `http://localhost:${port}`;

const app = express();
app.disable("x-powered-by");

const api = merchantApi({
  mockUrl: process.env.HS_API_BASE_URL ?? "http://localhost:9060",
  envFile: new URL("../.env", import.meta.url),
  returnUrl: `${origin}/`,
});
app.use("/api", api.router);

const server = createServer(app);

/** @type {import("vite").ViteDevServer | undefined} */
let vite;
if (isProduction) {
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
} else {
  const { createServer: createViteServer } = await import("vite");
  vite = await createViteServer({
    root,
    configFile: fileURLToPath(new URL("../vite.config.js", import.meta.url)),
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

// SECURITY: loopback only; the API creates payments with the merchant's secret key.
server.listen(port, "localhost", () => {
  console.log(`playground: ${origin}/ (${isProduction ? "dist" : "vite"}), ${api.sandboxNote}`);
});
server.on("error", (error) => {
  console.error(`playground: cannot listen on ${origin}: ${error.message}`);
  process.exit(1);
});

export async function close() {
  await vite?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
