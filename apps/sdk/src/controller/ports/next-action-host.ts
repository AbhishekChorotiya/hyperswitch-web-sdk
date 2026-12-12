// NextActionHost for the controller: navigation through the loader, device data collection in a hidden nested frame.
import type {
  ClockPort,
  DdcOutcome,
  NavigationReason,
  NextActionHost,
} from "@openpurchase/core/ports";
import { type Logger, safe } from "@openpurchase/core/telemetry";
import * as z from "zod/mini";

import {
  type createHostLink,
  type ForeignRejection,
  listenToForeignWindow,
} from "../../shared/index.js";

const NAVIGATE_TIMEOUT_MS = 5000;
const MAX_MESSAGE_BYTES = 8192;

// The backend page posts this; only the redirect shape is read, the rest is ignored.
const ddcMessageSchema = z.strictObject({
  next_action: z.looseObject({
    type: z.literal("redirect_to_url"),
    url: z.string().check(z.maxLength(4096)),
    redirect_mode: z.enum(["required", "if_required"]),
  }),
});

export function createNextActionHost(deps: {
  link: Pick<ReturnType<typeof createHostLink>, "request">;
  clock: ClockPort;
  logger: Logger;
  sdkOrigin: string;
}): NextActionHost {
  const { link, clock, logger, sdkOrigin } = deps;

  return {
    async navigate(url: string, reason: NavigationReason) {
      try {
        const answer = await link.request(
          "navigate.request",
          { url, reason },
          { timeoutMs: NAVIGATE_TIMEOUT_MS },
        );
        return { accepted: answer.accepted };
      } catch {
        return { accepted: false };
      }
    },

    runDdc(url, { timeoutMs, signal }) {
      if (signal.aborted) return Promise.resolve<DdcOutcome>({ kind: "aborted" });
      let origin: string;
      try {
        origin = new URL(url).origin;
      } catch {
        return Promise.resolve<DdcOutcome>({ kind: "frame_error" });
      }
      // SECURITY: a frame on the SDK origin would share the controller's origin and its credential.
      if (origin === sdkOrigin) {
        logger.log(
          "security.url_rejected",
          { context: safe("ddc_iframe"), reason: safe("sdk_origin") },
          "WARN",
        );
        return Promise.resolve<DdcOutcome>({ kind: "frame_error" });
      }

      return new Promise<DdcOutcome>((resolve) => {
        const run = new AbortController();
        const reported = new Set<ForeignRejection>();
        const iframe = document.createElement("iframe");

        const finish = (outcome: DdcOutcome): void => {
          if (run.signal.aborted) return;
          run.abort();
          clock.clearTimeout(timer);
          signal.removeEventListener("abort", onAbort);
          iframe.remove();
          resolve(outcome);
        };
        const onAbort = (): void => {
          finish({ kind: "aborted" });
        };

        iframe.setAttribute(
          "sandbox",
          // SECURITY: forms for the page's auto-submit; never popups or top navigation.
          "allow-scripts allow-same-origin allow-forms",
        );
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

        // The window exists once attached; the listener is ready before any page can post.
        document.body.append(iframe);
        listenToForeignWindow({
          source: iframe.contentWindow,
          origins: [origin],
          schema: ddcMessageSchema,
          maxBytes: MAX_MESSAGE_BYTES,
          signal: run.signal,
          onMessage: ({ next_action: action }) => {
            finish({ kind: "message", redirectMode: action.redirect_mode, url: action.url });
          },
          onReject: (reason) => {
            if (reported.has(reason)) return;
            reported.add(reason);
            logger.log(
              "security.message_rejected",
              { channel: safe("ddc"), type: safe("ddc_message"), reason: safe(reason) },
              "WARN",
            );
          },
        });
        iframe.setAttribute("src", url);
      });
    },
  };
}
