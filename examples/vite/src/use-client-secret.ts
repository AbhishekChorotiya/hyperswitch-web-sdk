// Creates the payment once and exposes its client secret.
import { useEffect, useState } from "react";

import { createPayment } from "./merchant-api.js";

type ClientSecretState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly clientSecret: string }
  | { readonly status: "error"; readonly message: string };

export function useClientSecret(scenario: string | null): ClientSecretState {
  const [state, setState] = useState<ClientSecretState>({ status: "loading" });
  useEffect(() => {
    let isCurrent = true;
    createPayment(scenario).then(
      (clientSecret) => {
        if (isCurrent) setState({ status: "ready", clientSecret });
      },
      (error: unknown) => {
        if (isCurrent) setState({ status: "error", message: String(error) });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [scenario]);
  return state;
}
