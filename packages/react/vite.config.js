// Vite build config for @openpurchase/react: one file per module so every file keeps its "use client" directive.
import { defineLibraryConfig } from "@repo/vite-config";
import { mergeConfig } from "vite";

export default mergeConfig(defineLibraryConfig({ entry: { index: "src/index.ts" } }), {
  build: {
    rolldownOptions: {
      // The directives are kept per file on purpose; `scripts/check-directives.js` verifies them.
      onLog(level, log, defaultHandler) {
        if (log.code !== "MODULE_LEVEL_DIRECTIVE") defaultHandler(level, log);
      },
      output: { preserveModules: true, preserveModulesRoot: "src" },
    },
  },
});
