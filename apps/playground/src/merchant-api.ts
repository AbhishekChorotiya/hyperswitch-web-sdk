// Client for the playground's merchant server (`server/server.ts`).

export type BackendName = "mock" | "sandbox";

interface Backend {
  readonly publishableKey: string;
  readonly apiBaseUrl: string;
}

/** Only the backends the server can use; `sandbox` is missing without `.env`. */
export type Backends = Partial<Record<BackendName, Backend>>;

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

export interface CreatedPayment extends Backend {
  readonly paymentId: string;
  readonly clientSecret: string;
  readonly status: string;
  readonly amount: number;
  readonly currency: string;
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
  const body = (await response.json()) as CreatedPayment | { error: unknown };
  if ("error" in body) throw new Error(JSON.stringify(body.error));
  return body;
}
