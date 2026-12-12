// Locks the page's scroll while an overlay is open; a counter lets overlapping locks share one saved value.
// iOS Safari ignores `overflow: hidden` on the root, so the page may still scroll behind the overlay there.
let locks = 0;
let saved: { readonly value: string; readonly priority: string } | undefined;

/** Returns the function that releases this lock (idempotent); the page is restored when the last lock is released. */
export function lockScroll(root: HTMLElement): () => void {
  if (locks === 0) {
    saved = {
      value: root.style.getPropertyValue("overflow"),
      priority: root.style.getPropertyPriority("overflow"),
    };
    // `important` so a merchant stylesheet rule cannot win.
    root.style.setProperty("overflow", "hidden", "important");
  }
  locks += 1;
  let isReleased = false;
  return () => {
    if (isReleased) return;
    isReleased = true;
    locks -= 1;
    if (locks > 0 || saved === undefined) return;
    if (saved.value === "") root.style.removeProperty("overflow");
    else root.style.setProperty("overflow", saved.value, saved.priority);
    saved = undefined;
  };
}
