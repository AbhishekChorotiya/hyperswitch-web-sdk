import { IntegrationError } from "@hyperswitch/core/public";

/** Backend environment encoded in a publishable key (`prefix_for_env` in the router). */
export type KeyEnvironment = "dev" | "integ" | "snd" | "prd";

// The router creates keys as `pk_<env>_<uuid v4 without dashes>` (core/admin.rs).
const PUBLISHABLE_KEY = /^pk_(dev|integ|snd|prd)_[0-9a-f]{32}$/;

/** Returns the environment of a well-formed publishable key. */
export function parsePublishableKey(publishableKey: unknown): KeyEnvironment {
  const match = typeof publishableKey === "string" ? PUBLISHABLE_KEY.exec(publishableKey) : null;
  if (!match) {
    throw new IntegrationError(
      "invalid_publishable_key",
      "Hyper(): expected a publishable key like `pk_snd_…`. Never use a secret key in the browser.",
    );
  }
  return match[1] as KeyEnvironment;
}
