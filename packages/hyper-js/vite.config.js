import { defineLibraryConfig } from "@repo/vite-config";

export default defineLibraryConfig({
  entry: { index: "src/index.ts" },
  // Core is not published, so its few runtime pieces (error classes) are bundled in.
  isBundled: true,
  define: {
    __HS_DEFAULT_SDK_ORIGIN__: JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "https://checkout.hyperswitch.io",
    ),
  },
});
