import * as z from "zod/mini";

import { randomHex } from "../random-hex.js";
import type { FrameBootParams } from "./boot-params.js";
import { PROTOCOL_VERSION } from "./envelope.js";

// The two handshakes that hand out a `MessagePort` (doc 05 §4). After a handshake, all traffic
// uses the port and goes through `createRpcChannel`.
//   host link     loader → frame:       frame.hello, frame.init (+ port)
//   sibling link  element → controller: link.hello (+ port), link.ready

/** Time the peer has to answer: after the iframe `load` event (host link) or overall (sibling). */
const HANDSHAKE_TIMEOUT_MS = 10_000;
/** Upper bound for the host link when `load` never fires (blocked or stalled frame request). */
const FRAME_LOAD_TIMEOUT_MS = 30_000;
const RETRY_INITIAL_MS = 50;
const RETRY_MAX_MS = 1000;

const version = z.literal(PROTOCOL_VERSION);
const frameHello = z.object({
  protocol: version,
  type: z.literal("frame.hello"),
  frameId: z.string(),
  bootNonce: z.string(),
});
const frameInit = z.object({
  protocol: version,
  type: z.literal("frame.init"),
  frameId: z.string(),
});
const linkHello = z.object({
  protocol: version,
  type: z.literal("link.hello"),
  frameId: z.string(),
  controllerId: z.string(),
  linkNonce: z.string(),
});
const linkReady = z.object({
  protocol: version,
  type: z.literal("link.ready"),
  linkNonce: z.string(),
});

/** The peer frame did not answer in time. */
export class HandshakeError extends Error {
  override readonly name = "HandshakeError";

  constructor(readonly code: "frame_handshake_timeout" | "sibling_link_timeout") {
    super("SDK frame did not respond");
  }
}

/**
 * Loader side of the host link. Waits for the frame's hello, checks who sent it, then hands the
 * frame one end of a new `MessageChannel`. Resolves with the loader's end.
 *
 * SECURITY: the hello is accepted only from this iframe's window (`source`), on the SDK origin,
 * with the frame id and nonce this loader generated (doc 05 §4.1). The port goes only to the
 * SDK origin (`targetOrigin`), so a document the host navigated in cannot receive it.
 */
export function connectFrame(
  iframe: HTMLIFrameElement,
  {
    sdkOrigin,
    boot,
    signal,
  }: { sdkOrigin: string; boot: FrameBootParams; signal: AbortSignal | undefined },
): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    const startTimer = (ms: number): ReturnType<typeof setTimeout> =>
      setTimeout(() => {
        cleanup();
        reject(new HandshakeError("frame_handshake_timeout"));
      }, ms);
    let timer = startTimer(FRAME_LOAD_TIMEOUT_MS);

    const cleanup = (): void => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
      signal?.removeEventListener("abort", onAbort);
    };
    const onLoad = (): void => {
      clearTimeout(timer);
      timer = startTimer(HANDSHAKE_TIMEOUT_MS);
    };
    const onAbort = (): void => {
      cleanup();
      // Like fetch: an aborted call rejects with the signal's reason.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      reject(signal?.reason);
    };
    const onMessage = (event: MessageEvent): void => {
      const target = iframe.contentWindow;
      if (event.origin !== sdkOrigin || target === null || event.source !== target) return;
      const hello = frameHello.safeParse(event.data);
      if (
        !hello.success ||
        hello.data.frameId !== boot.frameId ||
        hello.data.bootNonce !== boot.bootNonce
      ) {
        return;
      }
      cleanup();
      const { port1, port2 } = new MessageChannel();
      target.postMessage(
        { protocol: PROTOCOL_VERSION, type: "frame.init", frameId: boot.frameId },
        sdkOrigin,
        [port2],
      );
      resolve(port1);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    window.addEventListener("message", onMessage);
    iframe.addEventListener("load", onLoad);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Frame side of the host link. Says hello to the host origin and resolves with the port from
 * `frame.init`. Rejects if the frame is not embedded by `boot.hostOrigin`.
 *
 * SECURITY: `frame.init` is accepted only from the parent window on the host origin. After that
 * the frame ignores window messages from the host; all traffic uses the port (doc 05 §4.1).
 */
export function acceptHostLink(boot: FrameBootParams): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    // Where the browser exposes it, the real embedder origin must match the claimed one.
    // Firefox has no `ancestorOrigins`; the origin check on `frame.init` still applies there.
    const { ancestorOrigins } = location as { ancestorOrigins?: DOMStringList };
    const embedderOrigin = ancestorOrigins?.[0];
    if (
      window.parent === window ||
      (embedderOrigin !== undefined && embedderOrigin !== boot.hostOrigin)
    ) {
      reject(new Error("security.host_origin_mismatch"));
      return;
    }

    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== boot.hostOrigin || event.source !== window.parent) return;
      const init = frameInit.safeParse(event.data);
      const port = event.ports[0];
      if (!init.success || init.data.frameId !== boot.frameId || port === undefined) return;
      window.removeEventListener("message", onMessage);
      resolve(port);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage(
      {
        protocol: PROTOCOL_VERSION,
        type: "frame.hello",
        frameId: boot.frameId,
        bootNonce: boot.bootNonce,
      },
      boot.hostOrigin,
    );
  });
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
      reject(new HandshakeError("sibling_link_timeout"));
    }, HANDSHAKE_TIMEOUT_MS);

    const sayHello = (): void => {
      const { port1, port2 } = new MessageChannel();
      attempts.push(port1);
      port1.onmessage = (event: MessageEvent) => {
        const ready = linkReady.safeParse(event.data);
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
 * Returns `forget(frameId)`, for a frame that is gone, and `stop()`.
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
): { forget: (frameId: string) => void; stop: () => void } {
  const nonceByFrame = new Map<string, string>();

  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== sdkOrigin) return;
    const hello = linkHello.safeParse(event.data);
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
  return {
    forget: (frameId) => nonceByFrame.delete(frameId),
    stop: () => {
      window.removeEventListener("message", onMessage);
    },
  };
}
