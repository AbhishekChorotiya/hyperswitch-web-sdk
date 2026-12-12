// Shared runner for the controller's hidden frames: 3DS method, hidden authorize and hidden_iframe steps.
import type { ClockPort } from "@openpurchase/core/ports";
import { type Logger, safe } from "@openpurchase/core/telemetry";
import type * as z from "zod/mini";

import {
  type ForeignRejection,
  frameUrlRejection,
  listenToForeignWindow,
  randomHex,
} from "../../shared/index.js";

export type HiddenFrameOutcome<T> =
  // The frame loaded (completion `load`).
  | { readonly kind: "completed" }
  | { readonly kind: "message"; readonly data: T }
  | { readonly kind: "timeout" }
  | { readonly kind: "frame_error" }
  | { readonly kind: "aborted" };

export interface HiddenFrameOptions<S extends z.ZodMiniType> {
  readonly url: string;
  // POST `{ [fieldName]: value }` to `url` from a form targeting the frame; without it the frame loads `url` with a GET.
  readonly form?: { readonly fieldName: string; readonly value: string };
  readonly completion:
    | { readonly kind: "load" }
    | {
        readonly kind: "message";
        readonly schema: S;
        readonly origins: readonly string[];
        readonly maxBytes: number;
      };
  // Telemetry label for rejected URLs and messages; never a value from the backend.
  readonly channel: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

// Not a real navigation: the empty frame every new iframe starts with.
function isInitialBlank(iframe: HTMLIFrameElement): boolean {
  try {
    return iframe.contentWindow?.location.href === "about:blank";
  } catch {
    // A cross-origin window refuses the read: the frame has navigated to the real page.
    return false;
  }
}

export function runHiddenFrame<S extends z.ZodMiniType>(
  deps: { clock: ClockPort; logger: Logger; sdkOrigin: string },
  options: HiddenFrameOptions<S>,
): Promise<HiddenFrameOutcome<z.output<S>>> {
  const { clock, logger, sdkOrigin } = deps;
  const { url, form: formData, completion, channel, timeoutMs, signal } = options;
  type Outcome = HiddenFrameOutcome<z.output<S>>;
  if (signal.aborted) return Promise.resolve<Outcome>({ kind: "aborted" });
  // SECURITY: defence in depth next to core's URL policy; a frame on the SDK origin would share
  // the controller's origin and its credential.
  const rejection = frameUrlRejection(url, sdkOrigin);
  if (rejection !== undefined) {
    logger.log(
      "security.url_rejected",
      { context: safe(channel), reason: safe(rejection) },
      "WARN",
    );
    return Promise.resolve<Outcome>({ kind: "frame_error" });
  }

  return new Promise<Outcome>((resolve) => {
    const run = new AbortController();
    const reported = new Set<ForeignRejection>();
    const iframe = document.createElement("iframe");
    const frameName = `op-hf-${randomHex(8)}`;
    const form = formData ? document.createElement("form") : undefined;

    const finish = (outcome: Outcome): void => {
      if (run.signal.aborted) return;
      run.abort();
      clock.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      form?.remove();
      iframe.remove();
      resolve(outcome);
    };
    const onAbort = (): void => {
      finish({ kind: "aborted" });
    };

    iframe.name = frameName;
    // SECURITY: forms for the page's auto-submit; never popups or top navigation.
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("tabindex", "-1");
    iframe.setAttribute("title", "");
    iframe.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
    iframe.addEventListener("error", () => {
      finish({ kind: "frame_error" });
    });
    signal.addEventListener("abort", onAbort);
    const timer = clock.setTimeout(() => {
      finish({ kind: "timeout" });
    }, timeoutMs);

    document.body.append(iframe);
    // The window exists once attached; the listener is ready before any page can post.
    if (completion.kind === "message") {
      listenToForeignWindow({
        source: iframe.contentWindow,
        origins: completion.origins,
        schema: completion.schema,
        maxBytes: completion.maxBytes,
        signal: run.signal,
        onMessage: (data) => {
          finish({ kind: "message", data });
        },
        onReject: (reason) => {
          if (reported.has(reason)) return;
          reported.add(reason);
          logger.log(
            "security.message_rejected",
            { channel: safe(channel), type: safe("frame_message"), reason: safe(reason) },
            "WARN",
          );
        },
      });
    }

    if (form && formData) {
      form.method = "post";
      form.action = url;
      form.target = frameName;
      form.hidden = true;
      form.setAttribute("rel", "noreferrer");
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = formData.fieldName;
      field.value = formData.value;
      form.append(field);
      // Attached first: a form outside the document may not submit in Firefox.
      document.body.append(form);
      form.submit();
    } else {
      iframe.setAttribute("src", url);
    }
    // SECURITY: armed only after the navigation started, so the frame's initial about:blank load never completes the step.
    if (completion.kind === "load") {
      iframe.addEventListener("load", () => {
        if (!isInitialBlank(iframe)) finish({ kind: "completed" });
      });
    }
  });
}
