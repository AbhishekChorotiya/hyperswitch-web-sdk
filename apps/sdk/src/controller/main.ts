import { IntegrationError } from "@hyperswitch/core/public";
import { createSessionEngine } from "@hyperswitch/core/session";
import type { SessionEngine, SessionSnapshot } from "@hyperswitch/core/session";
import { createLogger, safe } from "@hyperswitch/core/telemetry";
import type { Logger } from "@hyperswitch/core/telemetry";
import { createIdGenerator } from "@hyperswitch/core/lib";

import { isAllowedApiOrigin } from "../shared/api-origin.js";
import { parseBootParams } from "../shared/protocol/boot-params.js";
import type { FrameBootParams } from "../shared/protocol/boot-params.js";
import { acceptHostLink, acceptSiblingLinks } from "../shared/protocol/handshake.js";
import { createElementSiblingLink, createHostLink } from "../shared/protocol/links.js";
import type { ElementSiblingLink } from "../shared/protocol/links.js";
import type { RejectedMessage } from "../shared/protocol/rpc-channel.js";
import { browserClock, browserDevice, browserRandom } from "./ports/browser-ports.js";
import { createFetchHttp } from "./ports/fetch-http.js";
import { createTelemetryTransport, noTelemetry } from "./ports/telemetry-transport.js";

// Hidden controller frame: owns the credential and the session engine (doc 02 §3, doc 25 §3).
const boot = parseBootParams(location.hash);
if (boot?.runtime === "controller") startController(boot);

function startController(boot: FrameBootParams): void {
  // Element and overlay frames come from the same origin as this frame.
  const sdkOrigin = location.origin;
  const nextId = createIdGenerator({ clock: browserClock, random: browserRandom });
  const logger = createControllerLogger(nextId());
  const expectedFrames = new Set<string>();
  const siblings = new Map<string, ElementSiblingLink>();
  let engine: SessionEngine | undefined;
  let isInitStarted = false;

  const reportRejection = ({ channel, type, reason }: RejectedMessage): void => {
    logger.log(
      "security.message_rejected",
      { channel: safe(channel), type: safe(type), reason: safe(reason) },
      "WARN",
    );
  };
  const sendView = (link: ElementSiblingLink, snapshot: SessionSnapshot): void => {
    link.emit("session.view", { sessionId: snapshot.id, state: snapshot.state });
  };

  // Telemetry must survive the page going away (doc 08 §7).
  const flushOnHide = (): void => {
    if (document.visibilityState === "hidden") logger.flush({ isUnloading: true });
  };
  document.addEventListener("visibilitychange", flushOnHide);
  window.addEventListener("pagehide", () => {
    logger.flush({ isUnloading: true });
  });

  const siblingLinks = acceptSiblingLinks(boot, {
    sdkOrigin,
    isExpected: (frameId) => expectedFrames.has(frameId),
    onLink: ({ frameId, port }) => {
      // A new link for a known frame means it reloaded: the old port is dead.
      siblings.get(frameId)?.close();
      const link = createElementSiblingLink(port, reportRejection);
      siblings.set(frameId, link);
      if (engine) sendView(link, engine.snapshot.getState());
    },
  });

  acceptHostLink(boot).then(
    (port) => {
      linkToHost(port);
    },
    () => {
      logger.log(
        "security.host_origin_mismatch",
        { "hyperswitch.runtime": safe("controller") },
        "WARN",
      );
    },
  );

  // Removing this frame ends the session: `pagehide` above flushes telemetry (doc 05 §9).
  function linkToHost(port: MessagePort): void {
    const host = createHostLink(port, reportRejection);

    host.handle("session.init", async (request) => {
      // One engine per frame: a second engine would leak and mix its snapshots with the first.
      if (isInitStarted) {
        throw new IntegrationError("invalid_option", "session.init was already called.");
      }
      isInitStarted = true;
      // SECURITY: the credential goes to this origin; never trust the loader's check alone.
      if (!isAllowedApiOrigin(request.apiBaseUrl)) {
        throw new IntegrationError("invalid_option", "Hyper(): `apiBaseUrl` must be https.");
      }
      const result = await createSessionEngine({
        publishableKey: request.publishableKey,
        credential: {
          clientSecret: request.clientSecret,
          sdkAuthorization: request.sdkAuthorization,
        },
        apiBaseUrl: request.apiBaseUrl,
        locale: request.locale,
        client: { version: __HS_VERSION__, source: "hyperswitch-web", platform: "web" },
        ports: { http: createFetchHttp(), clock: browserClock, device: browserDevice },
        nextId,
        logger,
      });
      // `HyperError` is a value; thrown here it crosses the link and rejects initPaymentSession.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      if (!result.ok) throw result.error;
      engine = result.value;
      engine.snapshot.subscribe((snapshot) => {
        host.emit("session.snapshot", snapshot);
        for (const link of siblings.values()) sendView(link, snapshot);
      });
      return engine.snapshot.getState();
    });

    host.handle("frame.expect", ({ frameId }) => {
      expectedFrames.add(frameId);
      return {};
    });

    host.on("frame.gone", ({ frameId }) => {
      expectedFrames.delete(frameId);
      siblingLinks.forget(frameId);
      siblings.get(frameId)?.close();
      siblings.delete(frameId);
    });
  }
}

function createControllerLogger(sessionId: string): Logger {
  return createLogger({
    clock: browserClock,
    random: browserRandom,
    transport: __HS_TELEMETRY_ENDPOINT__
      ? createTelemetryTransport(__HS_TELEMETRY_ENDPOINT__)
      : noTelemetry,
    sessionId,
    level: "INFO",
    resource: {
      "service.name": "hyperswitch-web",
      "service.version": __HS_VERSION__,
      "telemetry.sdk.language": "webjs",
    },
  });
}
