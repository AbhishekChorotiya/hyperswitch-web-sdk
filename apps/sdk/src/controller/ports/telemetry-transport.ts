import type { TelemetryTransportPort } from "@hyperswitch/core/ports";
import type { TelemetryBatch } from "@hyperswitch/core/telemetry";

/** Discards every batch: used when no telemetry endpoint is configured (self-hosting default). */
export const noTelemetry: TelemetryTransportPort = {
  send: () => Promise.resolve(),
};

/**
 * Sends batches as JSON to the build-time telemetry endpoint (doc 08 §7). `keepalive` lets a
 * send finish while the page unloads. `sendBeacon` is not used: it can only send `text/plain`
 * cross-origin, which OTLP/HTTP collectors reject.
 */
export function createTelemetryTransport(endpoint: string): TelemetryTransportPort {
  return {
    async send(batch: TelemetryBatch) {
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        keepalive: true,
        credentials: "omit",
      });
    },
  };
}
