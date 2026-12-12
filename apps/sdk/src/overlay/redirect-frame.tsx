// The frame redirect: a nested frame that loads the redirect URL and waits for the backend's message.
import type { BackendMessage, NextActionView } from "@openpurchase/core/ports";

import { useMessage } from "../shared/i18n/index.js";
import { NestedFrame } from "./nested-frame.jsx";
import { isFrameUrl } from "./post-form.js";

type RedirectView = Extract<NextActionView, { type: "redirect" }>;

export function RedirectFrame(props: {
  view: RedirectView;
  onMessage: (message: BackendMessage) => void;
  onLoadRefused: () => void;
}) {
  const { view, onMessage, onLoadRefused } = props;
  const text = useMessage();
  return (
    <NestedFrame
      title={text("overlay.frame.redirect")}
      origins={view.messageOrigins}
      load={(frame) => {
        // SECURITY: http(s) only; the engine already applied the URL policy.
        if (!isFrameUrl(view.url)) return false;
        frame.src = view.url;
        return true;
      }}
      onMessage={onMessage}
      onLoadRefused={onLoadRefused}
    />
  );
}
