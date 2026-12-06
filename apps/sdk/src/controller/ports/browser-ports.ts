import type { ClockPort, RandomPort } from "@hyperswitch/core/ports";

/** `ClockPort` over the browser's timers. */
export const browserClock: ClockPort = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/** `RandomPort` over Web Crypto. */
export const browserRandom: RandomPort = {
  getRandomValues: (array) => {
    // Core's port type is buffer-agnostic; Web Crypto fills the same array in place.
    crypto.getRandomValues(array as Uint8Array<ArrayBuffer>);
    return array;
  },
};

/** Coarse browser name for `x-browser-name`; the backend uses it to pick the Apple Pay flow. */
export function browserName(userAgent: string): string | undefined {
  if (userAgent.includes("Edg/")) return "Edge";
  if (userAgent.includes("Firefox/")) return "Firefox";
  if (userAgent.includes("Chrome/")) return "Chrome";
  if (userAgent.includes("Safari/")) return "Safari";
  return undefined;
}
