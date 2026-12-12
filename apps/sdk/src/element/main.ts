// Element frame runtime: links to the host and controller, then renders the card element once the session is ready.
import { type ComponentProps, createElement, createRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import {
  configureLocale,
  I18nProvider,
  mergePresentation,
  type Presentation,
  readPresentation,
  setDocumentLocale,
} from "../shared/i18n/index.js";
import {
  acceptHostLink,
  connectToController,
  createControllerSiblingLink,
  createElementHostLink,
  type FrameBootParams,
  parseBootParams,
} from "../shared/index.js";
import type { ThemeApplier } from "../shared/theme/index.js";
import { CardElement, type CardElementHandle } from "./card/card-element.jsx";
import type { CardChange } from "./card/card-fields.js";
import { markSensitive } from "@openpurchase/core/lib";
import { SplitFieldElement, type SplitFieldHandle } from "./card/split-field-element.jsx";
import type { CvcContext } from "./card/split-field-rules.js";

// The frame renders after the loader's first `element.configure`; this only bounds the wait if it never comes.
const FIRST_CONFIGURE_TIMEOUT_MS = 1000;
const MAX_WARNINGS = 20;
const MAX_WARNING_LENGTH = 120;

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
  // The right lang and dir before the first paint; `element.configure` refines the tag.
  if (boot.locale) setDocumentLocale(document, boot.locale);
  // The theme chunk downloads in parallel with the host link, and is awaited only when something needs theming.
  const themeModule = import("../shared/theme/index.js");
  const [hostPort, controllerPort] = await Promise.all([
    acceptHostLink(boot),
    connectToController(boot, { sdkOrigin: location.origin }),
  ]);
  const host = createElementHostLink(hostPort);
  const controller = createControllerSiblingLink(controllerPort);
  const options = boot.options ?? {};
  let presentation: Presentation = {};
  let theme: ThemeApplier | undefined;
  let remeasure: (() => void) | undefined;
  let applying: Promise<void> = Promise.resolve();
  let resolveFirst: () => void = () => undefined;
  const hasFirstApplied = new Promise<void>((resolve) => {
    resolveFirst = resolve;
  });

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

  // Both listeners are registered in the same turn as the link, so the loader's first message is never missed.
  host.on("element.configure", (payload) => {
    schedule(readPresentation(payload), true);
  });
  host.on("element.update", (payload) => {
    schedule(readPresentation(payload), false);
  });

  // Updates apply one after another, so a slow catalog or font cannot be overtaken by a later change.
  function schedule(received: Presentation, isConfigure: boolean): void {
    presentation = isConfigure ? received : mergePresentation(presentation, received);
    const next = presentation;
    const hasLocale = isConfigure || "locale" in received || "localeOverrides" in received;
    const hasTheme = isConfigure || "appearance" in received || "fonts" in received;
    applying = applying.then(async () => {
      const issues: string[] = [];
      if (hasLocale) issues.push(...(await attempt(() => configureLocale(document, next), "i18n")));
      if (hasTheme && (theme || next.appearance !== undefined || next.fonts !== undefined)) {
        issues.push(
          ...(await attempt(async () => {
            const { createThemeApplier } = await themeModule;
            theme ??= createThemeApplier(document, __OP_FONT_ORIGINS__);
            return theme.apply(next);
          }, "appearance")),
        );
      }
      report(issues);
      remeasure?.();
      resolveFirst();
    });
  }

  function report(issues: string[]): void {
    if (issues.length === 0) return;
    // SECURITY: warnings carry names only, never merchant values; they are capped like the wire schema.
    const warnings = issues
      .slice(0, MAX_WARNINGS)
      .map((issue) => issue.slice(0, MAX_WARNING_LENGTH));
    for (const warning of warnings) console.warn(`OpenPurchase: ${warning}`);
    host.emit("element.warnings", { warnings });
  }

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
      root?.render(createElement(I18nProvider, null, element));
    });
  };

  controller.on("field.context", (next) => {
    context = next;
    render();
  });

  let isStarting = false;
  controller.on("session.view", (view) => {
    // SECURITY: secure fields clear after a successful payment (doc 09 §4).
    if (view.state === "completed") active.current?.clear();
    if (root || isStarting) return;
    isStarting = true;
    // Rendering waits for the first presentation, so the element never shows unthemed or in the wrong language.
    void Promise.race([hasFirstApplied, delay(FIRST_CONFIGURE_TIMEOUT_MS)]).then(() => {
      root = createRoot(rootNode);
      render();
      remeasure = observeHeight(rootNode, (height) => {
        host.emit("element.resize", { height });
      });
      document.fonts.addEventListener("loadingdone", remeasure);
      host.emit("element.ready", {});
    });
  });
}

// A failure in one part of the presentation never stops the element; it is reported by name.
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

// The iframe cannot size itself, so the host is told the content height.
function observeHeight(node: HTMLElement, onHeight: (height: number) => void): () => void {
  let last = -1;
  const report = (): void => {
    const height = Math.min(Math.ceil(node.getBoundingClientRect().height), 2000);
    if (height === last) return;
    last = height;
    onHeight(height);
  };
  new ResizeObserver(report).observe(node);
  report();
  return report;
}
