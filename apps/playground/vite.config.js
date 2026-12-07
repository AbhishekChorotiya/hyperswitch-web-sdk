import { defineConfig } from "vite";

// The playground is the merchant page, on a different origin from the SDK on purpose (doc 20 §1).
// `server/server.ts` (Express) serves it together with the merchant API.
export default defineConfig({
  define: {
    "import.meta.env.VITE_HS_SDK_ORIGIN": JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "http://localhost:9050",
    ),
  },
});
