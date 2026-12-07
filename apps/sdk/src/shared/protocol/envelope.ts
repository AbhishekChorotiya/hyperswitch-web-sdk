import * as z from "zod/mini";

/** Major protocol version. Peers with a different major drop each other's messages (doc 05 §5). */
export const PROTOCOL_VERSION = 1;

/** Messages above this size are dropped (doc 05 §5). */
export const MAX_MESSAGE_BYTES = 256 * 1024;

export interface Envelope {
  readonly protocol: typeof PROTOCOL_VERSION;
  readonly type: string;
  /** Per-channel, monotonic. */
  readonly id: number;
  /** Set on responses: the `id` of the request. */
  readonly replyTo?: number;
  /** Set on responses: the request failed and `payload` is an {@link ErrorPayload}. */
  readonly isError?: true;
  readonly flowId?: string;
  readonly payload: unknown;
}

export const envelopeSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  type: z.string().check(z.maxLength(64)),
  id: z.int().check(z.nonnegative()),
  replyTo: z.optional(z.int().check(z.nonnegative())),
  isError: z.optional(z.literal(true)),
  flowId: z.optional(z.string().check(z.maxLength(64))),
  payload: z.unknown(),
});

const optionalString = z.exactOptional(z.string().check(z.maxLength(256)));

/** A `HyperError` thrown by a handler: customer-safe data, passed through as is. */
const hyperErrorSchema = z.object({
  type: z.string(),
  code: z.string(),
  message: z.string().check(z.maxLength(512)),
  field: optionalString,
  declineCode: optionalString,
  backendCode: optionalString,
  requestId: optionalString,
  isRetryable: z.boolean(),
});

/**
 * Error payload of a failed request. Plain data: it crosses the frame boundary.
 * `name` is the thrown error class: `IntegrationError` is rebuilt on the other side, and
 * `HyperError` (a plain object) is passed through in `hyperError`.
 */
export const errorPayloadSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    name: z.optional(z.string()),
    hyperError: z.exactOptional(hyperErrorSchema),
  }),
});

export type ErrorPayload = z.output<typeof errorPayloadSchema>;
