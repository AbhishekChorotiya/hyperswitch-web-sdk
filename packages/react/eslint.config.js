// ESLint config for @openpurchase/react: shared rules, React hooks rules and the SSR-safety bans (doc 27 §8).
import { createConfig } from "@repo/eslint-config";
import reactHooks from "eslint-plugin-react-hooks";

const ssrGlobals = ["window", "document", "navigator"].map((name) => ({
  name,
  message: "Bindings render on the server too: use a ref'd element, not a global (doc 27 §8).",
}));

export default [
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-globals": ["error", ...ssrGlobals],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react-dom", "react-dom/*"],
              message: "The bindings never import react-dom (it is not a peer dependency).",
            },
          ],
        },
      ],
      // React components are PascalCase functions.
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "default", format: ["camelCase"], leadingUnderscore: "forbid" },
        { selector: "import", format: null },
        { selector: "typeLike", format: ["PascalCase"] },
        { selector: "function", format: ["camelCase", "PascalCase"] },
        {
          selector: "variable",
          modifiers: ["const"],
          format: ["camelCase", "PascalCase", "UPPER_CASE"],
        },
        {
          selector: "variable",
          types: ["boolean"],
          format: ["PascalCase"],
          prefix: ["is", "has", "can", "should", "did", "will"],
        },
        { selector: ["objectLiteralProperty", "typeProperty"], format: null },
      ],
    },
  },
  {
    // Tests and fakes may read globals to assert on them, and use `react-dom` for hydration.
    files: ["src/**/*.test.{ts,tsx}", "src/test-utils/**"],
    rules: { "no-restricted-globals": "off", "no-restricted-imports": "off" },
  },
];
