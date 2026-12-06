import { defineConfig } from "vite";

// The playground is the merchant page, on a different origin from the SDK on purpose (doc 20 §1).
export default defineConfig({
  server: { port: 5252, strictPort: true },
  preview: { port: 5252, strictPort: true },
  define: {
    "import.meta.env.VITE_HS_SDK_ORIGIN": JSON.stringify(
      process.env.HS_SDK_ORIGIN ?? "http://localhost:9050",
    ),
  },
});
