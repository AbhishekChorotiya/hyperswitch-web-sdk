// Single checked entry point for `message` events from a window we do not control (source, origin, size, schema).
import type * as z from "zod/mini";

export type ForeignRejection = "source" | "origin" | "size" | "schema";

interface Entry {
  readonly source: unknown;
  readonly origins: readonly string[];
  readonly schema: z.ZodMiniType;
  readonly maxBytes: number;
  readonly onMessage: (data: never) => void;
  readonly onReject: ((reason: ForeignRejection) => void) | undefined;
  readonly stop: () => void;
}

// One window listener serves every entry: added on the first, removed with the last.
const entries = new Set<Entry>();

function dispatch(event: MessageEvent): void {
  for (const entry of [...entries]) {
    // SECURITY: the reason is reported, never the payload.
    const reject = (reason: ForeignRejection): void => {
      entry.onReject?.(reason);
    };
    // SECURITY: the exact window we created, not just any window on the right origin.
    // Other windows (the loader's own links) are not for this entry, so they are skipped, not reported.
    if (event.source !== entry.source) continue;
    if (!entry.origins.includes(event.origin)) {
      reject("origin");
      continue;
    }
    let size: number;
    try {
      // Typed as string, but `undefined` data stringifies to undefined.
      const text = JSON.stringify(event.data) as string | undefined;
      size = text?.length ?? 0;
    } catch {
      reject("schema");
      continue;
    }
    if (size > entry.maxBytes) {
      reject("size");
      continue;
    }
    const parsed = entry.schema.safeParse(event.data);
    if (!parsed.success) {
      reject("schema");
      continue;
    }
    // First valid message wins.
    entry.stop();
    entry.onMessage(parsed.data as never);
  }
}

export function listenToForeignWindow<S extends z.ZodMiniType>(options: {
  /** The window the message must come from, captured before it navigates. */
  source: unknown;
  /** Exact origins, never `*`. */
  origins: readonly string[];
  schema: S;
  maxBytes: number;
  signal: AbortSignal;
  onMessage: (data: z.output<S>) => void;
  onReject?: (reason: ForeignRejection) => void;
}): void {
  const { source, origins, schema, maxBytes, signal, onMessage, onReject } = options;
  if (signal.aborted) return;
  // SECURITY: without a window to match, a message with a null `event.source` would pass the check.
  if (source === null || source === undefined) {
    onReject?.("source");
    return;
  }
  const stop = (): void => {
    signal.removeEventListener("abort", stop);
    if (!entries.delete(entry)) return;
    if (entries.size === 0) window.removeEventListener("message", dispatch);
  };
  const entry: Entry = { source, origins, schema, maxBytes, onMessage, onReject, stop };
  if (entries.size === 0) window.addEventListener("message", dispatch);
  entries.add(entry);
  signal.addEventListener("abort", stop);
}
