import {
  controllerToElementEvents,
  controllerToElementRequests,
  elementToControllerEvents,
  elementToControllerRequests,
  SESSION_VIEW_MAX_BYTES,
} from "./messages/controller-element.js";
import {
  controllerToHostEvents,
  hostToControllerEvents,
  hostToControllerRequests,
} from "./messages/host-controller.js";
// The loader end of the element link is added with elements in M1.
import {
  elementToHostEvents,
  elementToHostRequests,
  hostToElementEvents,
  hostToElementRequests,
} from "./messages/host-element.js";
import type { EventMap, RequestMap } from "./messages/maps.js";
import { createRpcChannel } from "./rpc-channel.js";
import type { RejectedMessage, RpcChannel } from "./rpc-channel.js";

// One factory per end of each link (doc 05 §2). Each link is described once, by what each side
// sends, so both ends always use the same maps. Host links are `NoSensitive`; sibling links (both
// ends on the SDK origin) may carry `Sensitive` data.

type OnReject = ((rejection: RejectedMessage) => void) | undefined;

/** What one side of a link sends: requests the peer answers, and events. */
interface Side {
  readonly requests: RequestMap;
  readonly events: EventMap;
}

/** The channel at the end that receives what `In` sends and sends what `Out` sends. */
type End<In extends Side, Out extends Side, AllowsSensitive extends boolean = false> = RpcChannel<
  In["requests"],
  In["events"],
  Out["requests"],
  Out["events"],
  AllowsSensitive
>;

const hostToController = {
  requests: hostToControllerRequests,
  events: hostToControllerEvents,
} as const;
const controllerToHost = { requests: {}, events: controllerToHostEvents } as const;
const hostToElement = { requests: hostToElementRequests, events: hostToElementEvents } as const;
const elementToHost = { requests: elementToHostRequests, events: elementToHostEvents } as const;
const controllerToElement = {
  requests: controllerToElementRequests,
  events: controllerToElementEvents,
} as const;
const elementToController = {
  requests: elementToControllerRequests,
  events: elementToControllerEvents,
} as const;

/** Opens the end that receives `incoming` and sends `outgoing`. */
function openEnd<In extends Side, Out extends Side, AllowsSensitive extends boolean = false>(
  port: MessagePort,
  name: string,
  { incoming, outgoing }: { incoming: In; outgoing: Out },
  extra: { onReject: OnReject; maxBytesByType?: Readonly<Record<string, number>> },
): End<In, Out, AllowsSensitive> {
  return createRpcChannel<
    In["requests"],
    In["events"],
    Out["requests"],
    Out["events"],
    AllowsSensitive
  >(port, {
    name,
    // This end answers the peer's requests and accepts the peer's events.
    handles: incoming.requests,
    accepts: incoming.events,
    peerHandles: outgoing.requests,
    ...(extra.maxBytesByType && { maxBytesByType: extra.maxBytesByType }),
    ...(extra.onReject && { onReject: extra.onReject }),
  });
}

/** Loader end of the loader ↔ controller link. */
export type ControllerLink = End<typeof controllerToHost, typeof hostToController>;
/** Controller end of the loader ↔ controller link. */
export type HostLink = End<typeof hostToController, typeof controllerToHost>;
/** Element end of the loader ↔ element link. */
export type ElementLink = End<typeof hostToElement, typeof elementToHost>;
/** Controller end of the controller ↔ element sibling link. */
export type ElementSiblingLink = End<typeof elementToController, typeof controllerToElement, true>;
/** Element end of the controller ↔ element sibling link. */
export type ControllerSiblingLink = End<
  typeof controllerToElement,
  typeof elementToController,
  true
>;

export function createControllerLink(port: MessagePort, onReject?: OnReject): ControllerLink {
  return openEnd(
    port,
    "host-controller",
    { incoming: controllerToHost, outgoing: hostToController },
    { onReject },
  );
}

export function createHostLink(port: MessagePort, onReject?: OnReject): HostLink {
  return openEnd(
    port,
    "host-controller",
    { incoming: hostToController, outgoing: controllerToHost },
    { onReject },
  );
}

export function createElementLink(port: MessagePort, onReject?: OnReject): ElementLink {
  return openEnd(
    port,
    "host-element",
    { incoming: hostToElement, outgoing: elementToHost },
    { onReject },
  );
}

export function createElementSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ElementSiblingLink {
  return openEnd<typeof elementToController, typeof controllerToElement, true>(
    port,
    "controller-element",
    { incoming: elementToController, outgoing: controllerToElement },
    { onReject },
  );
}

export function createControllerSiblingLink(
  port: MessagePort,
  onReject?: OnReject,
): ControllerSiblingLink {
  return openEnd<typeof controllerToElement, typeof elementToController, true>(
    port,
    "controller-element",
    { incoming: controllerToElement, outgoing: elementToController },
    { onReject, maxBytesByType: { "session.view": SESSION_VIEW_MAX_BYTES } },
  );
}
