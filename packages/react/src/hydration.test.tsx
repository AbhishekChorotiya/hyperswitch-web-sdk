// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Card } from "./card.js";
import { OpProvider } from "./op-provider.js";
import { PaymentSessionProvider } from "./payment-session-provider.js";
import { createFakeOp } from "./test-utils/fake-op.js";
import { flush } from "./test-utils/wait.js";

describe("hydration", () => {
  it("matches the server markup with no hydration warnings, then mounts the element", async () => {
    const fake = createFakeOp();
    const tree = (
      <StrictMode>
        <OpProvider op={Promise.resolve(fake.op)}>
          <PaymentSessionProvider options={{ clientSecret: "secret_a" }}>
            <Card fallbackHeight={44} />
          </PaymentSessionProvider>
        </OpProvider>
      </StrictMode>
    );
    // The server has no instance (`loadOpenPurchase()` resolves null there).
    const html = renderToString(
      <OpProvider op={Promise.resolve(null)}>
        <PaymentSessionProvider options={{ clientSecret: "secret_a" }}>
          <Card fallbackHeight={44} />
        </PaymentSessionProvider>
      </OpProvider>,
    );
    const container = document.createElement("div");
    // eslint-disable-next-line openpurchase/no-html-sinks -- the server markup under test
    container.innerHTML = html;
    document.body.append(container);

    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const recoverable = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    act(() => {
      root = hydrateRoot(container, tree, { onRecoverableError: recoverable });
    });
    await flush();
    expect(errors).not.toHaveBeenCalled();
    expect(recoverable).not.toHaveBeenCalled();
    expect(fake.init).toHaveBeenCalledTimes(1);
    expect(fake.sessions[0]?.created).toHaveLength(1);
    act(() => {
      root?.unmount();
    });
    errors.mockRestore();
    container.remove();
  });
});
