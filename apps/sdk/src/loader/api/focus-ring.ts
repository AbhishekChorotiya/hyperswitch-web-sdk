// Mount-ordered list of the session's element frames: routes auto-advance and the controller's focus requests.

export interface RingEntry {
  readonly frameId: string;
  readonly isSavedCvc: boolean;
  readonly isDisabled: boolean;
  /** Focuses the iframe and its input; a no-op until the frame has linked. */
  focus: () => void;
}

export interface FocusRing {
  add(entry: RingEntry): void;
  remove(frameId: string): void;
  /** Focuses the next element in mount order; nothing after the last one, and never a saved-card field. */
  advanceFrom(frameId: string): void;
  focus(frameId: string): void;
}

export function createFocusRing(): FocusRing {
  const entries: RingEntry[] = [];
  return {
    add: (entry) => {
      entries.push(entry);
    },
    remove(frameId) {
      const index = entries.findIndex((entry) => entry.frameId === frameId);
      if (index >= 0) entries.splice(index, 1);
    },
    advanceFrom(frameId) {
      const index = entries.findIndex((entry) => entry.frameId === frameId);
      // A saved-card security code field is not part of the new-card set.
      if (index < 0 || entries[index]?.isSavedCvc === true) return;
      entries
        .slice(index + 1)
        .find((entry) => !entry.isSavedCvc && !entry.isDisabled)
        ?.focus();
    },
    focus(frameId) {
      entries.find((entry) => entry.frameId === frameId)?.focus();
    },
  };
}
