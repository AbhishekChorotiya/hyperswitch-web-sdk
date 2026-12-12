// ESLint config for the Next.js example.
import { createConfig } from "@repo/eslint-config";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  { ignores: [".next/", "next-env.d.ts"] },
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    files: ["app/**/*.{ts,tsx}", "lib/**/*.ts", "dev-config.ts", "proxy.ts"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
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
    // Next.js requires default exports from these files.
    files: ["app/**/page.tsx", "app/**/layout.tsx"],
    rules: { "no-restricted-syntax": "off" },
  },
];
