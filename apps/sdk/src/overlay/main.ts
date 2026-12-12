// Overlay frame runtime: links to the loader and the controller, then renders each view the controller shows.
import type { PresenterOutcome } from "@openpurchase/core/ports";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import {
  configureLocale,
  I18nProvider,
  type Presentation,
  readPresentation,
  setDocumentLocale,
} from "../shared/i18n/index.js";
import {
  acceptHostLink,
  connectToController,
  createOverlayControllerLink,
  createOverlayHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";
import type { ThemeApplier } from "../shared/theme/index.js";
import { OverlayView } from "./overlay-view.jsx";

// The dialog opens after the first `overlay.configure`; this only bounds the wait if it never comes.
const FIRST_CONFIGURE_TIMEOUT_MS = 1000;

const boot = parseBootParams(location.hash);
const rootNode = document.getElementById("root");

if (boot?.runtime === "overlay" && rootNode) {
  void startOverlay(boot, rootNode);
}

async function startOverlay(boot: FrameBootParams, rootNode: HTMLElement): Promise<void> {
  if (boot.locale) setDocumentLocale(document, boot.locale);
  const themeModule = import("../shared/theme/index.js");
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createOverlayHostLink(hostPort);
  const controller = createOverlayControllerLink(controllerPort);
  const root = createRoot(rootNode);
  let theme: ThemeApplier | undefined;
  let applying: Promise<void> = Promise.resolve();
  let resolveFirst: () => void = () => undefined;
  const hasFirstApplied = new Promise<void>((resolve) => {
    resolveFirst = resolve;
  });
  const escapeListeners = new Set<() => void>();
  const subscribeEscape = (listener: () => void): (() => void) => {
    escapeListeners.add(listener);
    return () => {
      escapeListeners.delete(listener);
    };
  };

  // The loader sends the whole presentation on every change, so each message replaces the last.
  host.on("overlay.configure", (payload) => {
    const next: Presentation = readPresentation(payload);
    applying = applying.then(async () => {
      const issues = [
        ...(await attempt(() => configureLocale(document, next), "i18n")),
        ...(await attempt(async () => {
          if (!theme && next.appearance === undefined && next.fonts === undefined) return [];
          const { createThemeApplier } = await themeModule;
          theme ??= createThemeApplier(document, __OP_FONT_ORIGINS__);
          return theme.apply(next);
        }, "appearance")),
      ];
      // SECURITY: names only, never merchant values.
      for (const issue of issues.slice(0, 20)) console.warn(`OpenPurchase: ${issue.slice(0, 120)}`);
      resolveFirst();
    });
  });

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
      root.render(
        createElement(
          I18nProvider,
          null,
          createElement(OverlayView, { key: shown, view, onOutcome, subscribeEscape }),
        ),
      );
    });
  });

  // Both listeners are registered first: the loader shows the dialog and the controller sends the view after this.
  // The dialog also waits for the first presentation, so it never opens unthemed or in the wrong language.
  await Promise.race([hasFirstApplied, delay(FIRST_CONFIGURE_TIMEOUT_MS)]);
  host.emit("overlay.ready", {});
}

// A failure in one part of the presentation never stops the overlay; it is reported by name.
async function attempt(run: () => Promise<string[]>, area: string): Promise<string[]> {
  try {
    return await run();
  } catch {
    return [`${area}: not applied`];
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
