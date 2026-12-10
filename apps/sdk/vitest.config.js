// Vitest config for apps/sdk: tests run in plain Node, no DOM.
import { defineConfig } from "vite";

import { sdkDefines } from "./build-config.js";

// The code under test is DOM-free, and `MessageChannel` is a Node global.
export default defineConfig({ define: sdkDefines("development") });
