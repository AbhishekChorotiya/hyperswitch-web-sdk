// The merchant-facing secure field element (card or one split field): owns one element iframe at a time and relays its events.
import {
  type CardFieldChangeEvent,
  IntegrationError,
  type MountTarget,
  type SecureFieldElement,
  type SecureFieldType,
} from "@openpurchase/core/public";
import { createHostElementLink, type FrameElementOptions } from "../../shared/index.js";
import {
  type CreateElementFrame,
  type ElementFrame,
  findMountTarget,
  newElementFrameId,
} from "../frames/create-element-frame.js";
import type { PresentationStore } from "../presentation/presentation-store.js";
import type { FocusRing, RingEntry } from "./focus-ring.js";
import type { ControllerLink } from "./controller-link.js";

export interface FieldElementDeps {
  readonly controller: ControllerLink;
  readonly controllerId: string;
  readonly createFrame: CreateElementFrame;
  readonly ring: FocusRing;
  readonly presentation: PresentationStore;
  /** Called once the element is destroyed, so the session can create another. */
  readonly onDestroyed: () => void;
}

// The frame an element currently shows, for `confirm({ paymentMethod: { cvc } })`; it changes on every mount.
const currentFrameIds = new WeakMap<object, () => string | undefined>();

/** The frame id of a mounted security code element created by this SDK. Throws for anything else. */
export function frameIdOf(element: object): string {
  const read = currentFrameIds.get(element);
  if (read === undefined) {
    throw new IntegrationError(
      "invalid_option",
      "confirm(): `paymentMethod.cvc` must be an element created by `elements.create('cardCvc', { brand })`.",
    );
  }
  const frameId = read();
  if (frameId === undefined) {
    throw new IntegrationError(
      "required_field_missing",
      "confirm(): mount the security code element first.",
    );
  }
  return frameId;
}

export function createFieldElement(
  type: SecureFieldType,
  options: FrameElementOptions,
  deps: FieldElementDeps,
): SecureFieldElement<CardFieldChangeEvent> {
  const { controller, controllerId, createFrame, ring, presentation, onDestroyed } = deps;
  const readyListeners = new Set<(event: CardFieldChangeEvent) => void>();
  const changeListeners = new Set<(event: CardFieldChangeEvent) => void>();
  const isSavedCvc = type === "cardCvc" && options.brand !== undefined;
  let isDestroyed = false;
  let currentFrameId: string | undefined;
  // Ends the current frame, whether it is still being created or already linked.
  let teardown: (() => void) | undefined;
  const unmount = (): void => {
    teardown?.();
    teardown = undefined;
  };
  function on(type: "ready", listener: () => void): () => void;
  function on(type: "change", listener: (event: CardFieldChangeEvent) => void): () => void;
  function on(type: "ready" | "change", listener: (event: CardFieldChangeEvent) => void) {
    // A "ready" listener ignores its argument, so the shared signature is safe.
    const listeners = type === "ready" ? readyListeners : changeListeners;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  const element = {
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
  currentFrameIds.set(element, () => currentFrameId);
  return element;

  // The controller must expect the frame before it exists; otherwise its sibling link is refused.
  async function start(target: Element): Promise<void> {
    const frameId = newElementFrameId();
    const abort = new AbortController();
    let frame: ElementFrame | undefined;
    let stopListening: (() => void) | undefined;
    let hasEnded = false;
    // A function, not a flag read: `end` runs from other callers while `start` awaits.
    const isEnded = (): boolean => hasEnded;
    const entry: RingEntry = {
      frameId,
      isSavedCvc,
      isDisabled: options.disabled === true,
      focus: () => undefined,
    };
    const end = (): void => {
      if (hasEnded) return;
      hasEnded = true;
      abort.abort();
      stopListening?.();
      frame?.remove();
      ring.remove(frameId);
      if (currentFrameId === frameId) currentFrameId = undefined;
      controller.emit("frame.gone", { frameId });
    };
    teardown = end;
    currentFrameId = frameId;
    ring.add(entry);
    try {
      await controller.request("frame.expect", { frameId, elementType: type, isSavedCvc });
      if (isEnded()) return;
      const created = await createFrame({
        frameId,
        controllerId,
        elementType: type,
        options,
        locale: presentation.bootLocale(),
        target,
        signal: abort.signal,
      });
      if (isEnded()) {
        created.remove();
        return;
      }
      frame = created;
      const link = createHostElementLink(created.port);
      entry.focus = () => {
        created.focus();
        link.emit("element.focus", {});
      };
      stopListening = linkElementFrame(link, frameId, created);
    } catch {
      // No channel to report it: the element stays blank and confirm() then says to mount it.
      end();
    }
  }

  // Sends the element its presentation and relays what it reports; returns what stops all of it.
  function linkElementFrame(
    link: ReturnType<typeof createHostElementLink>,
    frameId: string,
    frame: ElementFrame,
  ): () => void {
    // Before any listener: the frame renders only after `element.configure`, and the store state can't change between.
    link.emit("element.configure", presentation.snapshot());
    const unsubscribe = [
      presentation.subscribe((changes) => {
        link.emit("element.update", changes);
      }),
      link.on("element.warnings", ({ warnings }) => {
        warnAll(warnings);
      }),
      link.on("element.ready", () => {
        for (const listener of readyListeners) (listener as () => void)();
      }),
      link.on("element.changed", (change) => {
        for (const listener of changeListeners) listener(change);
      }),
      link.on("element.advance", () => {
        ring.advanceFrom(frameId);
      }),
      link.on("element.resize", ({ height }) => {
        frame.resize(height);
      }),
    ];
    return () => {
      for (const off of unsubscribe) off();
      link.close();
    };
  }
}

function warnAll(warnings: readonly string[]): void {
  for (const warning of warnings) console.warn(`OpenPurchase: ${warning}`);
}
