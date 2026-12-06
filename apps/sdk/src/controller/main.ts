import { createSessionEngine } from "@hyperswitch/core/session";
import type { SessionEngine } from "@hyperswitch/core/session";

import { parseBootParams } from "../shared/protocol/boot-params.js";
import { acceptHostLink } from "../shared/protocol/handshake.js";
import { createHostLink } from "../shared/protocol/host-link.js";

// Hidden controller frame: owns the credential and the session engine (doc 02 §3, doc 25 §3).
const boot = parseBootParams(location.hash);

if (boot?.runtime === "controller") {
  void acceptHostLink(boot).then((port) => {
    const link = createHostLink(port);
    let engine: SessionEngine | undefined;

    link.handle("session.init", ({ publishableKey, clientSecret, sdkAuthorization }) => {
      engine?.destroy();
      engine = createSessionEngine({
        publishableKey,
        credential: { clientSecret, sdkAuthorization },
      });
      engine.subscribe((snapshot) => {
        link.emit("session.snapshot", snapshot);
      });
      return engine.getSnapshot();
    });

    link.on("session.destroy", () => {
      engine?.destroy();
      link.close();
    });
  });
}
