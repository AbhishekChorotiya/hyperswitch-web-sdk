// Client for the example's merchant route (server/payments-plugin.ts).

// One payment per page load: StrictMode runs effects twice, a module-level promise keeps it to one request.
let created: Promise<string> | undefined;

async function requestPayment(scenario: string | null): Promise<string> {
  const response = await fetch("/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scenario === null ? {} : { scenario }),
  });
  const body = (await response.json()) as { clientSecret?: string; error?: string };
  if (!response.ok || body.clientSecret === undefined)
    throw new Error(body.error ?? "could not create the payment");
  return body.clientSecret;
}

/** Creates the payment on the merchant server and returns its client secret. */
export function createPayment(scenario: string | null): Promise<string> {
  created ??= requestPayment(scenario);
  return created;
}
