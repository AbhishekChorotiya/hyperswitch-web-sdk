// Element frame runtime: links to the host and controller, then renders the card element once the session is ready.
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import {
  acceptHostLink,
  connectToController,
  createControllerSiblingLink,
  createElementHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";
import { CardElement, type CardElementHandle } from "./card/card-element.jsx";

const boot = parseBootParams(location.hash);
const rootNode = document.getElementById("root");

if (boot?.runtime === "element" && boot.elementType === "card" && rootNode) {
  void startElement(boot, rootNode);
}

async function startElement(boot: FrameBootParams, rootNode: HTMLElement): Promise<void> {
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createElementHostLink(hostPort);
  const controller = createControllerSiblingLink(controllerPort);
  const card = createRef<CardElementHandle>();

  // SECURITY: card values leave this frame only as this reply on the sibling link to the controller.
  controller.handle("secure_input.collect", () => {
    if (!card.current) throw new Error("The card element is not rendered yet.");
    return card.current.collect();
  });

  let isRendered = false;
  controller.on("session.view", (view) => {
    // SECURITY: secure fields clear after a successful payment (doc 09 §4).
    if (view.state === "completed") card.current?.clear();
    if (isRendered) return;
    isRendered = true;
    const root = createRoot(rootNode);
    flushSync(() => {
      root.render(
        createElement(CardElement, {
          ref: card,
          onChange: (change) => {
            host.emit("element.changed", change);
          },
        }),
      );
    });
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
