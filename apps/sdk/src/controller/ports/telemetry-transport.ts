import type { TelemetryBatch, TelemetryTransportPort } from "@hyperswitch/core/telemetry";

/** Discards every batch: used when no telemetry endpoint is configured (self-hosting default). */
export const noTelemetry: TelemetryTransportPort = {
  send: () => Promise.resolve(),
};

/**
 * Sends batches as JSON to the build-time telemetry endpoint (doc 08 §7): `fetch` with
 * `keepalive`, and `sendBeacon` while the page is unloading.
 */
export function createBeaconTransport(endpoint: string): TelemetryTransportPort {
  return {
    async send(batch: TelemetryBatch, { isUnloading }) {
      const body = JSON.stringify(batch);
      if (isUnloading && navigator.sendBeacon(endpoint, body)) return;
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
        credentials: "omit",
      });
    },
  };
}
