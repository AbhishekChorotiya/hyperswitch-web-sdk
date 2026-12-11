// Core's HttpPort implemented over the browser's fetch API.
import type { HttpPort } from "@openpurchase/core/ports";

// SECURITY: omit credentials (API uses headers, not cookies); referrerPolicy 'origin' hides the URL.
export function createFetchHttp(): HttpPort {
  return {
    async send({ method, url, headers, body, signal }) {
      const response = await fetch(url, {
        method,
        headers,
        credentials: "omit",
        referrerPolicy: "origin",
        cache: "no-store",
        ...(body !== undefined && { body }),
        ...(signal && { signal }),
      });
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      };
    },
  };
}
