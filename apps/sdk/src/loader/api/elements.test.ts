// Tests for session.elements(): create/mount/conflict/destroy and the frame.expect-before-iframe order.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createControllerLink, createElementHostLink, createHostLink } from "../../shared/index.js";
import type * as ElementFrameModule from "../frames/create-element-frame.js";
import type { CreateElementFrame } from "../frames/create-element-frame.js";
import { createPresentationStore } from "../presentation/presentation-store.js";
import { createElements } from "./elements.js";

vi.mock("../frames/create-element-frame.js", async (importOriginal) => ({
  ...(await importOriginal<typeof ElementFrameModule>()),
  findMountTarget: (target: string | { nodeType: number }) =>
    target === "#missing" ? undefined : { nodeType: 1 },
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

// Messages cross MessageChannel ports, so positive checks wait with vi.waitFor; `settle` only backs "nothing happened" checks.
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

function setup() {
  const { port1, port2 } = new MessageChannel();
  const controller = createControllerLink(port1);
  const controllerEnd = createHostLink(port2);
  const log: string[] = [];
  const gone: string[] = [];
  const expects: { frameId: string; elementType: string; isSavedCvc: boolean }[] = [];
  controllerEnd.handle("frame.expect", ({ frameId, elementType, isSavedCvc }) => {
    log.push(`expect:${frameId}`);
    expects.push({ frameId, elementType, isSavedCvc });
    return {};
  });
  controllerEnd.on("frame.gone", ({ frameId }) => {
    gone.push(frameId);
  });

  const frames: {
    frameId: string;
    elementEnd: ReturnType<typeof createElementHostLink>;
    heights: number[];
    removed: boolean;
    elementType: string;
    options: object;
    focused: number;
    focusMessages: number;
    presented: { type: string; payload: unknown }[];
  }[] = [];
  const createFrame: CreateElementFrame = ({ frameId, elementType, options }) => {
    log.push(`iframe:${frameId}`);
    const channel = new MessageChannel();
    const frame = {
      frameId,
      elementEnd: createElementHostLink(channel.port2),
      heights: [] as number[],
      removed: false,
      elementType,
      options,
      focused: 0,
      focusMessages: 0,
      presented: [] as { type: string; payload: unknown }[],
    };
    frames.push(frame);
    for (const type of ["element.configure", "element.update"] as const) {
      frame.elementEnd.on(type, (payload) => {
        frame.presented.push({ type, payload });
      });
    }
    frame.elementEnd.on("element.focus", () => {
      frame.focusMessages += 1;
    });
    cleanups.push(() => {
      frame.elementEnd.close();
    });
    return Promise.resolve({
      port: channel.port1,
      resize: (height) => frame.heights.push(height),
      focus: () => {
        frame.focused += 1;
      },
      remove: () => {
        frame.removed = true;
      },
    });
  };
  const presentation = createPresentationStore({ requestedLocale: "en" });
  const elements = createElements({ controller, controllerId: "ctl_1", createFrame, presentation });
  cleanups.push(() => {
    controller.close();
    controllerEnd.close();
  });
  return { elements, log, gone, frames, expects };
}

describe("createElements", () => {
  it("creates the iframe only after the controller answered frame.expect", async () => {
    const { elements, log } = setup();
    elements.create("card").mount("#card");
    await vi.waitFor(() => {
      expect(log).toHaveLength(2);
    });
    expect(log[0]).toMatch(/^expect:el_/);
    expect(log[1]).toMatch(/^iframe:el_/);
    expect(log[0]?.split(":")[1]).toBe(log[1]?.split(":")[1]);
  });

  it("throws element_conflict for a second card element, until the first is destroyed", () => {
    const { elements } = setup();
    const first = elements.create("card");
    expect(() => elements.create("card")).toThrow(
      expect.objectContaining({ code: "element_conflict" }) as Error,
    );
    first.destroy();
    expect(() => elements.create("card")).not.toThrow();
  });

  it("throws mount_target_not_found for a missing target and element_destroyed after destroy", () => {
    const { elements } = setup();
    const card = elements.create("card");
    expect(() => {
      card.mount("#missing");
    }).toThrow(expect.objectContaining({ code: "mount_target_not_found" }) as Error);
    card.destroy();
    expect(() => {
      card.mount("#card");
    }).toThrow(expect.objectContaining({ code: "element_destroyed" }) as Error);
  });

  it("relays ready, change and resize from the element frame", async () => {
    const { elements, frames } = setup();
    const card = elements.create("card");
    const onReady = vi.fn();
    const onChange = vi.fn();
    card.on("ready", onReady);
    card.on("change", onChange);
    card.mount("#card");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });
    const [frame] = frames;
    frame?.elementEnd.emit("element.ready", {});
    frame?.elementEnd.emit("element.changed", { complete: false, empty: false, brand: "visa" });
    frame?.elementEnd.emit("element.resize", { height: 80 });
    await vi.waitFor(() => {
      expect(frame?.heights).toEqual([80]);
    });
    expect(onReady).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith({ complete: false, empty: false, brand: "visa" });
    expect(frame?.heights).toEqual([80]);
  });

  it("stops calling a listener after it unsubscribes", async () => {
    const { elements, frames } = setup();
    const card = elements.create("card");
    const onChange = vi.fn();
    const off = card.on("change", onChange);
    card.mount("#card");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });
    off();
    frames[0]?.elementEnd.emit("element.changed", { complete: true, empty: false });
    await settle();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("unmount removes the iframe and tells the controller; mount creates a fresh frame", async () => {
    const { elements, frames, gone } = setup();
    const card = elements.create("card");
    card.mount("#card");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });
    card.unmount();
    await vi.waitFor(() => {
      expect(gone).toEqual([frames[0]?.frameId]);
    });
    expect(frames[0]?.removed).toBe(true);
    card.mount("#card");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(2);
    });
  });

  it("destroy before frame.expect is answered creates no iframe", async () => {
    const { elements, frames, gone } = setup();
    const card = elements.create("card");
    card.mount("#card");
    card.destroy();
    await vi.waitFor(() => {
      expect(gone).toHaveLength(1);
    });
    await settle();
    expect(frames).toHaveLength(0);
  });

  it("elements.destroy() tears down the card element", async () => {
    const { elements, frames, gone } = setup();
    elements.create("card").mount("#card");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });
    elements.destroy();
    await vi.waitFor(() => {
      expect(gone).toHaveLength(1);
    });
    expect(frames[0]?.removed).toBe(true);
    expect(() => elements.create("card")).not.toThrow();
  });
});

