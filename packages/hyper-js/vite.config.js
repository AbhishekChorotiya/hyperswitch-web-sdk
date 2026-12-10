// Vite build config for @hyperswitch/hyper-js; injects the default SDK origin constant.
import { defineLibraryConfig } from "@repo/vite-config";

export default defineLibraryConfig({
  entry: { index: "src/index.ts" },
  define: {
    __HS_DEFAULT_SDK_ORIGIN__: JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "https://checkout.hyperswitch.io",
    ),
  },
});
