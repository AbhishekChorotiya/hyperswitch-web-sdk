// Element frame stub (M0): links to the controller and reports ready; rendering comes in M1.
import {
  acceptHostLink,
  connectToController,
  createControllerSiblingLink,
  createElementHostLink,
  parseBootParams,
} from "../shared/index.js";

const boot = parseBootParams(location.hash);

if (boot?.runtime === "element") {
  void Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]).then(([hostPort, controllerPort]) => {
    const host = createElementHostLink(hostPort);
    const controller = createControllerSiblingLink(controllerPort);

    const stopWaiting = controller.on("session.view", () => {
      stopWaiting();
      host.emit("element.ready", {});
    });
  });
}