describe("elements.create(type, options)", () => {
  it("rejects an unknown type and options that are not valid", () => {
    const { elements } = setup();
    for (const call of [
      () => elements.create("iban" as never),
      () => elements.create("cardNumber", { showBrandIcon: true } as never),
      () => elements.create("cardNumber", { placeholder: 5 } as never),
      () => elements.create("cardCvc", { brand: "bitcoin" } as never),
      () => elements.create("cardNumber", { brand: "visa" } as never),
      () => elements.create("card", { brand: "visa" } as never),
    ]) {
      expect(call).toThrow(expect.objectContaining({ code: "invalid_option" }) as Error);
    }
  });

  it("announces the type and the saved-cvc flag, and boots the frame with the options", async () => {
    const { elements, expects, frames } = setup();
    elements.create("cardNumber", { placeholder: "Card number", autoAdvance: false }).mount("#a");
    elements.create("cardCvc", { brand: "amex" }).mount("#b");
    elements.create("cardCvc").mount("#c");
    await vi.waitFor(() => {
      expect(frames).toHaveLength(3);
    });
    expect(expects.map(({ elementType, isSavedCvc }) => [elementType, isSavedCvc])).toEqual([
      ["cardNumber", false],
      ["cardCvc", true],
      ["cardCvc", false],
    ]);
    expect(frames.map((frame) => frame.options)).toEqual([
      { placeholder: "Card number", autoAdvance: false },
      { brand: "amex" },
      {},
    ]);
  });
});

