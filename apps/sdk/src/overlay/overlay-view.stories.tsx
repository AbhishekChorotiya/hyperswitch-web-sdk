// Storybook stories for the overlay views: challenge, frame redirect, the stalled hint and the dismissed state.
import { markSensitive } from "@openpurchase/core/lib";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { OverlayView } from "./overlay-view.jsx";

// A path on the Storybook origin: the nested frame shows a harmless page instead of a real ACS.
const blankPage = `${window.location.origin}/op-story-blank`;

const meta = {
  title: "overlay/OverlayView",
  component: OverlayView,
  parameters: { layout: "fullscreen" },
  args: {
    onOutcome: fn(),
    subscribeEscape: () => () => undefined,
    view: {
      type: "three_ds_challenge",
      request: { url: blankPage, fieldName: "creq", value: markSensitive("story-creq") },
      messageOrigins: [window.location.origin],
    },
  },
} satisfies Meta<typeof OverlayView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ThreeDsChallenge: Story = {};

export const FrameRedirect: Story = {
  args: {
    view: {
      type: "redirect",
      url: blankPage,
      target: "frame",
      messageOrigins: [window.location.origin],
    },
  },
};

// A clock that fires at once stands in for the 60 s wait.
export const FrameRedirectStalled: Story = {
  args: {
    ...FrameRedirect.args,
    clock: {
      setTimeout: (callback) => {
        queueMicrotask(callback);
        return 0;
      },
      clearTimeout: () => undefined,
    },
  },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("status")).toHaveTextContent(
      "taking longer than expected",
    );
  },
};

export const Dismissed: Story = {
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Close" }));
    await expect(args.onOutcome).toHaveBeenCalledWith({ type: "dismissed", reason: "close" });
    await expect(within(canvasElement).getByRole("status")).toHaveTextContent(
      "Confirming your payment",
    );
  },
};
