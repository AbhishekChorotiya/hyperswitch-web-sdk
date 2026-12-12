// Size and type probes for incoming messages, run before the payload is parsed.

const MAX_REPORTED_TYPE_LENGTH = 64;

/** Serialized length in characters; throws if the data cannot be serialized (e.g. circular). */
export function serializedLength(data: unknown): number {
  // Structured clone has no size API; the JSON length is a close, cheap upper-bound proxy.
  // `JSON.stringify(undefined)` is `undefined`, although typed as a string.
  const text = JSON.stringify(data) as string | undefined;
  return text?.length ?? 0;
}

/** The message `type`, truncated for reports, or "" when there is none. */
export function typeOf(data: unknown): string {
  if (typeof data !== "object" || data === null || !Object.hasOwn(data, "type")) return "";
  const { type } = data as { type: unknown };
  return typeof type === "string" ? type.slice(0, MAX_REPORTED_TYPE_LENGTH) : "";
}

/** Unserializable data counts as too large. */
export function isTooLarge(data: unknown, maxBytes: number): boolean {
  try {
    return serializedLength(data) > maxBytes;
  } catch {
    return true;
  }
}
