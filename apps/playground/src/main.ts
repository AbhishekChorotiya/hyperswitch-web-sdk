// Wires up the playground page: create a payment, then load the SDK and start a payment session.
import type { PaymentSession } from "@openpurchase/js";
import { IntegrationError, isOpenPurchaseError, loadOpenPurchase } from "@openpurchase/js";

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

const syncBackend = (): void => {
  const backend = selectedBackend();
  if (scenarioRow) scenarioRow.hidden = backend !== "mock";
  const target = backends?.[backend];
  if (target !== undefined) {
    setValue(sessionForm, "publishableKey", target.publishableKey);
    setValue(sessionForm, "apiBaseUrl", target.apiBaseUrl);
  }
};

const loadBackends = async (): Promise<void> => {
  const result = await getBackends();
  backends = result;
  const sandboxOption = input(createForm, "backend")?.querySelector<HTMLOptionElement>(
    "[value=sandbox]",
  );
  if (result.sandbox === undefined) {
    if (sandboxOption) sandboxOption.disabled = true;
    if (sandboxNote) sandboxNote.textContent = "sandbox off: fill in apps/playground/.env";
  }
  syncBackend();
};

void loadBackends();

input(createForm, "backend")?.addEventListener("change", syncBackend);

const createFromForm = async (): Promise<void> => {
  show("Creating payment…");
  const sessionExpiry = value(createForm, "sessionExpiry");
  try {
    const payment = await createPayment({
      backend: selectedBackend(),
      scenario: value(createForm, "scenario"),
      amount: Number(value(createForm, "amount")),
      currency: value(createForm, "currency").toUpperCase(),
      authenticationType: value(createForm, "authenticationType"),
      customerId: value(createForm, "customerId"),
      ...(sessionExpiry !== "" && { sessionExpiry: Number(sessionExpiry) }),
    });
    setValue(sessionForm, "preset", "");
    setValue(sessionForm, "publishableKey", payment.publishableKey);
    setValue(sessionForm, "clientSecret", payment.clientSecret);
    setValue(sessionForm, "apiBaseUrl", payment.apiBaseUrl);
    show({ created: { ...payment, clientSecret: "(filled in below)" } });
  } catch (error) {
    show(`Create failed: ${String(error)}`);
  }
};

createForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  void createFromForm();
});

input(sessionForm, "preset")?.addEventListener("change", () => {
  const preset = value(sessionForm, "preset");
  if (preset === "" || backends === undefined) return;
  // Fixed payments live on the mock backend.
  setValue(createForm, "backend", "mock");
  syncBackend();
  setValue(sessionForm, "clientSecret", preset);
});

const startSession = async (): Promise<void> => {
  const apiBaseUrl = value(sessionForm, "apiBaseUrl");
  show("Loading…");
  session?.destroy();

  try {
    const openPurchase = await loadOpenPurchase(value(sessionForm, "publishableKey"), {
      sdkOrigin: import.meta.env.VITE_OP_SDK_ORIGIN,
      version: import.meta.env.VITE_OP_SDK_VERSION,
      ...(apiBaseUrl && { apiBaseUrl }),
    });
    const next = await openPurchase?.initPaymentSession({
      clientSecret: value(sessionForm, "clientSecret"),
    });
    session = next;
    show({
      id: next?.id,
      state: next?.state,
      payment: next?.payment,
      paymentMethods: next?.paymentMethods,
    });
  } catch (error) {
    if (error instanceof IntegrationError) show(`IntegrationError ${error.code}: ${error.message}`);
    else if (isOpenPurchaseError(error)) show({ openPurchaseError: error });
    else show(String(error));
  }
};

sessionForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  void startSession();
});

destroyButton?.addEventListener("click", () => {
  session?.destroy();
  show({ state: session?.state });
});
