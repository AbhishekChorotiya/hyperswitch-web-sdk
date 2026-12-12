// Server component: shows the payment status read on the server (doc 27 §6.3). Never logs the search params.
import { retrievePayment } from "../../lib/mock-backend";
import { DropSecretFromUrl } from "./drop-secret-from-url";

interface PageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ReturnPage({ searchParams }: PageProps) {
  const { payment_id: paymentId, payment_intent_client_secret: clientSecret } = await searchParams;
  const payment =
    typeof paymentId === "string" && typeof clientSecret === "string"
      ? await retrievePayment(paymentId, clientSecret)
      : undefined;
  return (
    <main>
      <DropSecretFromUrl />
      <h1>Payment result</h1>
      {payment ? (
        <p role="status">
          Status: {payment.status}
          {payment.amount !== undefined &&
            ` (${payment.amount} ${payment.currency ?? ""} minor units)`}
        </p>
      ) : (
        <p role="status">The payment could not be found.</p>
      )}
      <p>
        <a href="/">Back to checkout</a>
      </p>
    </main>
  );
}
