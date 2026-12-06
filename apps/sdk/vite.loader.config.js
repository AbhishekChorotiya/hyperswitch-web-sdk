import { defineConfig } from "vite";

import { OUT_DIR, sdkDefines } from "./build-config.js";

// `hyper.js`, the loader on the merchant page: one framework-free IIFE file, built separately
// from the frames so frame chunking never changes the loader (doc 29 §7.1).
export default defineConfig(({ mode, isPreview }) => ({
  define: sdkDefines(mode),
  // The preview server is the local SDK origin; it serves every version folder in dist/.
  preview: { port: 9050, strictPort: true, cors: true },
  build: {
    outDir: isPreview ? "dist" : OUT_DIR,
    // The frames build runs first and empties the folder.
    emptyOutDir: false,
    sourcemap: true,
    lib: {
      entry: "src/loader/main.ts",
      name: "HyperswitchLoader",
      formats: ["iife"],
      fileName: () => "hyper.js",
    },
  },
}));
