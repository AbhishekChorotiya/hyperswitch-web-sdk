// Vite config for the example: React, a fixed dev port, and the dev-only merchant route POST /api/payments.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { paymentsPlugin } from "./server/payments-plugin.ts";

export default defineConfig({
  plugins: [react(), paymentsPlugin()],
  // The payment's return URL and the Origin check on /api/payments name this origin, so the port is fixed.
  server: { port: 5173, strictPort: true, host: "localhost" },
});
