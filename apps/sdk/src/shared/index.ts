// Barrel: re-exports the shared origin check and protocol helpers used across apps/sdk.
export { isAllowedApiOrigin } from "./api-origin.js";
export { frameUrlRejection } from "./frame-url.js";
export {
  type FrameBootParams,
  type FrameElementOptions,
  parseBootParams,
  parseElementOptions,
  toFrameUrl,
} from "./protocol/boot-params.js";
export { PROTOCOL_VERSION } from "./protocol/envelope.js";
export { canonicalLocales, matchLocale, SUPPORTED_UI_LOCALES } from "./protocol/locale.js";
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
  createControllerOverlayLink,
  createControllerSiblingLink,
  createElementHostLink,
  createElementSiblingLink,
  createHostElementLink,
  createHostLink,
  createHostOverlayLink,
  createOverlayControllerLink,
  createOverlayHostLink,
  type ElementSiblingLink,
  type OverlaySiblingLink,
} from "./protocol/links.js";
export {
  BACKEND_MESSAGE_MAX_BYTES,
  backendWireMessageSchema,
  THREE_DS_METHOD_MESSAGE_MAX_BYTES,
  threeDsMethodMessageSchema,
} from "./protocol/messages/backend-redirect.js";
export { type RejectedMessage, RpcError } from "./protocol/rpc-channel.js";
export {
  type AppliedAreas,
  capWarnings,
  createDeferred,
  createPresentationApplier,
  waitForFirstPresentation,
} from "./frame/presentation-apply.js";
export { randomHex } from "./random-hex.js";
