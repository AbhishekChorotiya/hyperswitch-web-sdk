import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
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
