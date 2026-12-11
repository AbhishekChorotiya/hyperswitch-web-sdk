// Sends telemetry batches to the build-time OTLP endpoint, or discards them if none is set.
import type { TelemetryTransportPort } from "@openpurchase/core/ports";
import type { TelemetryBatch } from "@openpurchase/core/telemetry";

export const noTelemetry: TelemetryTransportPort = {
  send: () => Promise.resolve(),
};

// `keepalive` is used only while unloading (in-flight keepalive requests share a 64 KiB limit); `sendBeacon` can't be used since collectors reject its text/plain-only cross-origin body.
export function createTelemetryTransport(endpoint: string): TelemetryTransportPort {
  return {
    async send(batch: TelemetryBatch, { isUnloading }) {
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        keepalive: isUnloading,
        credentials: "omit",
      });
    },
  };
}
