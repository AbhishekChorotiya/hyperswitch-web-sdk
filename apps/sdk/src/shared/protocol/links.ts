// Factory functions that pair each link's two ends to the same message schemas.
import {
  controllerToElement,
  elementToController,
  SESSION_VIEW_MAX_BYTES,
} from "./messages/controller-element.js";
import { controllerToHost, hostToController } from "./messages/host-controller.js";
import { elementToHost, hostToElement } from "./messages/host-element.js";
import { createRpcChannel, type RejectedMessage, type RpcChannel } from "./rpc-channel.js";

// Host links are NoSensitive; sibling links (both ends on the SDK origin) may carry Sensitive.

type OnReject = (rejection: RejectedMessage) => void;

export type ElementSiblingLink = RpcChannel<
  typeof elementToController,
  typeof controllerToElement,
  true
>;

export function createControllerLink(port: MessagePort, onReject?: OnReject) {
  return createRpcChannel<typeof controllerToHost, typeof hostToController>(port, {
    name: "host-controller",
    incoming: controllerToHost,
    outgoing: hostToController,
    onReject,
  });
}

export function createHostLink(port: MessagePort, onReject?: OnReject) {
  return createRpcChannel<typeof hostToController, typeof controllerToHost>(port, {
    name: "host-controller",
    incoming: hostToController,
    outgoing: controllerToHost,
    onReject,
  });
}

// The loader's end of the link to an element frame; `createElementHostLink` is the frame's end.
export function createHostElementLink(port: MessagePort, onReject?: OnReject) {
  return createRpcChannel<typeof elementToHost, typeof hostToElement>(port, {
    name: "host-element",
    incoming: elementToHost,
    outgoing: hostToElement,
    onReject,
  });
}

export function createElementHostLink(port: MessagePort, onReject?: OnReject) {
  return createRpcChannel<typeof hostToElement, typeof elementToHost>(port, {
    name: "host-element",
    incoming: hostToElement,
    outgoing: elementToHost,
    onReject,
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
    onReject,
  });
}

export function createControllerSiblingLink(port: MessagePort, onReject?: OnReject) {
  return createRpcChannel<typeof controllerToElement, typeof elementToController, true>(port, {
    name: "controller-element",
    incoming: controllerToElement,
    outgoing: elementToController,
    maxBytesByType: { "session.view": SESSION_VIEW_MAX_BYTES },
    onReject,
  });
}
