import type { NoSensitive } from "@hyperswitch/core/lib";
import { IntegrationError, isHyperError } from "@hyperswitch/core/public";
import type { IntegrationErrorCode } from "@hyperswitch/core/public";
import type * as z from "zod/mini";

import {
  envelopeSchema,
  errorPayloadSchema,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
} from "./envelope.js";
import type { Envelope, ErrorPayload } from "./envelope.js";
import type { Messages, RequestMap } from "./messages/maps.js";

/** Why an inbound message was dropped. Reported as `security.message_rejected` (doc 08). */
export interface RejectedMessage {
  readonly channel: string;
  readonly type: string;
  readonly reason: "envelope" | "unknown_type" | "schema" | "too_large" | "unexpected_reply";
}

interface RpcChannelOptions {
  /** Channel name for diagnostics, for example `host-controller`. */
  readonly name: string;
  /** What the peer sends: requests this side answers, and events it accepts. */
  readonly incoming: Messages;
  /** What this side sends; its response schemas check the peer's answers. */
  readonly outgoing: Messages;
  /** Higher size limits for specific inbound types, for example `session.view` (doc 05 §5). */
  readonly maxBytesByType?: Readonly<Record<string, number>>;
  readonly onReject?: ((rejection: RejectedMessage) => void) | undefined;
}

type Input<S> = S extends z.ZodMiniType ? z.input<S> : never;
type Output<S> = S extends z.ZodMiniType ? z.output<S> : never;

/**
 * Outgoing payload type. Host links (`AllowsSensitive = false`) reject `Sensitive` values at
 * compile time; sibling links, where both ends are on the SDK origin, accept them (doc 05 §2).
 */
type Payload<P, AllowsSensitive extends boolean> = AllowsSensitive extends true
  ? P
  : NoSensitive<P>;

/** Handler for an incoming request. Its result is sent back; a thrown error becomes an `ErrorPayload`. */
type RequestHandler<Spec extends RequestMap[string]> = (
  payload: Output<Spec["request"]>,
) => Promise<Input<Spec["response"]>> | Input<Spec["response"]>;

/** Typed request/response + events over one `MessagePort` (doc 05 §5). */
export interface RpcChannel<
  In extends Messages,
  Out extends Messages,
  AllowsSensitive extends boolean = false,
