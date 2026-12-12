import type { Appearance, ElementsOptions } from "@openpurchase/js";

import { elements, input, showIn, value } from "./dom.js";

export const SAMPLE_APPEARANCE: Appearance = {
  parts: {
    "input:focus-visible": { borderColor: "{color.focus.ring}", borderWidth: 2 },
    label: { fontWeight: 600 },
  },
};

// Reads the editor and the locale select; undefined (with a message) when the JSON is not an object.
export const readElementsOptions = (): ElementsOptions | undefined => {
  const { appearanceForm, appearanceStatus } = elements;
  const text = input(appearanceForm, "appearance")?.value ?? "{}";
  const locale = value(appearanceForm, "locale");
  try {
    const parsed: unknown = JSON.parse(text.trim() === "" ? "{}" : text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      showIn(appearanceStatus, "The appearance must be a JSON object.");
      return undefined;
    }
    return { appearance: parsed, ...(locale !== "" && { locale }) };
  } catch (error) {
    showIn(appearanceStatus, `Invalid JSON: ${String(error)}`);
    return undefined;
  }
};