describe("element conflicts", () => {
  const conflict = expect.objectContaining({ code: "element_conflict" }) as Error;

  it("allows one of each split field and then rejects a second of the same type", () => {
    const { elements } = setup();
    for (const type of ["cardNumber", "cardExpiry", "cardCvc", "cardholderName"] as const) {
      expect(() => elements.create(type as never)).not.toThrow();
      expect(() => elements.create(type as never)).toThrow(conflict);
    }
  });

  it("makes card and the split fields exclude each other, both ways", () => {
    const first = setup();
    first.elements.create("card");
    for (const type of ["cardNumber", "cardExpiry", "cardCvc", "cardholderName"] as const) {
      expect(() => first.elements.create(type as never)).toThrow(conflict);
    }
    const second = setup();
    second.elements.create("cardExpiry");
    expect(() => second.elements.create("card")).toThrow(conflict);
  });

  it("lets one branded cardCvc sit beside the new-card set, but not two", () => {
    const { elements } = setup();
    elements.create("card");
    const saved = elements.create("cardCvc", { brand: "visa" });
    expect(() => elements.create("cardCvc", { brand: "amex" })).toThrow(conflict);
    expect(() => elements.create("cardCvc")).toThrow(conflict);
    saved.destroy();
    expect(() => elements.create("cardCvc", { brand: "amex" })).not.toThrow();
  });

  it("a branded cardCvc alone does not block the combined card, and an unbranded one is separate", () => {
    const { elements } = setup();
    elements.create("cardCvc", { brand: "visa" });
    expect(() => elements.create("card")).not.toThrow();
    const other = setup();
    other.elements.create("cardCvc");
    expect(() => other.elements.create("cardCvc", { brand: "visa" })).not.toThrow();
  });

  it("frees a slot on destroy, and elements.destroy() frees them all", () => {
    const { elements } = setup();
    elements.create("cardNumber").destroy();
    expect(() => elements.create("cardNumber")).not.toThrow();
    elements.create("cardCvc", { brand: "visa" });
    elements.destroy();
    expect(() => elements.create("card")).not.toThrow();
    expect(() => elements.create("cardCvc", { brand: "visa" })).not.toThrow();
  });
});

