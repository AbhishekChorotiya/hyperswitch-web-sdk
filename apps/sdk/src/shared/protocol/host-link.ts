import { createRpcChannel } from "./rpc-channel.js";
import type { RejectedMessage, RpcChannel } from "./rpc-channel.js";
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

export function createControllerLink(
  port: MessagePort,
  onReject?: (rejection: RejectedMessage) => void,
): ControllerLink {
  return createRpcChannel(port, {
    name: "host-controller",
    handles: NO_REQUESTS,
    accepts: controllerToHostEvents,
    peerHandles: hostToControllerRequests,
    ...(onReject && { onReject }),
  });
}

export function createHostLink(
  port: MessagePort,
  onReject?: (rejection: RejectedMessage) => void,
): HostLink {
  return createRpcChannel(port, {
    name: "host-controller",
    handles: hostToControllerRequests,
    accepts: hostToControllerEvents,
    peerHandles: NO_REQUESTS,
    ...(onReject && { onReject }),
  });
}
