// Tests for the session.init host-link handler: one credential claim, allowlisted origin, claim before engine.
import { createSessionEngine, type SessionEngine } from "@openpurchase/core/session";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEngineHolder } from "../engine-holder.js";
import { createFrameRegistry } from "../registry/frame-registry.js";
import { createCredentialClaim } from "./credential-claim.js";
import { createSessionInitHandler } from "./session-init.js";

vi.mock("@openpurchase/core/session", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createSessionEngine: vi.fn(),
}));

const request = {
  publishableKey: "pk_snd_x",
  clientSecret: "pay_1_secret_x", // gitleaks:allow
  apiBaseUrl: "https://sandbox.hyperswitch.io",
  locale: "en",
};

function fakeEngine() {
  const states = [{ id: "s1", state: "ready", paymentMethods: [], savedPaymentMethods: [] }];
  let listener: ((snapshot: unknown) => void) | undefined;
  const engine = {
    snapshot: {
      getState: () => states[0],
      subscribe: (callback: (snapshot: unknown) => void) => {
        listener = callback;
      },
    },
  } as unknown as SessionEngine;
  return { engine, publish: (snapshot: unknown) => listener?.(snapshot) };
}

function setup(callOrder: string[] = []) {
  const host = { emit: vi.fn(), request: vi.fn() };
  const engineHolder = createEngineHolder();
  const claim = createCredentialClaim();
  const handler = createSessionInitHandler({
    host: host as never,
    presenter: {} as never,
    registry: createFrameRegistry(),
    engineHolder,
    claimCredential: (message) => {
      callOrder.push("claim");
      claim(message);
    },
    nextId: () => "id",
    logger: {} as never,
    sdkOrigin: "https://sdk.example",
  });
  return { handler, host, engineHolder };
}

describe("createSessionInitHandler", () => {
  beforeEach(() => {
    vi.mocked(createSessionEngine).mockReset();
  });

  it("claims the credential before it creates the engine", async () => {
    const order: string[] = [];
    const { engine } = fakeEngine();
    vi.mocked(createSessionEngine).mockImplementation(() => {
      order.push("engine");
      return Promise.resolve({ ok: true, value: engine } as never);
    });
    const { handler, engineHolder } = setup(order);
    await expect(handler(request)).resolves.toMatchObject({ id: "s1" });
    expect(order).toEqual(["claim", "engine"]);
    expect(engineHolder.get()).toBe(engine);
  });

  it("rejects a second init on the same frame with the same message", async () => {
    const { engine } = fakeEngine();
    vi.mocked(createSessionEngine).mockResolvedValue({ ok: true, value: engine } as never);
    const { handler } = setup();
    await handler(request);
    await expect(handler(request)).rejects.toThrow(
      "session.init was already called, or this frame retrieved a payment.",
    );
    expect(createSessionEngine).toHaveBeenCalledOnce();
  });

  it("refuses an api origin outside the allowlist, after the claim, without creating an engine", async () => {
    const order: string[] = [];
    const { handler } = setup(order);
    await expect(handler({ ...request, apiBaseUrl: "https://evil.example" })).rejects.toMatchObject(
      {
        code: "invalid_option",
        message:
          "OpenPurchase(): `apiBaseUrl` must be one of this SDK build's API origins (`OP_API_ORIGINS`).",
      },
    );
    expect(order).toEqual(["claim"]);
    expect(createSessionEngine).not.toHaveBeenCalled();
  });

  it("throws the engine's error value when creation fails, and holds no engine", async () => {
    const error = { type: "api_error", code: "internal_error", message: "x", isRetryable: true };
    vi.mocked(createSessionEngine).mockResolvedValue({ ok: false, error } as never);
    const { handler, engineHolder } = setup();
    await expect(handler(request)).rejects.toBe(error);
    expect(engineHolder.get()).toBeUndefined();
  });

  it("publishes each snapshot, and a payment methods change after it", async () => {
    const { engine, publish } = fakeEngine();
    vi.mocked(createSessionEngine).mockResolvedValue({ ok: true, value: engine } as never);
    const { handler, host } = setup();
    await handler(request);
    const same = { id: "s1", paymentMethods: [], savedPaymentMethods: [] };
    publish(same);
    expect(host.emit.mock.calls).toEqual([["session.snapshot", same]]);
    const changed = { ...same, paymentMethods: [{ type: "card" }] };
    publish(changed);
    expect(host.emit.mock.calls.slice(1)).toEqual([
      ["session.snapshot", changed],
      ["session.event", { type: "paymentmethodschange" }],
    ]);
  });
});
