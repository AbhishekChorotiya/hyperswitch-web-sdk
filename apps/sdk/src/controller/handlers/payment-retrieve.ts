// Host-link handler for payment.retrieve: reads a payment's status through E5 for a throwaway controller frame.
import { IntegrationError, type RetrievePaymentResult } from "@openpurchase/core/public";
import type { RetrievePaymentConfig } from "@openpurchase/core/session";

interface RetrieveRequest {
  publishableKey: string;
  clientSecret?: string | undefined;
  sdkAuthorization?: string | undefined;
  apiBaseUrl: string;
  locale: string;
}

export function createPaymentRetrieveHandler(deps: {
  /** Throws when this frame already took a credential (session.init or an earlier retrieve). */
  claimCredential: () => void;
  isAllowedApiOrigin: (url: string) => boolean;
  base: Pick<RetrievePaymentConfig, "client" | "ports" | "nextId" | "logger">;
  retrieve: (config: RetrievePaymentConfig) => Promise<RetrievePaymentResult>;
}): (request: RetrieveRequest) => Promise<RetrievePaymentResult> {
  return (request) => {
    deps.claimCredential();
    // SECURITY: the credential goes to this origin; never trust the loader's check alone.
    if (!deps.isAllowedApiOrigin(request.apiBaseUrl)) {
      throw new IntegrationError(
        "invalid_option",
        "retrievePayment(): `apiBaseUrl` must be one of this SDK build's API origins (`OP_API_ORIGINS`).",
      );
    }
    return deps.retrieve({
      ...deps.base,
      publishableKey: request.publishableKey,
      credential: {
        clientSecret: request.clientSecret,
        sdkAuthorization: request.sdkAuthorization,
      },
      apiBaseUrl: request.apiBaseUrl,
      locale: request.locale,
    });
  };
}
