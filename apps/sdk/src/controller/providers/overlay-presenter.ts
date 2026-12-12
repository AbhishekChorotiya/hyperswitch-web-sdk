// NextActionPresenter for the web: shows 3DS challenge and frame redirect views in the loader's overlay frame.
import type {
  NextActionPresenter,
  NextActionView,
  PresenterOutcome,
} from "@openpurchase/core/ports";

import type { createHostLink } from "../../shared/index.js";
import type { OverlayRegistry } from "../registry/overlay-registry.js";

// The loader waits for the frame to load and link (up to 30 s + 10 s + 10 s) before it answers.
const OVERLAY_REQUEST_TIMEOUT_MS = 60_000;

const hasAborted = (signal: AbortSignal): boolean => signal.aborted;

export interface OverlayPresenter extends NextActionPresenter {
  /** The confirm is over: the loader removes the overlay. Safe to call when none was shown. */
  release(): void;
}

export function createOverlayPresenter(deps: {
  host: Pick<ReturnType<typeof createHostLink>, "request" | "emit">;
  registry: OverlayRegistry;
}): OverlayPresenter {
  const { host, registry } = deps;
  let hasRequested = false;
  const dismissed: PresenterOutcome = { type: "dismissed", reason: "close" };

  return {
    async present(view: NextActionView, { signal }) {
      if (signal.aborted) return dismissed;
      // Set before the request: a request that timed out may still have created the frame.
      hasRequested = true;
      try {
        const answer = await host.request(
          "overlay.request",
          { view: view.type },
          { signal, timeoutMs: OVERLAY_REQUEST_TIMEOUT_MS },
        );
        const overlay = registry.current();
        if (!answer.accepted || !overlay || hasAborted(signal)) return dismissed;
        return await new Promise<PresenterOutcome>((resolve) => {
          const stop = (): void => {
            off();
            signal.removeEventListener("abort", onAbort);
          };
          const onAbort = (): void => {
            stop();
            resolve(dismissed);
          };
          const off = overlay.link.on("view.outcome", (outcome) => {
            stop();
            resolve(outcome);
          });
          signal.addEventListener("abort", onAbort);
          // SECURITY: the creq goes only on this link, after the overlay's own link is up.
          overlay.link.emit("view.show", view);
        });
      } catch {
        // A request that failed or timed out means no view; the engine reconciles instead.
        return dismissed;
      }
    },

    release() {
      if (!hasRequested) return;
      hasRequested = false;
      const overlay = registry.current();
      if (overlay) registry.forget(overlay.frameId);
      host.emit("overlay.release", {});
    },
  };
}
