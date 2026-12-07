import { defineConfig } from "vite";

import { merchantApi } from "./server/merchant-api.js";

const mockUrl = process.env.HS_API_BASE_URL ?? "http://localhost:9060";

// The playground is the merchant page, on a different origin from the SDK on purpose (doc 20 §1).
// Its merchant server (`/api/*`) creates payments on the mock backend or on the sandbox.
export default defineConfig({
  server: { port: 5252, strictPort: true },
  preview: { port: 5252, strictPort: true },
  plugins: [merchantApi({ mockUrl, envFile: new URL(".env", import.meta.url) })],
  define: {
    "import.meta.env.VITE_HS_SDK_ORIGIN": JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "http://localhost:9050",
    ),
  },
});
