import { toFrameUrl } from "../../shared/protocol/boot-params.js";
import type { FrameBootParams } from "../../shared/protocol/boot-params.js";
import { PROTOCOL_VERSION } from "../../shared/protocol/envelope.js";
import { connectFrame } from "../../shared/protocol/handshake.js";
import { randomHex } from "../../shared/random-hex.js";

/**
 * Creates the hidden controller iframe for one session and links to it (doc 05 §4.1, §8).
 * Removes the iframe again when the handshake fails.
 */
export async function createControllerFrame(
  signal: AbortSignal | undefined,
): Promise<{ port: MessagePort; remove: () => void }> {
  const controllerId = `ctl_${randomHex(16)}`;
  const boot: FrameBootParams = {
    protocol: PROTOCOL_VERSION,
    runtime: "controller",
    frameId: controllerId,
    controllerId,
    hostOrigin: location.origin,
    bootNonce: randomHex(16),
  };

  const iframe = document.createElement("iframe");
  iframe.name = `hs-ctl-${controllerId}`;
  iframe.title = "Hyperswitch";
  // SECURITY: no top navigation and no popups for the controller; it never renders UI.
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
  iframe.referrerPolicy = "origin";
  iframe.tabIndex = -1;
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
  iframe.src = toFrameUrl(__HS_SDK_ORIGIN__, __HS_VERSION__, boot);

  const connection = connectFrame(iframe, { sdkOrigin: __HS_SDK_ORIGIN__, boot, signal });
  // `initPaymentSession` may run from a `<head>` script, before `<body>` exists; the DOM types
  // say `body` is never null.
  ((document.body as HTMLElement | null) ?? document.documentElement).append(iframe);
  try {
    const port = await connection;
    return {
      port,
      remove: () => {
        iframe.remove();
      },
    };
  } catch (error) {
    iframe.remove();
    throw error;
  }
}
