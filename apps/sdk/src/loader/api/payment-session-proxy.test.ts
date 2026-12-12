// Tests for the session proxy's confirm(): request shape, long timeout, local abort and error mapping.
import { IntegrationError } from "@openpurchase/core/public";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHostLink } from "../../shared/index.js";
import { initPaymentSession } from "./payment-session-proxy.js";

const payment = { id: "pay_1", status: "succeeded", amount: 100, kind: "payment" } as const;
const snapshot = { id: "pay_1", state: "ready" as const, payment, paymentMethods: [] };

const controllerEnds: ReturnType<typeof createHostLink>[] = [];
vi.mock("../frames/create-controller-frame.js", () => ({
  createControllerFrame: () => {
    const { port1, port2 } = new MessageChannel();
    const end = createHostLink(port2);
    end.handle("session.init", () => snapshot);
    controllerEnds.push(end);
    return Promise.resolve({ port: port1, controllerId: "ctl_1", remove: vi.fn() });
  },
}));

afterEach(() => {
  for (const end of controllerEnds.splice(0)) end.close();
  vi.useRealTimers();
});

const page = { publishableKey: "pk_snd_x", apiBaseUrl: "https://api.example", locale: "en" };
const open = () => initPaymentSession(page, { clientSecret: "pay_1_secret_x" });
const end = (): ReturnType<typeof createHostLink> => {
  const [first] = controllerEnds;
  if (!first) throw new Error("no controller frame was opened");
  return first;
};

describe("session.confirm()", () => {
  it("sends only returnUrl and returns the controller's result", async () => {
    const session = await open();
    const seen: unknown[] = [];
    end().handle("session.confirm", (request) => {
      seen.push(request);
      return { status: "succeeded", payment };
    });
    const controller = new AbortController();
    await expect(
      session.confirm({ returnUrl: "https://m.example/done", signal: controller.signal }),
    ).resolves.toEqual({ status: "succeeded", payment });
    expect(seen).toEqual([{ returnUrl: "https://m.example/done" }]);
  });

  it("rejects with the signal's reason when aborted, without waiting for the controller", async () => {
    const session = await open();
    end().handle("session.confirm", () => new Promise(() => undefined));
    const controller = new AbortController();
    const pending = session.confirm({ signal: controller.signal });
    controller.abort(new Error("stop"));
    await expect(pending).rejects.toThrow("stop");
  });

  it("waits well past the default 30 s rpc timeout before giving up", async () => {
    vi.useFakeTimers();
    const session = await open();
    end().handle("session.confirm", () => new Promise(() => undefined));
    const pending = session.confirm();
    const settled = vi.fn();
    void pending.then(settled);
    await vi.advanceTimersByTimeAsync(89_000);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(31_000);
    await expect(pending).resolves.toMatchObject({
      status: "unknown",
      error: { code: "payment_outcome_unknown" },
    });
  });

  it("passes an IntegrationError from the controller through", async () => {
    const session = await open();
    end().handle("session.confirm", () => {
      throw new IntegrationError("unknown_payment_method", "mount first");
    });
    await expect(session.confirm()).rejects.toMatchObject({ code: "unknown_payment_method" });
  });

  it("throws session_destroyed after destroy()", async () => {
    const session = await open();
    session.destroy();
    await expect(session.confirm()).rejects.toMatchObject({ code: "session_destroyed" });
  });
});

describe("navigate.request", () => {
  // `end()` is the controller's side of the link, which is who sends navigate.request.
  const ask = (url: string): Promise<{ accepted: boolean }> =>
    end().request("navigate.request", { url, reason: "redirect_to_url" });

  it("accepts a valid url only while confirm is in flight, then navigates", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const session = await open();
    let finish: (() => void) | undefined;
    end().handle(
      "session.confirm",
      () =>
        new Promise((resolve) => {
          finish = () => {
            resolve({ status: "succeeded", payment });
          };
        }),
    );
    const pending = session.confirm();
    await vi.waitFor(() => {
      expect(finish).toBeDefined();
    });
    await expect(ask("https://bank.example/3ds?x=1")).resolves.toEqual({ accepted: true });
    await vi.waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://bank.example/3ds?x=1");
    });
    finish?.();
    await pending;
    assign.mockClear();
    await expect(ask("https://bank.example/again")).resolves.toEqual({ accepted: false });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(assign).not.toHaveBeenCalled();
  });

  it("refuses a bad url during confirm without navigating", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const session = await open();
    end().handle("session.confirm", () => new Promise(() => undefined));
    const controller = new AbortController();
    void session.confirm({ signal: controller.signal }).catch(() => undefined);
    for (const url of [
      "javascript:alert(1)",
      "https://u:p@bank.example/",
      "http://bank.example/",
    ]) {
      await expect(ask(url)).resolves.toEqual({ accepted: false });
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(assign).not.toHaveBeenCalled();
    controller.abort();
  });
});
