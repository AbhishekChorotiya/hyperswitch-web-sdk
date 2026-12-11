// ESLint config for @openpurchase/js, extending the shared repo config.
import { createConfig } from "@repo/eslint-config";

export default createConfig({ tsconfigRootDir: import.meta.dirname });
