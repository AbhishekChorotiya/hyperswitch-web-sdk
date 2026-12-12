// Element frame runtime: links to the host and controller, then renders the card element once the session is ready.
import { type ComponentProps, createElement, createRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import {
  acceptHostLink,
  connectToController,
  createControllerSiblingLink,
  createElementHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";
import { CardElement, type CardElementHandle } from "./card/card-element.jsx";
import type { CardChange } from "./card/card-fields.js";
import { markSensitive } from "@openpurchase/core/lib";
import { SplitFieldElement, type SplitFieldHandle } from "./card/split-field-element.jsx";
import type { CvcContext } from "./card/split-field-rules.js";

const boot = parseBootParams(location.hash);
const rootNode = document.getElementById("root");

if (boot?.runtime === "element" && boot.elementType && rootNode) {
  void startElement(boot, boot.elementType, rootNode);
}

async function startElement(
  boot: FrameBootParams,
  elementType: NonNullable<FrameBootParams["elementType"]>,
  rootNode: HTMLElement,
): Promise<void> {
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createElementHostLink(hostPort);
  const controller = createControllerSiblingLink(controllerPort);
  const options = boot.options ?? {};
  const card = createRef<CardElementHandle>();
  const field = createRef<SplitFieldHandle>();
  const active: RefObject<CardElementHandle | SplitFieldHandle | null> =
    elementType === "card" ? card : field;
  let context: CvcContext = {};
  let root: Root | undefined;
  let lastStateKey = "";

  // SECURITY: card values leave this frame only as this reply on the sibling link to the controller.
  controller.handle("secure_input.collect", (request) => {
    if (card.current) return card.current.collect();
    if (!field.current) throw new Error("The element is not rendered yet.");
    // Only the part this frame renders may be answered; the controller never asks for more.
    if (elementType !== "card" && !request.parts.includes(elementType)) {
      return { parts: markSensitive({}) };
    }
    return field.current.collect();
  });

  host.on("element.focus", () => {
    active.current?.focus();
  });

  // The brand only matters from a number field; the controller drops it from any other frame.
  const onChange = (change: CardChange): void => {
    host.emit("element.changed", change);
    const state = {
      field: elementType === "card" ? ("cardNumber" as const) : elementType,
      complete: change.complete,
      ...(change.brand !== undefined && { brand: change.brand }),
    };
    const key = JSON.stringify(state);
    if (key === lastStateKey) return;
    lastStateKey = key;
    controller.emit("field.state", state);
  };

  const render = (): void => {
    if (!root) return;
    const element =
      elementType === "card"
        ? createElement(CardElement, { ref: card, onChange, disabled: options.disabled === true })
        : createElement<ComponentProps<typeof SplitFieldElement>>(SplitFieldElement, {
            ref: field,
            part: elementType,
            options,
            context,
            onChange,
            onAdvance: () => {
              host.emit("element.advance", {});
            },
          });
    flushSync(() => {
      root?.render(element);
    });
  };

  controller.on("field.context", (next) => {
    context = next;
    render();
  });

  controller.on("session.view", (view) => {
    // SECURITY: secure fields clear after a successful payment (doc 09 §4).
    if (view.state === "completed") active.current?.clear();
    if (root) return;
    root = createRoot(rootNode);
    render();
    observeHeight(rootNode, (height) => {
      host.emit("element.resize", { height });
    });
    host.emit("element.ready", {});
  });
}

// The iframe cannot size itself, so the host is told the content height.
function observeHeight(node: HTMLElement, onHeight: (height: number) => void): void {
  let last = -1;
  const report = (): void => {
    const height = Math.min(Math.ceil(node.getBoundingClientRect().height), 2000);
    if (height === last) return;
    last = height;
    onHeight(height);
  };
  new ResizeObserver(report).observe(node);
  report();
}