describe("auto-advance and focus requests", () => {
  async function mountSet(
    types: readonly ("cardNumber" | "cardExpiry" | "cardCvc" | "cardholderName")[],
    options: Record<string, object> = {},
  ) {
    const setUp = setup();
    types.forEach((type, index) => {
      setUp.elements.create(type as never, options[type]).mount(`#f${index}`);
    });
    await vi.waitFor(() => {
      expect(setUp.frames).toHaveLength(types.length);
    });
    return setUp;
  }
  const focusedFrames = (frames: { focused: number; focusMessages: number }[]) =>
    frames.map((frame) => `${frame.focused}/${frame.focusMessages}`);

  it("focuses the next frame in mount order, in the iframe and in the element", async () => {
    const { frames } = await mountSet(["cardNumber", "cardExpiry", "cardCvc"]);
    frames[0]?.elementEnd.emit("element.advance", {});
    await vi.waitFor(() => {
      expect(focusedFrames(frames)).toEqual(["0/0", "1/1", "0/0"]);
    });
    frames[1]?.elementEnd.emit("element.advance", {});
    await vi.waitFor(() => {
      expect(focusedFrames(frames)).toEqual(["0/0", "1/1", "1/1"]);
    });
  });

  it("does nothing after the last frame and never moves backward", async () => {
    const { frames } = await mountSet(["cardNumber", "cardExpiry"]);
    frames[1]?.elementEnd.emit("element.advance", {});
    await settle();
    expect(focusedFrames(frames)).toEqual(["0/0", "0/0"]);
  });

  it("skips a disabled next field", async () => {
    const { frames } = await mountSet(["cardNumber", "cardExpiry", "cardCvc"], {
      cardExpiry: { disabled: true },
    });
    frames[0]?.elementEnd.emit("element.advance", {});
    await vi.waitFor(() => {
      expect(focusedFrames(frames)).toEqual(["0/0", "0/0", "1/1"]);
    });
  });

  it("never advances into, or out of, a saved-card cvc field", async () => {
    const setUp = setup();
    setUp.elements.create("cardNumber").mount("#a");
    setUp.elements.create("cardCvc", { brand: "visa" }).mount("#b");
    setUp.elements.create("cardExpiry").mount("#c");
    await vi.waitFor(() => {
      expect(setUp.frames).toHaveLength(3);
    });
    const [number, saved] = setUp.frames;
    number?.elementEnd.emit("element.advance", {});
    await vi.waitFor(() => {
      expect(focusedFrames(setUp.frames)).toEqual(["0/0", "0/0", "1/1"]);
    });
    saved?.elementEnd.emit("element.advance", {});
    await settle();
    expect(focusedFrames(setUp.frames)).toEqual(["0/0", "0/0", "1/1"]);
  });

  it("stops routing from an unmounted frame", async () => {
    const setUp = await mountSet(["cardNumber", "cardExpiry"]);
    const [first, second] = setUp.frames;
    setUp.elements.destroy();
    first?.elementEnd.emit("element.advance", {});
    await settle();
    expect(second?.focused).toBe(0);
  });

  it("focuses the frame the controller names, and ignores one it does not know", async () => {
    const setUp = await mountSet(["cardNumber", "cardExpiry"]);
    const target = setUp.frames[1];
    setUp.elements.focusFrame(target?.frameId ?? "");
    setUp.elements.focusFrame("el_unknown");
    expect(focusedFrames(setUp.frames)).toEqual(["0/0", "1/0"]);
    await vi.waitFor(() => {
      expect(target?.focusMessages).toBe(1);
    });
  });

  describe("presentation", () => {
    it("sends element.configure first, even with nothing set, and carries the locale", async () => {
      const { elements, frames } = setup();
      elements.create("card").mount("#card");
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(1);
      });
      expect(frames[0]?.presented[0]).toEqual({
        type: "element.configure",
        payload: { locale: "en" },
      });
    });

    it("configures a late frame with what update already set", async () => {
      const { elements, frames } = setup();
      elements.update({ appearance: { density: "compact" }, fonts: [] });
      elements.create("card").mount("#card");
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(1);
      });
      expect(frames[0]?.presented[0]?.payload).toEqual({
        appearance: { density: "compact" },
        fonts: [],
        locale: "en",
      });
    });

    it("forwards only the given keys of an update to mounted frames", async () => {
      const { elements, frames } = setup();
      elements.update({ appearance: { density: "compact" } });
      elements.create("card").mount("#card");
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(1);
      });
      elements.update({ localeOverrides: {} });
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(2);
      });
      expect(frames[0]?.presented[1]).toEqual({
        type: "element.update",
        payload: { localeOverrides: {} },
      });
    });

    it("sends the re-resolved locale tag when update changes the locale", async () => {
      const { elements, frames } = setup();
      elements.create("card").mount("#card");
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(1);
      });
      elements.update({ locale: "ar-EG" });
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(2);
      });
      expect(frames[0]?.presented[1]?.payload).toEqual({ locale: "ar-EG" });
    });

    it("sends nothing for an empty update and stops after the element is destroyed", async () => {
      const { elements, frames } = setup();
      const element = elements.create("card");
      element.mount("#card");
      await vi.waitFor(() => {
        expect(frames[0]?.presented).toHaveLength(1);
      });
      elements.update({});
      element.destroy();
      elements.update({ appearance: {} });
      await settle();
      expect(frames[0]?.presented).toHaveLength(1);
    });

    it("rejects malformed options with invalid_option", () => {
      const { elements } = setup();
      expect(() => {
        elements.update({ nope: 1 } as never);
      }).toThrow(expect.objectContaining({ code: "invalid_option" }) as Error);
    });
  });
});
