// Moves keyboard focus to the first invalid input after a failed submit (WCAG 3.3.1, doc 16 §5).

/** Focuses the first input marked `aria-invalid="true"`; returns whether one was found. */
export function focusFirstInvalid(inputs: readonly (HTMLInputElement | null)[]): boolean {
  const first = inputs.find((input) => input?.getAttribute("aria-invalid") === "true");
  first?.focus();
  return first !== undefined;
}
