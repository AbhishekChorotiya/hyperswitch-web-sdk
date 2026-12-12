// The page the customer returns to after a redirect: reads the payment's final status.
import type { RetrievePaymentResult } from "@openpurchase/js";
import { OpProvider, useOpenPurchase } from "@openpurchase/react";
import { useEffect, useState } from "react";

import { op } from "./op.js";

// Read once (StrictMode renders twice): the URL carries the client secret and is cleaned right after.
let returned: { readonly secret: string | null } | undefined;
function readReturnedSecret(): string | null {
  if (returned === undefined) {
    returned = { secret: new URLSearchParams(location.search).get("payment_intent_client_secret") };
    history.replaceState(null, "", location.pathname);
  }
  return returned.secret;
}

function describe(result: RetrievePaymentResult): string {
  if (result.status === undefined) return `Could not read the payment: ${result.error.message}`;
  return result.error === undefined
    ? `Payment ${result.status}.`
    : `Payment ${result.status}: ${result.error.message}`;
}

function ReturnStatus() {
  const { op: instance, state } = useOpenPurchase();
  const [message, setMessage] = useState("Reading the payment…");
  const returnedSecret = readReturnedSecret();

  useEffect(() => {
    if (instance === null || returnedSecret === null) return;
    let isCurrent = true;
    instance.retrievePayment({ clientSecret: returnedSecret }).then(
      (result) => {
        if (isCurrent) setMessage(describe(result));
      },
      (error: unknown) => {
        if (isCurrent) setMessage(`Could not read the payment: ${String(error)}`);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [instance, returnedSecret]);

  if (returnedSecret === null) return <p role="status">No payment to read.</p>;
  if (state !== "loading" && instance === null)
    return <p role="status">The SDK is not available.</p>;
  return <p role="status">{message}</p>;
}

export function ReturnPage() {
  return (
    <main>
      <h1>Back from the redirect</h1>
      <OpProvider op={op}>
        <ReturnStatus />
      </OpProvider>
      <p>
        <a href="/">Back to the checkout</a>
      </p>
    </main>
  );
}
