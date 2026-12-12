// The 3DS challenge: a nested frame that receives the creq through an auto-posted form.
import type { BackendMessage, NextActionView } from "@openpurchase/core/ports";
import { revealSensitive } from "@openpurchase/core/lib";

import { useMessage } from "../shared/i18n/index.js";
import { NestedFrame } from "./nested-frame.jsx";
import { postFormToFrame } from "./post-form.js";

type ChallengeView = Extract<NextActionView, { type: "three_ds_challenge" }>;

export function ThreeDsChallengeFrame(props: {
  view: ChallengeView;
  onMessage: (message: BackendMessage) => void;
  onLoadRefused: () => void;
}) {
  const { view, onMessage, onLoadRefused } = props;
  const text = useMessage();
  const { url, fieldName, value } = view.request;
  return (
    <NestedFrame
      title={text("overlay.frame.three_ds_challenge")}
      origins={view.messageOrigins}
      load={(frame) =>
        postFormToFrame({ url, fieldName, value: revealSensitive(value), target: frame.name })
      }
      onMessage={onMessage}
      onLoadRefused={onLoadRefused}
    />
  );
}
