// Creates one element iframe inside the merchant's mount target and links to it.
import type { SecureFieldType } from "@openpurchase/core/public";

import {
  connectFrame,
  type FrameBootParams,
  type FrameElementOptions,
  PROTOCOL_VERSION,
  randomHex,
  toFrameUrl,
} from "../../shared/index.js";

// Height before the element reports its own; avoids a layout jump for a one-line field.
const INITIAL_HEIGHT_PX = 44;

export function newElementFrameId(): string {
  return `el_${randomHex(16)}`;
}

// Each field names what it holds, so a screen reader can tell the iframes apart.
const TITLES: Readonly<Record<SecureFieldType, string>> = {
  card: "Card payment details",
  cardNumber: "Card number",
  cardExpiry: "Card expiry date",
  cardCvc: "Card security code",
  cardholderName: "Name on card",
};

export interface ElementFrame {
  readonly port: MessagePort;
  resize(heightPx: number): void;
  /** Moves keyboard focus into the iframe; the element then focuses its own input. */
  focus(): void;
  remove(): void;
}

export type CreateElementFrame = (options: {
  frameId: string;
  controllerId: string;
  elementType: SecureFieldType;
  options: FrameElementOptions;
  target: Element;
  signal: AbortSignal;
}) => Promise<ElementFrame>;

/** Resolves a selector or element to the node to mount into; undefined when there is none. */
export function findMountTarget(
  target: string | { readonly nodeType: number },
): Element | undefined {
  try {
    const node = typeof target === "string" ? document.querySelector(target) : target;
    return node !== null && node.nodeType === 1 ? (node as Element) : undefined;
  } catch {
    // A malformed selector throws a SyntaxError.
    return undefined;
  }
}

export const createElementFrame: CreateElementFrame = async (options) => {
  const { frameId, controllerId, elementType, target, signal } = options;
  const boot: FrameBootParams = {
    protocol: PROTOCOL_VERSION,
    runtime: "element",
    frameId,
    controllerId,
    hostOrigin: location.origin,
    bootNonce: randomHex(16),
    elementType,
    ...(Object.keys(options.options).length > 0 && { options: options.options }),
  };

  const iframe = document.createElement("iframe");
  iframe.name = `op-el-${frameId}`;
  iframe.title = TITLES[elementType];
  // SECURITY: scripts and its own origin only: no top navigation, no popups, no forms posting out.
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
  iframe.setAttribute("allow", "payment");
  iframe.referrerPolicy = "no-referrer";
  iframe.style.cssText = `display:block;width:100%;border:0;height:${INITIAL_HEIGHT_PX}px`;
  iframe.src = toFrameUrl(__OP_SDK_ORIGIN__, __OP_VERSION__, boot);

  const connection = connectFrame(iframe, { sdkOrigin: __OP_SDK_ORIGIN__, boot, signal });
  target.append(iframe);
  try {
    const port = await connection;
    return {
      port,
      resize: (heightPx) => {
        iframe.style.height = `${heightPx}px`;
      },
      focus: () => {
        iframe.focus();
      },
      remove: () => {
        iframe.remove();
      },
    };
  } catch (error) {
    iframe.remove();
    throw error;
  }
};
