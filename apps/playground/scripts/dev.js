// `pnpm dev` for the playground: the mock backend (port 9060) and the Express server with the
// merchant page and API (port 5252). Both stop together.
import { spawn } from "node:child_process";

import { close } from "../server/server.js";

const mock = spawn(process.execPath, ["mock-server/server.js"], { stdio: "inherit" });

const stop = () => {
  mock.kill();
  void close().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
mock.on("exit", (code) => {
  if (code !== null && code !== 0) {
    console.error(`mock-server exited with code ${code}`);
    void close().then(() => process.exit(1));
  }
});
