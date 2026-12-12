// Implements OpenPurchase.retrievePayment(): asks a throwaway controller frame for the payment's status, then removes it.
import {
  IntegrationError,
  isOpError,
  type OpenPurchase,
  type RetrievePaymentResult,
} from "@openpurchase/core/public";
import { createControllerLink } from "../../shared/index.js";
import { createControllerFrame } from "../frames/create-controller-frame.js";
import { toPublicError } from "./payment-session-proxy.js";

// Longer than the engine's worst case for E5: 3 attempts of 10 s plus backoff.
const RETRIEVE_TIMEOUT_MS = 45_000;

export async function retrievePayment(
  page: { publishableKey: string; apiBaseUrl: string; locale: string },
  options: Parameters<OpenPurchase["retrievePayment"]>[0],
): Promise<RetrievePaymentResult> {
  const clientSecret = "clientSecret" in options ? options.clientSecret : undefined;
  const sdkAuthorization = "sdkAuthorization" in options ? options.sdkAuthorization : undefined;
  if ((clientSecret === undefined) === (sdkAuthorization === undefined)) {
    throw new IntegrationError(
      "invalid_credential",
      "retrievePayment(): pass exactly one of `clientSecret` or `sdkAuthorization`.",
    );
  }
  let frame;
  try {
    frame = await createControllerFrame(undefined);
  } catch (error) {
    return toResultOrThrow(error);
  }
  const link = createControllerLink(frame.port);
  try {
    // SECURITY: the credential crosses once, to this frame only; the frame is removed in `finally`.
    return await link.request(
      "payment.retrieve",
      {
        ...page,
        ...(clientSecret !== undefined && { clientSecret }),
        ...(sdkAuthorization !== undefined && { sdkAuthorization }),
      },
      { timeoutMs: RETRIEVE_TIMEOUT_MS },
    );
  } catch (error) {
    return toResultOrThrow(error);
  } finally {
    link.close();
    frame.remove();
  }
}

// A frame that did not answer is a failed retrieval to report; anything else is the caller's mistake.
function toResultOrThrow(error: unknown): RetrievePaymentResult {
  const mapped = toPublicError(error);
  if (isOpError(mapped)) return { error: mapped };
  throw mapped;
}
