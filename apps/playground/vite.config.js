import { defineConfig } from "vite";

// The playground is the merchant page, on a different origin from the SDK on purpose (doc 20 §1).
export default defineConfig({
  server: { port: 5252, strictPort: true },
  preview: { port: 5252, strictPort: true },
  define: {
    "import.meta.env.VITE_HS_SDK_ORIGIN": JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "http://localhost:9050",
    ),
    // The mock backend (mock-server/); empty uses the key environment's default API origin.
    "import.meta.env.VITE_HS_API_BASE_URL": JSON.stringify(
      process.env.HS_API_BASE_URL ?? "http://localhost:9060",
    ),
  },
});
