// Vite build for the controller and element HTML frames, output into the SDK's version folder.
import { resolve } from "node:path";

import { defineConfig } from "vite";

import { OUT_DIR, VERSION, sdkDefines } from "./build-config.js";

export default defineConfig(({ mode }) => ({
  root: "src/html",
  base: `/v${VERSION}/`,
  define: sdkDefines(mode),
  build: {
    outDir: resolve(import.meta.dirname, OUT_DIR),
    emptyOutDir: true,
    sourcemap: true,
    // One build for both entries, so they share hashed chunks.
    rolldownOptions: {
      input: {
        controller: resolve(import.meta.dirname, "src/html/controller.html"),
        element: resolve(import.meta.dirname, "src/html/element.html"),
      },
    },
  },
}));
