// Holds the session engine, which exists only after `session.init` succeeded.
import type { SessionEngine } from "@openpurchase/core/session";

export interface EngineHolder {
  get: () => SessionEngine | undefined;
  set: (engine: SessionEngine) => void;
}

export function createEngineHolder(): EngineHolder {
  let engine: SessionEngine | undefined;
  return {
    get: () => engine,
    set(next) {
      engine = next;
    },
  };
}
