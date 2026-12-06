import {
  controllerToElementEvents,
  controllerToElementRequests,
  elementToControllerEvents,
  elementToControllerRequests,
  SESSION_VIEW_MAX_BYTES,
} from "./messages/controller-element.js";
import type {
  ControllerToElementEvents,
  ControllerToElementRequests,
  ElementToControllerEvents,
  ElementToControllerRequests,
} from "./messages/controller-element.js";
import {
  controllerToHostEvents,
  hostToControllerEvents,
  hostToControllerRequests,
} from "./messages/host-controller.js";
import type {
  ControllerToHostEvents,
  HostToControllerEvents,
  HostToControllerRequests,
} from "./messages/host-controller.js";
// The loader end of the element link (`createElementHostLink`) is added with elements in M1.
import {
  elementToHostRequests,
  hostToElementEvents,
  hostToElementRequests,
} from "./messages/host-element.js";
import type {
  ElementToHostEvents,
  ElementToHostRequests,
  HostToElementEvents,
  HostToElementRequests,
} from "./messages/host-element.js";
import { createRpcChannel } from "./rpc-channel.js";
import type { RejectedMessage, RpcChannel } from "./rpc-channel.js";

// One factory per end of each link (doc 05 §2), so both ends always use the same maps.
// Host links are `NoSensitive`; sibling links (both ends on the SDK origin) may carry
// `Sensitive` data.

type OnReject = ((rejection: RejectedMessage) => void) | undefined;

const NO_REQUESTS = {};

/** Loader end of the loader ↔ controller link. */
export type ControllerLink = RpcChannel<
  typeof NO_REQUESTS,
  ControllerToHostEvents,
  HostToControllerRequests,
  HostToControllerEvents
>;

/** Controller end of the loader ↔ controller link. */
export type HostLink = RpcChannel<
  HostToControllerRequests,
  HostToControllerEvents,
  typeof NO_REQUESTS,
  ControllerToHostEvents
>;

/** Element end of the loader ↔ element link. */
export type ElementLink = RpcChannel<
  HostToElementRequests,
  HostToElementEvents,
  ElementToHostRequests,
  ElementToHostEvents
>;

/** Controller end of the controller ↔ element sibling link. */
export type ElementSiblingLink = RpcChannel<
  ElementToControllerRequests,
  ElementToControllerEvents,
  ControllerToElementRequests,
  ControllerToElementEvents,
  true
>;

/** Element end of the controller ↔ element sibling link. */
export type ControllerSiblingLink = RpcChannel<
  ControllerToElementRequests,
  ControllerToElementEvents,
  ElementToControllerRequests,
  ElementToControllerEvents,
  true
>;

export function createControllerLink(port: MessagePort, onReject?: OnReject): ControllerLink {
  return createRpcChannel(port, {
    name: "host-controller",
    handles: NO_REQUESTS,
    accepts: controllerToHostEvents,
    peerHandles: hostToControllerRequests,
    ...(onReject && { onReject }),
  });
}

export function createHostLink(port: MessagePort, onReject?: OnReject): HostLink {
  return createRpcChannel(port, {
    name: "host-controller",
    handles: hostToControllerRequests,
    accepts: hostToControllerEvents,
    peerHandles: NO_REQUESTS,
    ...(onReject && { onReject }),
  });
}

export function createElementLink(port: MessagePort, onReject?: OnReject): ElementLink {
  return createRpcChannel(port, {
    name: "host-element",
    handles: hostToElementRequests,
    accepts: hostToElementEvents,
    peerHandles: elementToHostRequests,
    ...(onReject && { onReject }),
  });
}

export function createElementSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ElementSiblingLink {
  return createRpcChannel<
    ElementToControllerRequests,
    ElementToControllerEvents,
    ControllerToElementRequests,
    ControllerToElementEvents,
    true
  >(port, {
    name: "controller-element",
    handles: elementToControllerRequests,
    accepts: elementToControllerEvents,
    peerHandles: controllerToElementRequests,
    ...(onReject && { onReject }),
  });
}

export function createControllerSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ControllerSiblingLink {
  return createRpcChannel<
    ControllerToElementRequests,
    ControllerToElementEvents,
    ElementToControllerRequests,
    ElementToControllerEvents,
    true
  >(port, {
    name: "controller-element",
    handles: controllerToElementRequests,
    accepts: controllerToElementEvents,
    peerHandles: elementToControllerRequests,
    maxBytesByType: { "session.view": SESSION_VIEW_MAX_BYTES },
    ...(onReject && { onReject }),
  });
}
