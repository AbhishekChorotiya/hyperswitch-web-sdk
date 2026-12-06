import type { HttpPort } from "@hyperswitch/core/ports";

/**
 * `HttpPort` over `fetch` (doc 17 §2). Resolves for every status; rejects only when no response
 * arrived, or with the signal's reason.
 *
 * SECURITY: `credentials: 'omit'` (the API uses headers, never cookies) and `referrerPolicy:
 * 'origin'`, so the controller URL is never sent as a referrer.
 */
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
