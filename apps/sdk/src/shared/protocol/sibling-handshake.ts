import * as z from "zod/mini";

import type { FrameBootParams } from "./boot-params.js";
import { randomHex } from "./boot-params.js";
import { PROTOCOL_VERSION } from "./envelope.js";

const linkHelloSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  type: z.literal("link.hello"),
  frameId: z.string(),
  controllerId: z.string(),
  linkNonce: z.string(),
});

const linkReadySchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  type: z.literal("link.ready"),
  linkNonce: z.string(),
});

const RETRY_INITIAL_MS = 50;
const RETRY_MAX_MS = 1000;
const LINK_TIMEOUT_MS = 10_000;

/** A sibling frame could not reach its controller in time (doc 05 §4.2). */
class SiblingLinkError extends Error {
  override readonly name = "SiblingLinkError";
  readonly code = "sibling_link_timeout";

  constructor() {
    super("SDK controller did not respond");
  }
}

/**
 * Element/overlay side of the sibling link: opens a `MessageChannel` to the controller frame
 * of the same session and resolves with this frame's end once the controller confirms.
 *
 * The controller may still be booting, so the hello is repeated with backoff (50 ms → 1 s, up to
 * 10 s). All attempts share one `linkNonce`; the first port the controller answers on wins.
 *
 * SECURITY: the port is posted with `targetOrigin = sdkOrigin`, so the browser delivers it only
 * to a document on the SDK origin, even if the host page renamed or replaced frames (doc 05 §2).
 */
export function connectToController(
  boot: FrameBootParams,
  { sdkOrigin }: { sdkOrigin: string },
): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    const linkNonce = randomHex(16);
    const attempts: MessagePort[] = [];
    let delay = RETRY_INITIAL_MS;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const stop = (winner?: MessagePort): void => {
      clearTimeout(deadline);
      clearTimeout(retryTimer);
      for (const port of attempts) {
        port.onmessage = null;
        if (port !== winner) port.close();
      }
    };
    const deadline = setTimeout(() => {
      stop();
      reject(new SiblingLinkError());
    }, LINK_TIMEOUT_MS);

    const sayHello = (): void => {
      const { port1, port2 } = new MessageChannel();
      attempts.push(port1);
      port1.onmessage = (event: MessageEvent) => {
        const ready = linkReadySchema.safeParse(event.data);
        if (!ready.success || ready.data.linkNonce !== linkNonce) return;
        stop(port1);
        resolve(port1);
      };
      // Named child frames are reachable through a cross-origin parent (HTML WindowProxy rules).
      const siblings = window.parent as unknown as Record<string, Window | undefined>;
      siblings[`hs-ctl-${boot.controllerId}`]?.postMessage(
        {
          protocol: PROTOCOL_VERSION,
          type: "link.hello",
          frameId: boot.frameId,
          controllerId: boot.controllerId,
          linkNonce,
        },
        sdkOrigin,
        [port2],
      );
      retryTimer = setTimeout(sayHello, delay);
      delay = Math.min(delay * 2, RETRY_MAX_MS);
    };
    sayHello();
  });
}

/**
 * Controller side of the sibling link. Calls `onLink` for every sibling that says hello with
 * this controller's id and a frame id the loader announced through `frame.expect`.
 * Returns a function that stops listening.
 *
 * A repeated hello with the same nonce is a retry and is ignored. A new nonce for a known frame
 * id means that frame reloaded, so it is linked again and the caller replaces the old link.
 *
 * SECURITY: accepted only from the SDK origin, for this controller, and for announced frames
 * (doc 05 §2).
 */
export function acceptSiblingLinks(
  boot: FrameBootParams,
  {
    sdkOrigin,
    isExpected,
    onLink,
  }: {
    sdkOrigin: string;
    isExpected: (frameId: string) => boolean;
    onLink: (link: { frameId: string; port: MessagePort }) => void;
  },
): () => void {
  const nonceByFrame = new Map<string, string>();

  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== sdkOrigin) return;
    const hello = linkHelloSchema.safeParse(event.data);
    const port = event.ports[0];
    if (!hello.success || port === undefined) return;
    const { frameId, controllerId, linkNonce } = hello.data;
    if (
      controllerId !== boot.controllerId ||
      !isExpected(frameId) ||
      nonceByFrame.get(frameId) === linkNonce
    ) {
      port.close();
      return;
    }
    nonceByFrame.set(frameId, linkNonce);
    port.postMessage({ protocol: PROTOCOL_VERSION, type: "link.ready", linkNonce });
    onLink({ frameId, port });
  };

  window.addEventListener("message", onMessage);
  return () => {
    window.removeEventListener("message", onMessage);
  };
}
