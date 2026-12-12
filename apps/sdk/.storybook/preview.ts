// Storybook preview: loads the same Tailwind entry stylesheet the SDK frames use.
import type { Preview } from "@storybook/react-vite";

import "../src/shared/styles/tailwind.css";

const preview: Preview = {
  // Accessibility violations fail a story instead of only showing in the panel.
  parameters: { layout: "padded", a11y: { test: "error" } },
};

export default preview;
