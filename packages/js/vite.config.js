// Vite build config for @openpurchase/js; injects the default SDK origin constant.
import { defineLibraryConfig } from "@repo/vite-config";

export default defineLibraryConfig({
  entry: { index: "src/index.ts" },
  define: {
    __OP_DEFAULT_SDK_ORIGIN__: JSON.stringify(
      process.env.OP_SDK_ORIGIN ?? "https://checkout.hyperswitch.io",
    ),
  },
});
