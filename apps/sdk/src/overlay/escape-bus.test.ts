import { describe, expect, it, vi } from "vitest";

import { createEscapeBus } from "./escape-bus.js";

describe("createEscapeBus", () => {
  it("calls every listener, and stops calling one after it unsubscribes", () => {
    const bus = createEscapeBus();
    const a = vi.fn();
    const b = vi.fn();
    const stopA = bus.subscribe(a);
    bus.subscribe(b);
    bus.emit();
    stopA();
    bus.emit();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it("tolerates a listener that unsubscribes while being called", () => {
    const bus = createEscapeBus();
    const later = vi.fn();
    const stop = bus.subscribe(() => {
      stop();
    });
    bus.subscribe(later);
    bus.emit();
    expect(later).toHaveBeenCalledTimes(1);
  });
});
