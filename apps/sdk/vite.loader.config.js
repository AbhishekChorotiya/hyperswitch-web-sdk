import { defineConfig } from "vite";

import pkg from "./package.json" with { type: "json" };
import { readBuildConfig } from "./build-config.js";

// `hyper.js`, the loader on the merchant page: one framework-free IIFE file (doc 29 §7.1).
export default defineConfig(({ mode, isPreview }) => {
  const config = readBuildConfig({ isProduction: mode === "production" });
  return {
    define: {
      __HS_VERSION__: JSON.stringify(pkg.version),
      __HS_SDK_ORIGIN__: JSON.stringify(config.HS_SDK_ORIGIN),
      __HS_API_ORIGINS__: JSON.stringify(config.HS_API_ORIGINS),
    },
    // The preview server is the local SDK origin; it serves every version folder in dist/.
    preview: { port: 9050, strictPort: true, cors: true },
    build: {
      outDir: isPreview ? "dist" : `dist/v${pkg.version}`,
      emptyOutDir: true,
      sourcemap: true,
      lib: {
        entry: "src/loader/main.ts",
        name: "HyperswitchLoader",
        formats: ["iife"],
        fileName: () => "hyper.js",
      },
    },
  };
});
