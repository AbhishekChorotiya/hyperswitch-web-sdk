// The merchant-facing card element: owns one element iframe at a time and relays its events.
import {
  type CardElement,
  type CardElementChangeEvent,
  IntegrationError,
  type MountTarget,
} from "@openpurchase/core/public";

import { createHostElementLink } from "../../shared/index.js";
import {
  type CreateElementFrame,
  type ElementFrame,
  findMountTarget,
  newElementFrameId,
} from "../frames/create-element-frame.js";
import type { ControllerLink } from "./payment-session-proxy.js";

export interface CardElementDeps {
  readonly controller: ControllerLink;
  readonly controllerId: string;
  readonly createFrame: CreateElementFrame;
  /** Called once the element is destroyed, so the session can create another. */
  readonly onDestroyed: () => void;
}

export function createCardElement(deps: CardElementDeps): CardElement {
  const { controller, controllerId, createFrame, onDestroyed } = deps;
  const readyListeners = new Set<(event: CardElementChangeEvent) => void>();
  const changeListeners = new Set<(event: CardElementChangeEvent) => void>();
  let isDestroyed = false;
  // Ends the current frame, whether it is still being created or already linked.
  let teardown: (() => void) | undefined;

  const unmount = (): void => {
    teardown?.();
    teardown = undefined;
  };

  function on(type: "ready", listener: () => void): () => void;
  function on(type: "change", listener: (event: CardElementChangeEvent) => void): () => void;
  function on(type: "ready" | "change", listener: (event: CardElementChangeEvent) => void) {
    // A "ready" listener ignores its argument, so the shared signature is safe.
    const listeners = type === "ready" ? readyListeners : changeListeners;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    mount(target: string | MountTarget) {
      if (isDestroyed) {
        throw new IntegrationError("element_destroyed", "mount(): the element was destroyed.");
      }
      const node = findMountTarget(target);
      if (node === undefined) {
        throw new IntegrationError("mount_target_not_found", "mount(): the target was not found.");
      }
      unmount();
      void start(node);
    },
    unmount,
    destroy() {
      if (isDestroyed) return;
      isDestroyed = true;
      unmount();
      readyListeners.clear();
      changeListeners.clear();
      onDestroyed();
    },
    on,
  };

  // The controller must expect the frame before it exists; otherwise its sibling link is refused.
  async function start(target: Element): Promise<void> {
    const frameId = newElementFrameId();
    const abort = new AbortController();
    let frame: ElementFrame | undefined;
    let stopListening: (() => void) | undefined;
    let hasEnded = false;
    // A function, not a flag read: `end` runs from other callers while `start` awaits.
    const isEnded = (): boolean => hasEnded;
    const end = (): void => {
      if (hasEnded) return;
      hasEnded = true;
      abort.abort();
      stopListening?.();
      frame?.remove();
      controller.emit("frame.gone", { frameId });
    };
    teardown = end;
    try {
      await controller.request("frame.expect", { frameId, elementType: "card" });
      if (isEnded()) return;
      const created = await createFrame({ frameId, controllerId, target, signal: abort.signal });
      if (isEnded()) {
        created.remove();
        return;
      }
      frame = created;
      const link = createHostElementLink(created.port);
      const unsubscribe = [
        link.on("element.ready", () => {
          for (const listener of readyListeners) (listener as () => void)();
        }),
        link.on("element.changed", (change) => {
          for (const listener of changeListeners) listener(change);
        }),
        link.on("element.resize", ({ height }) => {
          created.resize(height);
        }),
      ];
      stopListening = () => {
        for (const off of unsubscribe) off();
        link.close();
      };
    } catch {
      // No channel to report it: the element stays blank and confirm() then says to mount it.
      end();
    }
  }
}
