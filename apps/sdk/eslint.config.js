// ESLint config for apps/sdk: shared rules plus the module-boundary checks between runtimes.
import { boundaries, createConfig } from "@repo/eslint-config";

export default [
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ["src/**/*.ts"],
    rules: {
      // Window message listeners check origin, source and schema in one place.
      "openpurchase/message-listener-requires-helper": [
        "error",
        { allowedFiles: ["src/shared/protocol/**"] },
      ],
      // Top-level navigation only after the loader's URL policy.
      "openpurchase/navigation-only-in-loader": [
        "error",
        { allowedFiles: ["src/loader/navigation/**", "src/overlay/**/popup*"] },
      ],
    },
  },
  // `@openpurchase/core/*` and `zod` are package imports, allowed from every runtime.
  boundaries({
    rootPath: import.meta.dirname,
    elements: {
      loader: "src/loader",
      controller: "src/controller",
      element: "src/element",
      overlay: "src/overlay",
      shared: "src/shared",
    },
    rules: {
      loader: ["shared"],
      controller: ["shared"],
      element: ["shared"],
      overlay: ["shared"],
      shared: [],
    },
  }),
];
