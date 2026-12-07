import type * as z from "zod/mini";

interface RequestSpec {
  readonly request: z.ZodMiniType;
  readonly response: z.ZodMiniType;
}

/** Message type → request and response schemas. */
export type RequestMap = Readonly<Record<string, RequestSpec>>;

/** Message type → payload schema. */
type EventMap = Readonly<Record<string, z.ZodMiniType>>;

/** What one side of a link sends: requests the other side answers, and events. */
export interface Messages {
  readonly requests: RequestMap;
  readonly events: EventMap;
}
