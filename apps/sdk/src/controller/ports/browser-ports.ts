import type { ClockPort, DevicePort, RandomPort } from "@hyperswitch/core/ports";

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

/**
 * `DevicePort` for `browser_info` (doc 10 §4.2). The controller frame sees the same screen, user
 * agent and time zone as the host page.
 */
export const browserDevice: DevicePort = {
  info: () => ({
    userAgent: navigator.userAgent,
    language: navigator.language,
    colorDepth: screen.colorDepth,
    screenHeight: screen.height,
    screenWidth: screen.width,
    timeZoneOffsetMinutes: -new Date().getTimezoneOffset(),
  }),
  // Coarse name for `x-browser-name`; the backend uses it to pick the Apple Pay flow.
  browserName: () => {
    const { userAgent } = navigator;
    if (userAgent.includes("Edg/")) return "Edge";
    if (userAgent.includes("Firefox/")) return "Firefox";
    if (userAgent.includes("Chrome/")) return "Chrome";
    if (userAgent.includes("Safari/")) return "Safari";
    return undefined;
  },
};
