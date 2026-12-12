// Hidden controller frame: owns the credential and the session engine.
import { IntegrationError } from "@openpurchase/core/public";
import {
  createSessionEngine,
  retrievePayment,
  type SessionEngine,
  type SessionSnapshot,
} from "@openpurchase/core/session";
import { createLogger, type Logger, safe } from "@openpurchase/core/telemetry";
import { createIdGenerator } from "@openpurchase/core/lib";

import {
  acceptHostLink,
  acceptSiblingLinks,
  createControllerOverlayLink,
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
import { createCredentialClaim } from "./handlers/credential-claim.js";
import { createErrorMessages } from "./messages/error-messages.js";
import { createPaymentMethodsChangeDetector } from "./handlers/payment-methods-change.js";
import { createPaymentRetrieveHandler } from "./handlers/payment-retrieve.js";
import { createSessionConfirmHandler } from "./handlers/session-confirm.js";
import { createSessionRefreshHandler } from "./handlers/session-refresh.js";
import { createNextActionHost } from "./ports/next-action-host.js";
import { createElementSecureInput } from "./providers/element-secure-input.js";
import { createOverlayPresenter } from "./providers/overlay-presenter.js";
import { createCvcContext } from "./registry/cvc-context.js";
import { createFrameRegistry } from "./registry/frame-registry.js";
import { createOverlayRegistry } from "./registry/overlay-registry.js";
import { createTelemetryTransport, noTelemetry } from "./ports/telemetry-transport.js";

const boot = parseBootParams(location.hash);
if (boot?.runtime === "controller") startController(boot);

function startController(boot: FrameBootParams): void {
  const sdkOrigin = location.origin;
  const nextId = createIdGenerator({ clock: browserClock, random: browserRandom });
  const logger = createControllerLogger(nextId());
  // SECURITY: a frame's type is whatever the host announced with `frame.expect`; never what a frame says about itself.
  const registry = createFrameRegistry();
  const overlayRegistry = createOverlayRegistry();
  const cvcContext = createCvcContext(registry);
  const claimCredential = createCredentialClaim();
  let engine: SessionEngine | undefined;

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
    isExpected: (frameId) => {
      if (!frameId.startsWith("ov_")) return registry.isExpected(frameId);
      const canLink = overlayRegistry.canLink(frameId);
      // SECURITY: one link per announcement; a second hello for the same id never replaces the first.
      if (!canLink) {
        logger.log(
          "security.message_rejected",
          {
            channel: safe("controller-overlay"),
            type: safe("link.hello"),
            reason: safe("unexpected_frame"),
          },
          "WARN",
        );
      }
      return canLink;
    },
    onLink: ({ frameId, port }) => {
      if (frameId.startsWith("ov_")) {
        overlayRegistry.link(frameId, createControllerOverlayLink(port, reportRejection));
        return;
      }
      const link = createElementSiblingLink(port, reportRejection);
      // A new link for a known frame means it reloaded: the registry closes the dead one.
      registry.link(frameId, link);
      link.on("field.state", (state) => {
        cvcContext.onFieldState(frameId, state);
      });
      const frame = registry.linked().find((linked) => linked.frameId === frameId);
      if (frame) cvcContext.sendTo(frame);
      if (engine) sendView(link, engine.snapshot.getState());
    },
  });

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
    const presenter = createOverlayPresenter({ host, registry: overlayRegistry });

    host.handle("session.init", async (request) => {
      // One engine per frame: a second engine would leak and mix its snapshots with the first.
      claimCredential("session.init was already called, or this frame retrieved a payment.");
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
          presenter,
        },
        allowLocalHttp: __OP_ALLOW_LOCAL_API__,
        sdkOrigin,
        nextId,
        logger,
        secureInput: createElementSecureInput({
          registry,
          nextId,
          messages: createErrorMessages(request.locale),
          onInvalid: (frameId) => {
            host.emit("frame.focus", { frameId });
          },
        }),
      });
      // `OpError` is a value; thrown here it crosses the link and rejects initPaymentSession.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      if (!result.ok) throw result.error;
      engine = result.value;
      const hasListsChanged = createPaymentMethodsChangeDetector(engine.snapshot.getState());
      engine.snapshot.subscribe((snapshot) => {
        host.emit("session.snapshot", snapshot);
        // After the snapshot, so the loader's mirror already holds the new lists.
        if (hasListsChanged(snapshot)) host.emit("session.event", { type: "paymentmethodschange" });
        for (const { link } of registry.linked()) sendView(link, snapshot);
      });
      return engine.snapshot.getState();
    });

    // SECURITY: a credential-carrying message like session.init; the shared claim keeps it to one use per frame.
    host.handle(
      "payment.retrieve",
      createPaymentRetrieveHandler({
        claimCredential: () => {
          claimCredential(
            "payment.retrieve needs a fresh frame: this one already took a credential.",
          );
        },
        isAllowedApiOrigin,
        retrieve: retrievePayment,
        base: {
          client: { version: __OP_VERSION__, source: "hyperswitch-web", platform: "web" },
          ports: { http: createFetchHttp(), clock: browserClock, device: browserDevice },
          nextId,
          logger,
        },
      }),
    );

    host.handle("overlay.expect", ({ frameId }) => {
      overlayRegistry.expect(frameId);
      return {};
    });

    host.handle("frame.expect", ({ frameId, elementType, isSavedCvc }) => {
      registry.expect(frameId, { type: elementType, isSavedCvc });
      return {};
    });

    host.handle(
      "session.confirm",
      createSessionConfirmHandler(
        () => engine,
        registry,
        () => {
          presenter.release();
        },
      ),
    );

    host.handle(
      "session.refresh",
      createSessionRefreshHandler(() => engine),
    );

    host.on("frame.gone", ({ frameId }) => {
      siblingLinks.forget(frameId);
      overlayRegistry.forget(frameId);
      const gone = registry.forget(frameId);
      if (gone?.type === "cardNumber") cvcContext.clear();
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
