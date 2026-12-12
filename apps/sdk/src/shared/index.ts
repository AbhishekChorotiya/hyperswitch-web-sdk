// Barrel: re-exports the shared origin check and protocol helpers used across apps/sdk.
export { isAllowedApiOrigin } from "./api-origin.js";
export {
  type FrameBootParams,
  type FrameElementOptions,
  parseBootParams,
  parseElementOptions,
  toFrameUrl,
} from "./protocol/boot-params.js";
export { PROTOCOL_VERSION } from "./protocol/envelope.js";
export {
  acceptHostLink,
  acceptSiblingLinks,
  connectFrame,
  connectToController,
  HandshakeError,
} from "./protocol/handshake.js";
export { type ForeignRejection, listenToForeignWindow } from "./protocol/foreign-window.js";
export {
  createControllerLink,
  createControllerSiblingLink,
  createElementHostLink,
  createElementSiblingLink,
  createHostElementLink,
  createHostLink,
  type ElementSiblingLink,
} from "./protocol/links.js";
export { type RejectedMessage, RpcError } from "./protocol/rpc-channel.js";
export { randomHex } from "./random-hex.js";
