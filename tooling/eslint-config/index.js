import { fileURLToPath } from "node:url";

import js from "@eslint/js";
import { configs as hyperswitchConfigs } from "@repo/eslint-plugin";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import boundariesPlugin from "eslint-plugin-boundaries";
import unicorn from "eslint-plugin-unicorn";
import globals from "globals";
import tseslint from "typescript-eslint";

const enumBan = {
  selector: "TSEnumDeclaration",
  message: "Use a string-literal union instead of an enum (doc 04 §1).",
};
const defaultExportBan = {
  selector: "ExportDefaultDeclaration",
  message: "Use named exports (doc 04 §1).",
};

/** Naming rules from docs/04-naming-conventions.md §12. */
const namingConvention = [
  "error",
  {
    selector: "default",
    format: ["camelCase"],
    leadingUnderscore: "forbid",
    trailingUnderscore: "forbid",
  },
  { selector: "import", format: null },
  { selector: "typeLike", format: ["PascalCase"] },
  { selector: "variable", modifiers: ["const", "global"], format: ["camelCase", "UPPER_CASE"] },
  {
    selector: "variable",
    types: ["boolean"],
    format: ["PascalCase"],
    prefix: ["is", "has", "can", "should", "did", "will"],
  },
  // Wire objects, headers and code maps keep their external spelling.
  { selector: ["objectLiteralProperty", "typeProperty"], format: null },
];

/**
 * Base config for a TypeScript package.
 * @param {{ tsconfigRootDir: string }} options
 */
export function createConfig({ tsconfigRootDir }) {
  return defineConfig(
    globalIgnores(["**/dist/", "**/coverage/", "**/.turbo/"]),
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    hyperswitchConfigs.recommended,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      plugins: { unicorn },
      rules: {
        "@typescript-eslint/naming-convention": namingConvention,
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/consistent-type-exports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
        // Abort handling rejects with `signal.reason` (typed unknown), as fetch does.
        "@typescript-eslint/prefer-promise-reject-errors": [
          "error",
          { allowThrowingUnknown: true },
        ],
        "unicorn/filename-case": ["error", { case: "kebabCase" }],
        "no-restricted-syntax": ["error", enumBan, defaultExportBan],
      },
    },
    {
      // Ambient declarations describe platform names we do not choose.
      files: ["**/*.d.ts"],
      rules: { "@typescript-eslint/naming-convention": "off" },
    },
    {
      files: ["**/*.js", "**/*.config.ts"],
      extends: [tseslint.configs.disableTypeChecked],
      languageOptions: { globals: globals.node },
      rules: { "no-restricted-syntax": "off", "@typescript-eslint/naming-convention": "off" },
    },
    prettier,
  );
}

/**
 * Rules for code that must run unchanged on web and React Native (doc 17 §3).
 * Platform access goes through ports.
 */
export const platformNeutral = {
  rules: {
    "no-restricted-globals": [
      "error",
      ...[
        "window",
        "document",
        "navigator",
        "location",
        "fetch",
        "localStorage",
        "sessionStorage",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "crypto",
        "performance",
        "console",
      ].map((name) => ({ name, message: "Core is platform-neutral: use a port (doc 17 §3)." })),
    ],
    "no-restricted-properties": [
      "error",
      { object: "Date", property: "now", message: "Use ClockPort.now() (doc 18 §1)." },
      { object: "Math", property: "random", message: "Use RandomPort (doc 18 §1)." },
    ],
    "no-restricted-syntax": [
      "error",
      enumBan,
      defaultExportBan,
      {
        selector: "NewExpression[callee.name='Date'][arguments.length=0]",
        message: "Use ClockPort.now() (doc 18 §1).",
      },
    ],
  },
};

// eslint-module-utils loads a resolver by package name or path.
const importResolver = fileURLToPath(import.meta.resolve("./import-resolver.js"));

/**
 * Layer rules (doc 03 §5, doc 29 §3.3) with eslint-plugin-boundaries.
 *
 * Each element is a folder; files may import their own element and the element types listed in
 * `rules[type]`. Everything else between elements is an error, and so is an import from an
 * element into a folder that is not an element (so a new folder must be classified before the
 * layers can use it). Package imports (`@hyperswitch/core/*`, `zod`, …) are external and not
 * checked here.
 *
 * @param {{
 *   rootPath: string,
 *   elements: Record<string, string>,
 *   rules: Record<string, readonly string[]>,
 *   policies?: readonly object[],
 * }} options
 *   `rootPath`: the package directory (`import.meta.dirname`).
 *   `elements`: element type → folder, relative to `rootPath` (`{ loader: "src/loader" }`).
 *   `rules`: element type → the other element types it may import.
 *   `policies`: extra `boundaries/dependencies` policies, for narrow exceptions.
 */
export function boundaries({ rootPath, elements, rules, policies = [] }) {
  return {
    files: ["**/*.{ts,tsx}"],
    plugins: { boundaries: boundariesPlugin },
    settings: {
      "boundaries/root-path": rootPath,
      "boundaries/elements": Object.entries(elements).map(([type, pattern]) => ({
        type,
        pattern,
        partialMatch: false,
      })),
      "import/resolver": { [importResolver]: {} },
      "boundaries/legacy-warnings": false,
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          checkUnknownLocals: true,
          policies: [
            ...Object.entries(rules).map(([from, to]) => ({
              from: { element: { type: from } },
              allow: { to: { element: { type: [...to] } } },
            })),
            ...policies,
          ],
        },
      ],
    },
  };
}
