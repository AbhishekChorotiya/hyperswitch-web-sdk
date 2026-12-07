import {
  controllerToElement,
  elementToController,
  SESSION_VIEW_MAX_BYTES,
} from "./messages/controller-element.js";
import { controllerToHost, hostToController } from "./messages/host-controller.js";
import { elementToHost, hostToElement } from "./messages/host-element.js";
import { createRpcChannel } from "./rpc-channel.js";
import type { RejectedMessage, RpcChannel } from "./rpc-channel.js";

// One factory per end of each link (doc 05 §2), so both ends always use the same message maps.
// Host links are `NoSensitive`; sibling links (both ends on the SDK origin) may carry `Sensitive`.

type OnReject = (rejection: RejectedMessage) => void;

/** Loader end of the loader ↔ controller link. */
export type ControllerLink = RpcChannel<typeof controllerToHost, typeof hostToController>;
/** Controller end of the loader ↔ controller link. */
export type HostLink = RpcChannel<typeof hostToController, typeof controllerToHost>;
/** Element end of the loader ↔ element link. The loader end comes with elements in M1. */
type ElementHostLink = RpcChannel<typeof hostToElement, typeof elementToHost>;
/** Controller end of the controller ↔ element sibling link. */
export type ElementSiblingLink = RpcChannel<
  typeof elementToController,
  typeof controllerToElement,
  true
>;
/** Element end of the controller ↔ element sibling link. */
type ControllerSiblingLink = RpcChannel<
  typeof controllerToElement,
  typeof elementToController,
  true
>;

export function createControllerLink(port: MessagePort, onReject?: OnReject): ControllerLink {
  return createRpcChannel(port, {
    name: "host-controller",
    incoming: controllerToHost,
    outgoing: hostToController,
    ...(onReject && { onReject }),
  });
}

export function createHostLink(port: MessagePort, onReject?: OnReject): HostLink {
  return createRpcChannel(port, {
    name: "host-controller",
    incoming: hostToController,
    outgoing: controllerToHost,
    ...(onReject && { onReject }),
  });
}

export function createElementHostLink(port: MessagePort, onReject?: OnReject): ElementHostLink {
  return createRpcChannel(port, {
    name: "host-element",
    incoming: hostToElement,
    outgoing: elementToHost,
    ...(onReject && { onReject }),
  });
}

export function createElementSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ElementSiblingLink {
  return createRpcChannel(port, {
    name: "controller-element",
    incoming: elementToController,
    outgoing: controllerToElement,
    ...(onReject && { onReject }),
  });
}

export function createControllerSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ControllerSiblingLink {
  return createRpcChannel(port, {
    name: "controller-element",
    incoming: controllerToElement,
    outgoing: elementToController,
    maxBytesByType: { "session.view": SESSION_VIEW_MAX_BYTES },
    ...(onReject && { onReject }),
  });
}
