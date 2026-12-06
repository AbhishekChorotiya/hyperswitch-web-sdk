import type * as z from "zod/mini";

interface RequestSpec {
  readonly request: z.ZodMiniType;
  readonly response: z.ZodMiniType;
}

/** Message type → request and response schemas, for one direction of a channel. */
export type RequestMap = Readonly<Record<string, RequestSpec>>;

/** Message type → payload schema, for one direction of a channel. */
export type EventMap = Readonly<Record<string, z.ZodMiniType>>;
