// Vite build for the controller, element and overlay HTML frames, output into the SDK's version folder.
import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { OUT_DIR, VERSION, sdkDefines } from "./build-config.js";

export default defineConfig(({ mode }) => ({
  root: "src/html",
  base: `/v${VERSION}/`,
  define: sdkDefines(mode),
  // React and Tailwind are for the SDK-origin frames only; the loader build never sees them.
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(import.meta.dirname, OUT_DIR),
    emptyOutDir: true,
    sourcemap: true,
    // One build for all three entries, so they share hashed chunks.
    rolldownOptions: {
      input: {
        controller: resolve(import.meta.dirname, "src/html/controller.html"),
        element: resolve(import.meta.dirname, "src/html/element.html"),
        overlay: resolve(import.meta.dirname, "src/html/overlay.html"),
      },
      output: {
        // React, React Aria and the shared visible-frame code (ui, i18n, a11y) are for the element and overlay frames only; a stable name keeps the controller's size bucket honest.
        advancedChunks: {
          groups: [
            {
              name: "ui",
              test: /node_modules\/(\.pnpm\/)?(react|react-dom|scheduler|react-aria-components|@react-aria|@react-stately|@react-types|@internationalized|tailwind-variants|tailwind-merge)|src\/shared\/(ui|i18n|a11y)\//,
            },
          ],
        },
      },
    },
  },
}));
