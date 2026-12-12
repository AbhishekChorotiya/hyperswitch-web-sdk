// Server component: creates the payment on the server with the secret key; the browser gets only the client secret.
import { createPayment } from "../lib/mock-backend";
import { MOCK_PUBLISHABLE_KEY } from "../dev-config";
import { Checkout } from "./checkout";

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function Page({ searchParams }: PageProps) {
  // Reading searchParams makes the page dynamic, which the per-request CSP nonce needs.
  const { scenario } = await searchParams;
  const clientSecret = await createPayment(typeof scenario === "string" ? scenario : undefined);
  return (
    <main>
      <h1>Checkout</h1>
      <Checkout clientSecret={clientSecret} publishableKey={MOCK_PUBLISHABLE_KEY} />
    </main>
  );
}
