// Lints root-level config files; each package under apps/ and packages/ has its own eslint.config.js.
import { createConfig } from "@repo/eslint-config";

export default [
  { ignores: ["apps/**", "packages/**", "docs/**", "core/**"] },
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
];
