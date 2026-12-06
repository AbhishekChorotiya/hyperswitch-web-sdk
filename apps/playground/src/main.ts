import type { PaymentSession } from "@hyperswitch/hyper-js";
import { IntegrationError, isHyperError, loadHyper } from "@hyperswitch/hyper-js";

const form = document.querySelector<HTMLFormElement>("#session-form");
const output = document.querySelector<HTMLPreElement>("#output");
const destroyButton = document.querySelector<HTMLButtonElement>("#destroy");
const apiBaseUrlInput = form?.querySelector<HTMLInputElement>("[name=apiBaseUrl]");
if (apiBaseUrlInput) apiBaseUrlInput.value = import.meta.env.VITE_HS_API_BASE_URL;

let session: PaymentSession | undefined;

const show = (value: unknown): void => {
  if (output)
    output.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
};

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const field = (name: string): string => {
    const value = data.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const apiBaseUrl = field("apiBaseUrl");
  show("Loading…");
  session?.destroy();

  loadHyper(field("publishableKey"), {
    sdkOrigin: import.meta.env.VITE_HS_SDK_ORIGIN,
    version: "0.0.0",
    ...(apiBaseUrl && { apiBaseUrl }),
  })
    .then((hyper) => hyper?.initPaymentSession({ clientSecret: field("clientSecret") }))
    .then((next) => {
      session = next;
      show({
        id: next?.id,
        state: next?.state,
        payment: next?.payment,
        paymentMethods: next?.paymentMethods,
      });
    })
    .catch((error: unknown) => {
      if (error instanceof IntegrationError)
        show(`IntegrationError ${error.code}: ${error.message}`);
      else if (isHyperError(error)) show({ hyperError: error });
      else show(String(error));
    });
});

destroyButton?.addEventListener("click", () => {
  session?.destroy();
  show({ state: session?.state });
});
