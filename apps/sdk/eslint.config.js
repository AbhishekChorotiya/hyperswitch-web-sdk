import { boundaries, createConfig } from "@repo/eslint-config";

export default [
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ["src/**/*.ts"],
    rules: {
      // Window message listeners check origin, source and schema in one place (doc 05).
      "hyperswitch/message-listener-requires-helper": [
        "error",
        { allowedFiles: ["src/shared/protocol/**"] },
      ],
      // Top-level navigation only after the loader's URL policy (doc 09 §7).
      "hyperswitch/navigation-only-in-loader": [
        "error",
        { allowedFiles: ["src/loader/navigation/**", "src/overlay/**/popup*"] },
      ],
    },
  },
  // Runtimes (doc 03 §5, doc 29 §3.3). `@hyperswitch/core/*` and `zod` are package imports and
  // allowed everywhere.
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
