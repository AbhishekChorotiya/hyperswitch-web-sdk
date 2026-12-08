import { defineConfig } from "vite";

import { sdkDefines } from "./build-config.js";

// Tests run in plain Node (no DOM): the protocol and option parsing under test is DOM-free,
// and `MessageChannel` is a Node global. Development defines, like `pnpm build`.
export default defineConfig({ define: sdkDefines("development") });
