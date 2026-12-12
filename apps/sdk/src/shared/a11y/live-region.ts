// A polite, visually hidden live region that announces submit-time error summaries to screen readers.

let region: HTMLElement | undefined;

/** Announces `text` politely; created on first use so importing this file never touches the DOM. */
export function announce(text: string): void {
  if (!region?.isConnected) {
    region = document.createElement("div");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("role", "status");
    // Tailwind's `sr-only` hides it visually without a style attribute (CSP `style-src 'self'`).
    region.className = "sr-only";
    document.body.append(region);
  }
  region.textContent = text;
}
