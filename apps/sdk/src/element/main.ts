// Element frame stub (M0): links to the controller and reports ready; rendering comes in M1.
import {
  acceptHostLink,
  connectToController,
  createControllerSiblingLink,
  createElementHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";

const boot = parseBootParams(location.hash);

if (boot?.runtime === "element") void startElement(boot);

async function startElement(boot: FrameBootParams): Promise<void> {
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createElementHostLink(hostPort);
  const controller = createControllerSiblingLink(controllerPort);

  const stopWaiting = controller.on("session.view", () => {
    stopWaiting();
    host.emit("element.ready", {});
  });
}
