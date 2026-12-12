// Fans the host's `overlay.escape` out to the views that listen for it.

export interface EscapeBus {
  /** Registers a listener; the returned function removes it. */
  subscribe: (listener: () => void) => () => void;
  /** Calls every current listener, safe against listeners that unsubscribe while being called. */
  emit: () => void;
}

export function createEscapeBus(): EscapeBus {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit: () => {
      for (const listener of [...listeners]) listener();
    },
  };
}
