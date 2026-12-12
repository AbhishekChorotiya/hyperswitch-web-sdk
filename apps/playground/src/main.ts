// Wires up the playground page: create a payment, then load the SDK and start a payment session.
import type { CardElement, PaymentSession } from "@openpurchase/js";
import { IntegrationError, isOpError, loadOpenPurchase } from "@openpurchase/js";

import { createPayment, getBackends } from "./merchant-api.js";
import type { BackendName, Backends } from "./merchant-api.js";

const createForm = document.querySelector<HTMLFormElement>("#create-form");
const sessionForm = document.querySelector<HTMLFormElement>("#session-form");
const output = document.querySelector<HTMLPreElement>("#output");
const destroyButton = document.querySelector<HTMLButtonElement>("#destroy");
const paySection = document.querySelector<HTMLElement>("#pay-section");
const payButton = document.querySelector<HTMLButtonElement>("#pay");
const cardEvents = document.querySelector<HTMLPreElement>("#card-events");
const confirmResult = document.querySelector<HTMLPreElement>("#confirm-result");
const sandboxNote = document.querySelector<HTMLSpanElement>("#sandbox-note");
const returnStatus = document.querySelector<HTMLPreElement>("#return-status");
const scenarioRow = document.querySelector<HTMLParagraphElement>("#scenario-row");

let session: PaymentSession | undefined;
let cardElement: CardElement | undefined;
let backends: Backends | undefined;

const show = (value: unknown): void => {
  if (output)
    output.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
};

const showIn = (target: HTMLPreElement | null, text: unknown): void => {
  if (target) target.textContent = JSON.stringify(text, null, 2);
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

// The events carry completeness, brand and an error code, never card values.
const mountCard = (next: PaymentSession): void => {
  const element = next.elements().create("card");
  element.on("change", (event) => {
    showIn(cardEvents, event);
  });
  element.mount("#card");
  cardElement = element;
  if (paySection) paySection.hidden = false;
};

const teardownCard = (): void => {
  cardElement?.destroy();
  cardElement = undefined;
  if (paySection) paySection.hidden = true;
  showIn(cardEvents, "");
  showIn(confirmResult, "");
};

const pay = async (): Promise<void> => {
  if (!session) return;
  if (payButton) payButton.disabled = true;
  showIn(confirmResult, "Confirming…");
  try {
    const pending = session.confirm();
    // A redirect leaves the page without settling, so say so while the confirm is pending.
    showIn(confirmResult, "Redirecting…");
    const result = await pending;
    showIn(confirmResult, { status: result.status, error: result.error });
  } catch (error) {
    if (error instanceof IntegrationError) {
      showIn(confirmResult, `IntegrationError ${error.code}: ${error.message}`);
    } else if (isOpError(error)) showIn(confirmResult, { opError: error });
    else showIn(confirmResult, String(error));
  } finally {
    if (payButton) payButton.disabled = false;
  }
};

payButton?.addEventListener("click", () => {
  void pay();
});

const rememberConnection = (): void => {
  try {
    sessionStorage.setItem(
      "playground.connection",
      JSON.stringify({
        publishableKey: value(sessionForm, "publishableKey"),
        apiBaseUrl: value(sessionForm, "apiBaseUrl"),
      }),
    );
  } catch {
    // Storage blocked: the return flow falls back to the mock backend.
  }
};

const startSession = async (): Promise<void> => {
  const apiBaseUrl = value(sessionForm, "apiBaseUrl");
  show("Loading…");
  teardownCard();
  session?.destroy();

  rememberConnection();
  try {
    const op = await loadOpenPurchase(value(sessionForm, "publishableKey"), {
      sdkOrigin: import.meta.env.VITE_OP_SDK_ORIGIN,
      version: import.meta.env.VITE_OP_SDK_VERSION,
      ...(apiBaseUrl && { apiBaseUrl }),
    });
    const next = await op?.initPaymentSession({
      clientSecret: value(sessionForm, "clientSecret"),
    });
    session = next;
    if (next) mountCard(next);
    show({
      id: next?.id,
      state: next?.state,
      payment: next?.payment,
      paymentMethods: next?.paymentMethods,
    });
  } catch (error) {
    if (error instanceof IntegrationError) show(`IntegrationError ${error.code}: ${error.message}`);
    else if (isOpError(error)) show({ opError: error });
    else show(String(error));
  }
};

sessionForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  void startSession();
});

destroyButton?.addEventListener("click", () => {
  teardownCard();
  session?.destroy();
  show({ state: session?.state });
});

// Back from a redirect: the backend appends the client secret, so a session reads the final status.
const showReturnedPayment = async (clientSecret: string): Promise<void> => {
  // The query carries the secret; drop it before anything else.
  history.replaceState(null, "", location.pathname);
  showIn(returnStatus, "Returned from the redirect, reading the payment…");
  let connection: { publishableKey?: string; apiBaseUrl?: string } = {};
  try {
    connection = JSON.parse(
      sessionStorage.getItem("playground.connection") ?? "{}",
    ) as typeof connection;
  } catch {
    // No stored connection: use the mock backend.
  }
  try {
    const mock = (await getBackends()).mock;
    const publishableKey = connection.publishableKey ?? mock?.publishableKey ?? "";
    const apiBaseUrl = connection.apiBaseUrl ?? mock?.apiBaseUrl;
    const op = await loadOpenPurchase(publishableKey, {
      sdkOrigin: import.meta.env.VITE_OP_SDK_ORIGIN,
      version: import.meta.env.VITE_OP_SDK_VERSION,
      ...(apiBaseUrl && { apiBaseUrl }),
    });
    const returned = await op?.initPaymentSession({ clientSecret });
    showIn(returnStatus, { returned: { status: returned?.payment.status } });
    returned?.destroy();
  } catch (error) {
    showIn(returnStatus, `Return failed: ${String(error)}`);
  }
};

const returnedSecret = new URLSearchParams(location.search).get("payment_intent_client_secret");
if (returnedSecret) void showReturnedPayment(returnedSecret);
