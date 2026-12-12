// The checkout: the combined Card element or the split fields, and the customer's saved cards.
import { OpProvider, PaymentSessionProvider, useOpenPurchase } from "@openpurchase/react";

import { PayPanel } from "./pay-panel.js";
import { SavedCards } from "./saved-cards.js";
import { op } from "./op.js";
import { useClientSecret } from "./use-client-secret.js";

function SdkStatus() {
  const { state, error } = useOpenPurchase();
  if (state === "loading") return <p>Loading the SDK…</p>;
  if (state === "unavailable") return <p>The SDK is not available here.</p>;
  if (state === "error") return <p role="alert">Could not load the SDK: {String(error)}</p>;
  return null;
}

export function CheckoutPage() {
  // `?scenario=customer` shows the saved cards; the server only accepts known mock scenarios.
  const scenario = new URLSearchParams(location.search).get("scenario");
  const payment = useClientSecret(scenario);
  return (
    <main>
      <h1>OpenPurchase React example</h1>
      <p>
        Mock backend. Scenarios: <a href="/">cards</a>, <a href="/?scenario=three-ds">three-ds</a>,{" "}
        <a href="/?scenario=customer">customer</a> (saved cards).
      </p>
      <OpProvider op={op}>
        <SdkStatus />
        {payment.status === "loading" && <p>Creating the payment…</p>}
        {payment.status === "error" && <p role="alert">{payment.message}</p>}
        {payment.status === "ready" && (
          <PaymentSessionProvider options={{ clientSecret: payment.clientSecret }}>
            <PayPanel />
            <SavedCards />
          </PaymentSessionProvider>
        )}
      </OpProvider>
    </main>
  );
}