> {
  request<T extends keyof Out["requests"] & string>(
    type: T,
    payload: Payload<Input<Out["requests"][T]["request"]>, AllowsSensitive>,
    options?: { signal?: AbortSignal | undefined; timeoutMs?: number },
  ): Promise<Output<Out["requests"][T]["response"]>>;
  emit<T extends keyof Out["events"] & string>(
    type: T,
    payload: Payload<Input<Out["events"][T]>, AllowsSensitive>,
  ): void;
  handle<T extends keyof In["requests"] & string>(
    type: T,
    handler: RequestHandler<In["requests"][T]>,
  ): void;
  on<T extends keyof In["events"] & string>(
    type: T,
    listener: (payload: Output<In["events"][T]>) => void,
  ): () => void;
  close(): void;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Raised by `request()` for transport failures (`rpc_timeout`, `rpc_closed`,
 * `rpc_invalid_response`) and for remote errors other than `IntegrationError`.
 */
export class RpcError extends Error {
  override readonly name = "RpcError";

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Wraps a `MessagePort` that has already been authenticated by a handshake.
 * Every inbound message is checked against the schema registered for its type; anything else is
 * dropped and reported through `onReject` (doc 05 §5).
 *
 * This function sends to the peer that owns the port only. Unless `AllowsSensitive` is set
 * (sibling links), payloads are typed as `NoSensitive`, so card data cannot be passed to the
 * host page by mistake (doc 05 §2).
 */
export function createRpcChannel<
  In extends Messages,
  Out extends Messages,
  AllowsSensitive extends boolean = false,
>(port: MessagePort, options: RpcChannelOptions): RpcChannel<In, Out, AllowsSensitive> {
  const { name, incoming, outgoing, maxBytesByType = {}, onReject } = options;
  const handlers = new Map<string, (payload: unknown) => unknown>();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const pending = new Map<
    number,
    { type: string; resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >();
  let nextId = 1;
  let isClosed = false;

  const report = (type: string, reason: RejectedMessage["reason"]): void => {
    onReject?.({ channel: name, type, reason });
  };

  const post = (envelope: Envelope): void => {
    if (!isClosed) port.postMessage(envelope);
  };

  const handleReply = (envelope: Envelope, replyTo: number): void => {
    const call = pending.get(replyTo);
    if (!call) {
      report(envelope.type, "unexpected_reply");
      return;
    }
    pending.delete(replyTo);

    if (envelope.isError) {
      const failure = errorPayloadSchema.safeParse(envelope.payload);
      if (!failure.success) report(envelope.type, "schema");
      call.reject(
        failure.success
          ? toError(failure.data)
          : new RpcError("rpc_invalid_response", `Invalid error for ${call.type}`),
      );
      return;
    }
    const response = lookup(outgoing.requests, call.type)?.response.safeParse(envelope.payload);
    if (!response?.success) {
      report(envelope.type, "schema");
      call.reject(new RpcError("rpc_invalid_response", `Invalid response to ${call.type}`));
      return;
    }
    call.resolve(response.data);
  };

  const handleRequest = (envelope: Envelope, spec: RequestMap[string]): void => {
    const handler = handlers.get(envelope.type);
    if (!handler) {
      post(
        replyError(envelope, {
          error: { code: "unsupported", message: `No handler for ${envelope.type}` },
        }),
      );
      return;
    }
    const parsed = spec.request.safeParse(envelope.payload);
    if (!parsed.success) {
      report(envelope.type, "schema");
      post(
        replyError(envelope, {
          error: { code: "invalid_request", message: `Invalid ${envelope.type}` },
        }),
      );
      return;
    }
    Promise.resolve()
      .then(() => handler(parsed.data))
      .then(
        (result) => {
          post(reply(envelope, result));
        },
        (error: unknown) => {
          post(replyError(envelope, toErrorPayload(error)));
        },
      );
  };

  const handleEvent = (envelope: Envelope, schema: z.ZodMiniType): void => {
    const parsed = schema.safeParse(envelope.payload);
    if (!parsed.success) {
      report(envelope.type, "schema");
      return;
    }
    for (const listener of listeners.get(envelope.type) ?? []) listener(parsed.data);
  };

  const onMessage = (event: MessageEvent): void => {
    const type = typeOf(event.data);
    if (isTooLarge(event.data, lookup(maxBytesByType, type) ?? MAX_MESSAGE_BYTES)) {
      report(type, "too_large");
      return;
    }
    const envelope = envelopeSchema.safeParse(event.data);
    if (!envelope.success) {
      report("", "envelope");
      return;
    }
    const message = envelope.data as Envelope;
    if (message.replyTo !== undefined) {
      handleReply(message, message.replyTo);
      return;
    }
    const spec = lookup(incoming.requests, message.type);
    const schema = lookup(incoming.events, message.type);
    if (spec) handleRequest(message, spec);
    else if (schema) handleEvent(message, schema);
    else report(message.type, "unknown_type");
  };

  port.addEventListener("message", onMessage);
  port.start();

  return {
    request(type, payload, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
      return new Promise((resolve, rejectRequest) => {
        if (isClosed) {
          rejectRequest(new RpcError("rpc_closed", `Channel ${name} is closed`));
          return;
        }
        const id = nextId++;
        const timer = setTimeout(() => {
          settle(() => {
            rejectRequest(new RpcError("rpc_timeout", `${type} timed out after ${timeoutMs} ms`));
          });
        }, timeoutMs);
        const onAbort = (): void => {
          settle(() => {
            // Like fetch: an aborted request rejects with the signal's reason.
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            rejectRequest(signal?.reason);
          });
        };
        const settle = (done: () => void): void => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          pending.delete(id);
          done();
        };
        if (signal?.aborted) {
          onAbort();
          return;
        }
        signal?.addEventListener("abort", onAbort, { once: true });
        pending.set(id, {
          type,
          resolve: (value) => {
            settle(() => {
              resolve(value as Output<Out["requests"][typeof type]["response"]>);
            });
          },
          reject: (error) => {
            settle(() => {
              rejectRequest(error);
            });
          },
        });
        post({ protocol: PROTOCOL_VERSION, type, id, payload });
      });
    },
    emit(type, payload) {
      post({ protocol: PROTOCOL_VERSION, type, id: nextId++, payload });
    },
    handle(type, handler) {
      handlers.set(type, handler as (payload: unknown) => unknown);
    },
    on(type, listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener as (payload: unknown) => void);
      listeners.set(type, set);
      return () => set.delete(listener as (payload: unknown) => void);
    },
    close() {
      if (isClosed) return;
      isClosed = true;
      port.removeEventListener("message", onMessage);
      port.close();
      for (const call of pending.values())
        call.reject(new RpcError("rpc_closed", `Channel ${name} closed`));
      pending.clear();
      handlers.clear();
      listeners.clear();
    },
  };

  function reply(request: Envelope, payload: unknown): Envelope {
    return {
      protocol: PROTOCOL_VERSION,
      type: request.type,
      id: nextId++,
      replyTo: request.id,
      payload,
    };
  }

  function replyError(request: Envelope, payload: ErrorPayload): Envelope {
    return { ...reply(request, payload), isError: true };
  }
}

/** Own-property lookup, so message types such as `constructor` never match `Object.prototype`. */
function lookup<V>(map: Readonly<Record<string, V>>, key: string): V | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function toErrorPayload(error: unknown): ErrorPayload {
  if (error instanceof IntegrationError) {
    return { error: { code: error.code, message: error.message, name: error.name } };
  }
  if (isHyperError(error)) {
    // A HyperError is customer-safe by construction (doc 14 §1).
    return {
      error: { code: error.code, message: error.message, name: "HyperError", hyperError: error },
    };
  }
  // SECURITY: unexpected errors may contain anything; only a fixed message crosses the boundary.
  return { error: { code: "internal_error", message: "Internal error" } };
}

/** Rebuilds a remote failure: `IntegrationError`, a plain `HyperError`, or `RpcError`. */
function toError({ error }: ErrorPayload): unknown {
  if (error.name === "IntegrationError") {
    return new IntegrationError(error.code as IntegrationErrorCode, error.message);
  }
  if (error.name === "HyperError" && isHyperError(error.hyperError)) return error.hyperError;
  return new RpcError(error.code, error.message);
}

/** The `type` of an unvalidated message, for size limits and diagnostics only. */
function typeOf(data: unknown): string {
  if (typeof data !== "object" || data === null || !Object.hasOwn(data, "type")) return "";
  const { type } = data as { type: unknown };
  return typeof type === "string" ? type.slice(0, 64) : "";
}

function isTooLarge(data: unknown, maxBytes: number): boolean {
  // Structured clone has no size API; the JSON length is a close, cheap upper-bound proxy.
  try {
    // `JSON.stringify(undefined)` is `undefined`, although typed as a string.
    return ((JSON.stringify(data) as string | undefined) ?? "").length > maxBytes;
  } catch {
    return true;
  }
}
