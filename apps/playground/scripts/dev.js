// `pnpm dev` for the playground: the mock backend (port 9060) and the merchant page (port 5252).
// Both stop together.
import { spawn } from "node:child_process";

import { createServer } from "vite";

const mock = spawn(process.execPath, ["mock-server/server.js"], { stdio: "inherit" });
const server = await createServer({ configFile: "vite.config.js" });
await server.listen();
server.printUrls();

const stop = () => {
  mock.kill();
  void server.close().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
mock.on("exit", (code) => {
  if (code !== null && code !== 0) {
    console.error(`mock-server exited with code ${code}`);
    void server.close().then(() => process.exit(1));
  }
});
