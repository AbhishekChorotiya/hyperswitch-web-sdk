// Tests for session.elements(): create/mount/conflict/destroy and the frame.expect-before-iframe order.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createControllerLink, createElementHostLink, createHostLink } from "../../shared/index.js";
import type * as ElementFrameModule from "../frames/create-element-frame.js";
import type { CreateElementFrame } from "../frames/create-element-frame.js";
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
  controllerEnd.handle("frame.expect", ({ frameId }) => {
    log.push(`expect:${frameId}`);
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
  }[] = [];
  const createFrame: CreateElementFrame = ({ frameId }) => {
    log.push(`iframe:${frameId}`);
    const channel = new MessageChannel();
    const frame = {
      frameId,
      elementEnd: createElementHostLink(channel.port2),
      heights: [] as number[],
      removed: false,
    };
    frames.push(frame);
    cleanups.push(() => {
      frame.elementEnd.close();
    });
    return Promise.resolve({
      port: channel.port1,
      resize: (height) => frame.heights.push(height),
      remove: () => {
        frame.removed = true;
      },
    });
  };
  const elements = createElements({ controller, controllerId: "ctl_1", createFrame });
  cleanups.push(() => {
    controller.close();
    controllerEnd.close();
  });
  return { elements, log, gone, frames };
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
