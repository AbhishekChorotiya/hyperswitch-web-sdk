// Parses a OpenPurchase() publishable key and returns the backend environment it encodes.
import { IntegrationError } from "@openpurchase/core/public";

type KeyEnvironment = keyof typeof __OP_API_ORIGINS__;

const PUBLISHABLE_KEY = /^pk_(dev|integ|snd|prd)_[0-9a-f]{32}$/;

export function parsePublishableKey(publishableKey: unknown): KeyEnvironment {
  const match = typeof publishableKey === "string" ? PUBLISHABLE_KEY.exec(publishableKey) : null;
  if (!match) {
    throw new IntegrationError(
      "invalid_publishable_key",
      "OpenPurchase(): expected a publishable key like `pk_snd_…`. Never use a secret key in the browser.",
    );
  }
  return match[1] as KeyEnvironment;
}
