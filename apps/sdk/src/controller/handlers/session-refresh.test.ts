// Tests for the session.refresh host-link handler.
import { IntegrationError } from "@openpurchase/core/public";
import type { SessionEngine } from "@openpurchase/core/session";
import { describe, expect, it, vi } from "vitest";

import { createSessionRefreshHandler } from "./session-refresh.js";

describe("createSessionRefreshHandler", () => {
  it("returns the engine's answer, an error value included", async () => {
    const error = { type: "api_error", code: "internal_error", message: "x", isRetryable: true };
    const refresh = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ error });
    const handler = createSessionRefreshHandler(() => ({ refresh }) as unknown as SessionEngine);
    await expect(handler()).resolves.toEqual({});
    await expect(handler()).resolves.toEqual({ error });
  });

  it("lets flow_in_progress through as a thrown IntegrationError", async () => {
    const thrown = new IntegrationError("flow_in_progress", "busy");
    const refresh = vi.fn().mockRejectedValue(thrown);
    const handler = createSessionRefreshHandler(() => ({ refresh }) as unknown as SessionEngine);
    await expect(handler()).rejects.toBe(thrown);
  });

  it("throws before session.init has created the engine", () => {
    expect(() => createSessionRefreshHandler(() => undefined)()).toThrow(IntegrationError);
  });
});
