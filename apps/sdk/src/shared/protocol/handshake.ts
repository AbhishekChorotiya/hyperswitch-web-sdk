import * as z from "zod/mini";

import type { FrameBootParams } from "./boot-params.js";
import { PROTOCOL_VERSION } from "./envelope.js";

/** Time a frame has to say hello after its iframe `load` event (doc 05 §4.1). */
const HANDSHAKE_TIMEOUT_MS = 10_000;

const helloSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  type: z.literal("frame.hello"),
  frameId: z.string(),
  bootNonce: z.string(),
});

const initSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  type: z.literal("frame.init"),
  frameId: z.string(),
});

/** The handshake did not complete. */
class HandshakeError extends Error {
  override readonly name = "HandshakeError";

  readonly code = "frame_handshake_timeout";

  constructor() {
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
  { sdkOrigin, boot, signal }: { sdkOrigin: string; boot: FrameBootParams; signal?: AbortSignal },
): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = (): void => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.removeEventListener("load", onLoad);
      signal?.removeEventListener("abort", onAbort);
    };
    const onLoad = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        cleanup();
        reject(new HandshakeError());
      }, HANDSHAKE_TIMEOUT_MS);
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
      const hello = helloSchema.safeParse(event.data);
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
      const init = initSchema.safeParse(event.data);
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
