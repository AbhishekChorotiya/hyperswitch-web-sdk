// Hidden controller frame: owns the credential and the session engine.
import { IntegrationError } from "@openpurchase/core/public";
import {
  createSessionEngine,
  ERROR_MESSAGES_EN,
  type SessionEngine,
  type SessionSnapshot,
} from "@openpurchase/core/session";
import { createLogger, type Logger, safe } from "@openpurchase/core/telemetry";
import { createIdGenerator } from "@openpurchase/core/lib";

import {
  acceptHostLink,
  acceptSiblingLinks,
  createElementSiblingLink,
  createHostLink,
  type ElementSiblingLink,
  type FrameBootParams,
  isAllowedApiOrigin,
  parseBootParams,
  type RejectedMessage,
} from "../shared/index.js";
import { browserClock, browserDevice, browserRandom } from "./ports/browser-ports.js";
import { createFetchHttp } from "./ports/fetch-http.js";
import { createSessionConfirmHandler } from "./handlers/session-confirm.js";
import { createNextActionHost } from "./ports/next-action-host.js";
import { createElementSecureInput } from "./providers/element-secure-input.js";
import { createTelemetryTransport, noTelemetry } from "./ports/telemetry-transport.js";

const boot = parseBootParams(location.hash);
if (boot?.runtime === "controller") startController(boot);

function startController(boot: FrameBootParams): void {
  const sdkOrigin = location.origin;
  const nextId = createIdGenerator({ clock: browserClock, random: browserRandom });
  const logger = createControllerLogger(nextId());
  // SECURITY: the card frame is whichever frame the host announced with `frame.expect`; never what a frame says about itself.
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

  // Telemetry must survive the page going away.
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

  // `frame.expect` carries only `card` today, so every expected element frame is the card element.
  const getCardLink = (): ElementSiblingLink | undefined => {
    for (const frameId of expectedFrames) {
      const link = siblings.get(frameId);
      if (link) return link;
    }
    return undefined;
  };

  void linkToHost();

  async function linkToHost(): Promise<void> {
    let port: MessagePort;
    try {
      port = await acceptHostLink(boot);
    } catch {
      logger.log(
        "security.host_origin_mismatch",
        { "openpurchase.runtime": safe("controller") },
        "WARN",
      );
      return;
    }
    const host = createHostLink(port, reportRejection);

    host.handle("session.init", async (request) => {
      // One engine per frame: a second engine would leak and mix its snapshots with the first.
      if (isInitStarted) {
        throw new IntegrationError("invalid_option", "session.init was already called.");
      }
      isInitStarted = true;
      // SECURITY: the credential goes to this origin; never trust the loader's check alone.
      if (!isAllowedApiOrigin(request.apiBaseUrl)) {
        throw new IntegrationError(
          "invalid_option",
          "OpenPurchase(): `apiBaseUrl` must be one of this SDK build's API origins (`OP_API_ORIGINS`).",
        );
      }
      const result = await createSessionEngine({
        publishableKey: request.publishableKey,
        credential: {
          clientSecret: request.clientSecret,
          sdkAuthorization: request.sdkAuthorization,
        },
        apiBaseUrl: request.apiBaseUrl,
        locale: request.locale,
        client: { version: __OP_VERSION__, source: "hyperswitch-web", platform: "web" },
        ports: {
          http: createFetchHttp(),
          clock: browserClock,
          device: browserDevice,
          host: createNextActionHost({ link: host, clock: browserClock, logger, sdkOrigin }),
        },
        allowLocalHttp: __OP_ALLOW_LOCAL_API__,
        sdkOrigin,
        nextId,
        logger,
        secureInput: createElementSecureInput({
          getCardLink,
          nextId,
          messages: (code) => ERROR_MESSAGES_EN[code],
        }),
      });
      // `OpError` is a value; thrown here it crosses the link and rejects initPaymentSession.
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

    host.handle(
      "session.confirm",
      createSessionConfirmHandler(() => engine),
    );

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
    transport: __OP_TELEMETRY_ENDPOINT__
      ? createTelemetryTransport(__OP_TELEMETRY_ENDPOINT__)
      : noTelemetry,
    sessionId,
    level: "INFO",
    resource: {
      "service.name": "openpurchase-web",
      "service.version": __OP_VERSION__,
      "telemetry.sdk.language": "webjs",
    },
  });
}
