// Lints root-level config files; each package under apps/, packages/ and examples/ has its own eslint.config.js.
import { createConfig } from "@repo/eslint-config";

export default [
  { ignores: ["apps/**", "packages/**", "examples/**", "docs/**", "core/**"] },
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
];
