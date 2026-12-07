// Client for the playground's merchant server (`server/merchant-api.js`).

export type BackendName = "mock" | "sandbox";

interface AvailableBackend {
  readonly publishableKey: string;
  /** Empty: the SDK uses the key environment's default API origin. */
  readonly apiBaseUrl: string;
}

export interface Backends {
  readonly mock: AvailableBackend & { readonly scenarios: readonly string[] };
  readonly sandbox: AvailableBackend | { readonly unavailable: string };
}

export interface CreatePaymentInput {
  readonly backend: BackendName;
  readonly amount: number;
  readonly currency: string;
  readonly authenticationType: string;
  readonly customerId: string;
  readonly sessionExpiry?: number;
  /** Mock backend only. */
  readonly scenario: string;
}

export interface CreatedPayment {
  readonly backend: BackendName;
  readonly paymentId: string;
  readonly clientSecret: string;
  readonly status: string;
  readonly amount: number;
  readonly currency: string;
  readonly publishableKey: string;
  readonly apiBaseUrl: string;
}

export async function getBackends(): Promise<Backends> {
  const response = await fetch("/api/backends");
  return (await response.json()) as Backends;
}

export async function createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
  const response = await fetch("/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await response.json()) as CreatedPayment | { error: { message?: string } };
  if ("error" in body) throw new Error(JSON.stringify(body.error));
  return body;
}
