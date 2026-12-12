// Overlay frame runtime: links to the loader and the controller, then renders each view the controller shows.
import type { PresenterOutcome } from "@openpurchase/core/ports";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import {
  acceptHostLink,
  connectToController,
  createOverlayControllerLink,
  createOverlayHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";
import { OverlayView } from "./overlay-view.jsx";

const boot = parseBootParams(location.hash);
const rootNode = document.getElementById("root");

if (boot?.runtime === "overlay" && rootNode) {
  void startOverlay(boot, rootNode);
}

async function startOverlay(boot: FrameBootParams, rootNode: HTMLElement): Promise<void> {
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createOverlayHostLink(hostPort);
  const controller = createOverlayControllerLink(controllerPort);
  const root = createRoot(rootNode);
  const escapeListeners = new Set<() => void>();
  const subscribeEscape = (listener: () => void): (() => void) => {
    escapeListeners.add(listener);
    return () => {
      escapeListeners.delete(listener);
    };
  };

  host.on("overlay.escape", () => {
    for (const listener of [...escapeListeners]) listener();
  });

  // The controller may show another view on a later hop: a new key replaces the old one, frame and all.
  let shown = 0;
  controller.on("view.show", (view) => {
    shown += 1;
    const onOutcome = (outcome: PresenterOutcome): void => {
      controller.emit("view.outcome", outcome);
    };
    flushSync(() => {
      root.render(createElement(OverlayView, { key: shown, view, onOutcome, subscribeEscape }));
    });
  });

  // Both listeners are registered first: the loader shows the dialog and the controller sends the view after this.
  host.emit("overlay.ready", {});
}
