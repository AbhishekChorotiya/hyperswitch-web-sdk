import type * as z from "zod/mini";

import type { RejectedMessage } from "./rpc-channel.js";

export interface ForeignWindowOptions<Schema extends z.ZodMiniType> {
  /** The exact nested window (iframe `contentWindow` or popup) that may send. */
  readonly source: Window;
  /** Exact origins allowed to send, for example the API origin or the ACS origin. */
  readonly origins: readonly string[];
  readonly schema: Schema;
  readonly onMessage: (message: z.output<Schema>) => void;
  /** Stops listening when aborted; pass the flow's signal. */
  readonly signal: AbortSignal;
  readonly onReject?: (rejection: RejectedMessage) => void;
}

/**
 * Listens to messages from a third-party window: ACS, DDC, PSP or backend redirect pages
 * (doc 05 §4.3). These pages often post with `'*'`, so all checks happen here.
 *
 * SECURITY: a message is accepted only when it comes from the exact `source` window AND one of
 * the exact `origins`, AND it matches `schema`. Anything else is dropped. URLs inside accepted
 * messages must still pass the URL policy (doc 09 §7) before use.
 */
export function listenToForeignWindow<Schema extends z.ZodMiniType>({
  source,
  origins,
  schema,
  onMessage,
  signal,
  onReject,
}: ForeignWindowOptions<Schema>): void {
  if (signal.aborted) return;

  const listener = (event: MessageEvent): void => {
    if (event.source !== source || !origins.includes(event.origin)) return;
    const parsed = schema.safeParse(event.data);
    if (!parsed.success) {
      onReject?.({ channel: "foreign-window", type: "", reason: "schema" });
      return;
    }
    onMessage(parsed.data);
  };

  window.addEventListener("message", listener);
  signal.addEventListener(
    "abort",
    () => {
      window.removeEventListener("message", listener);
    },
    { once: true },
  );
}
