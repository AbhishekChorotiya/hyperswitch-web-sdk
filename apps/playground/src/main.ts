import type { PaymentSession } from "@hyperswitch/hyper-js";
import { IntegrationError, isHyperError, loadHyper } from "@hyperswitch/hyper-js";

import { createPayment, getBackends } from "./merchant-api.js";
import type { BackendName, Backends } from "./merchant-api.js";

const createForm = document.querySelector<HTMLFormElement>("#create-form");
const sessionForm = document.querySelector<HTMLFormElement>("#session-form");
const output = document.querySelector<HTMLPreElement>("#output");
const destroyButton = document.querySelector<HTMLButtonElement>("#destroy");
const sandboxNote = document.querySelector<HTMLSpanElement>("#sandbox-note");
const scenarioRow = document.querySelector<HTMLParagraphElement>("#scenario-row");

let session: PaymentSession | undefined;
let backends: Backends | undefined;

const show = (value: unknown): void => {
  if (output)
    output.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
};

const input = (form: HTMLFormElement | null, name: string) =>
  form?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name=${name}]`);

const value = (form: HTMLFormElement | null, name: string): string =>
  input(form, name)?.value.trim() ?? "";

const setValue = (form: HTMLFormElement | null, name: string, next: string): void => {
  const field = input(form, name);
  if (field) field.value = next;
};

const selectedBackend = (): BackendName =>
  value(createForm, "backend") === "sandbox" ? "sandbox" : "mock";

/** Shows the scenario picker for the mock only, and fills the key for the chosen backend. */
const syncBackend = (): void => {
  const backend = selectedBackend();
  if (scenarioRow) scenarioRow.hidden = backend !== "mock";
  const target = backends?.[backend];
  if (target !== undefined && "publishableKey" in target) {
    setValue(sessionForm, "publishableKey", target.publishableKey);
    setValue(sessionForm, "apiBaseUrl", target.apiBaseUrl);
  }
};

void getBackends().then((result) => {
  backends = result;
  const sandboxOption = input(createForm, "backend")?.querySelector<HTMLOptionElement>(
    "[value=sandbox]",
  );
  if ("unavailable" in result.sandbox) {
    if (sandboxOption) sandboxOption.disabled = true;
    if (sandboxNote) sandboxNote.textContent = `sandbox off: ${result.sandbox.unavailable}`;
  }
  syncBackend();
});

input(createForm, "backend")?.addEventListener("change", syncBackend);

createForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  show("Creating payment…");
  const sessionExpiry = value(createForm, "sessionExpiry");
  createPayment({
    backend: selectedBackend(),
    scenario: value(createForm, "scenario"),
    amount: Number(value(createForm, "amount")),
    currency: value(createForm, "currency").toUpperCase(),
    authenticationType: value(createForm, "authenticationType"),
    customerId: value(createForm, "customerId"),
    ...(sessionExpiry !== "" && { sessionExpiry: Number(sessionExpiry) }),
  })
    .then((payment) => {
      setValue(sessionForm, "preset", "");
      setValue(sessionForm, "publishableKey", payment.publishableKey);
      setValue(sessionForm, "clientSecret", payment.clientSecret);
      setValue(sessionForm, "apiBaseUrl", payment.apiBaseUrl);
      show({ created: { ...payment, clientSecret: "(filled in below)" } });
    })
    .catch((error: unknown) => {
      show(`Create failed: ${String(error)}`);
    });
});

input(sessionForm, "preset")?.addEventListener("change", () => {
  const preset = value(sessionForm, "preset");
  if (preset === "" || backends === undefined) return;
  // Fixed payments live on the mock backend.
  setValue(createForm, "backend", "mock");
  syncBackend();
  setValue(sessionForm, "clientSecret", preset);
});

sessionForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const apiBaseUrl = value(sessionForm, "apiBaseUrl");
  show("Loading…");
  session?.destroy();

  loadHyper(value(sessionForm, "publishableKey"), {
    sdkOrigin: import.meta.env.VITE_HS_SDK_ORIGIN,
    version: "0.0.0",
    ...(apiBaseUrl && { apiBaseUrl }),
  })
    .then((hyper) =>
      hyper?.initPaymentSession({ clientSecret: value(sessionForm, "clientSecret") }),
    )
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
