import { defineConfig } from "vite";

import hyperJsPkg from "@hyperswitch/hyper-js/package.json" with { type: "json" };

// The playground is the merchant page, on a different origin from the SDK on purpose (doc 20 §1).
// `server/server.ts` (Express) serves it together with the merchant API.
export default defineConfig({
  define: {
    "import.meta.env.VITE_HS_SDK_ORIGIN": JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "http://localhost:9050",
    ),
    // The local SDK build serves dist/v<version>/; same source as apps/sdk/build-config.js.
    "import.meta.env.VITE_HS_SDK_VERSION": JSON.stringify(hyperJsPkg.version),
  },
});
