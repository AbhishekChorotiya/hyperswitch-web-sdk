import { parseBootParams } from "../shared/protocol/boot-params.js";
import { acceptHostLink } from "../shared/protocol/handshake.js";
import { createControllerSiblingLink, createElementLink } from "../shared/protocol/links.js";
import { connectToController } from "../shared/protocol/sibling-handshake.js";

// Element frame (doc 02 §3). M0 stub: links to the loader and to the session's controller, and
// reports `element.ready` once the first `session.view` arrives. Rendering comes in M1.
const boot = parseBootParams(location.hash);

if (boot?.runtime === "element") {
  void Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]).then(([hostPort, controllerPort]) => {
    const host = createElementLink(hostPort);
    const controller = createControllerSiblingLink(controllerPort);

    const stopWaiting = controller.on("session.view", () => {
      stopWaiting();
      host.emit("element.ready", {});
    });
  });
}
