import { createSessionEngine } from "@hyperswitch/core/session";
import type { SessionEngine, SessionSnapshot } from "@hyperswitch/core/session";

import { parseBootParams } from "../shared/protocol/boot-params.js";
import { acceptHostLink } from "../shared/protocol/handshake.js";
import { createElementSiblingLink, createHostLink } from "../shared/protocol/links.js";
import type { ElementSiblingLink } from "../shared/protocol/links.js";
import { acceptSiblingLinks } from "../shared/protocol/sibling-handshake.js";

// Hidden controller frame: owns the credential and the session engine (doc 02 §3, doc 25 §3).
const boot = parseBootParams(location.hash);

if (boot?.runtime === "controller") {
  // Element and overlay frames come from the same origin as this frame.
  const sdkOrigin = location.origin;
  const expectedFrames = new Set<string>();
  const siblings = new Map<string, ElementSiblingLink>();
  let engine: SessionEngine | undefined;

  const sendView = (link: ElementSiblingLink, snapshot: SessionSnapshot): void => {
    link.emit("session.view", { sessionId: snapshot.id, state: snapshot.state });
  };

  const stopAccepting = acceptSiblingLinks(boot, {
    sdkOrigin,
    isExpected: (frameId) => expectedFrames.has(frameId),
    onLink: ({ frameId, port }) => {
      // A new link for a known frame means it reloaded: the old port is dead.
      siblings.get(frameId)?.close();
      const link = createElementSiblingLink(port);
      siblings.set(frameId, link);
      if (engine) sendView(link, engine.getSnapshot());
    },
  });

  void acceptHostLink(boot).then((port) => {
    const host = createHostLink(port);

    host.handle("session.init", ({ publishableKey, clientSecret, sdkAuthorization }) => {
      engine?.destroy();
      engine = createSessionEngine({
        publishableKey,
        credential: { clientSecret, sdkAuthorization },
      });
      engine.subscribe((snapshot) => {
        host.emit("session.snapshot", snapshot);
        for (const link of siblings.values()) sendView(link, snapshot);
      });
      return engine.getSnapshot();
    });

    host.handle("frame.expect", ({ frameId }) => {
      expectedFrames.add(frameId);
      return {};
    });

    host.on("frame.gone", ({ frameId }) => {
      expectedFrames.delete(frameId);
      siblings.get(frameId)?.close();
      siblings.delete(frameId);
    });

    host.on("session.destroy", () => {
      engine?.destroy();
      stopAccepting();
      for (const link of siblings.values()) link.close();
      siblings.clear();
      host.close();
    });
  });
}
