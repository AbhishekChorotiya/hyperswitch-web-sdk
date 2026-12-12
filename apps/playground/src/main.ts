// Wires up the playground page: create a payment, then load the SDK and start a payment session.
import type {
  Appearance,
  CardFieldElement,
  ElementsOptions,
  PaymentSession,
  SavedPaymentMethod,
} from "@openpurchase/js";
import { IntegrationError, isOpError, loadOpenPurchase } from "@openpurchase/js";

import { createPayment, getBackends, seedSavedCard } from "./merchant-api.js";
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
const modeSelect = document.querySelector<HTMLSelectElement>("#mode");
const newCardBlock = document.querySelector<HTMLElement>("#new-card-block");
const savedBlock = document.querySelector<HTMLElement>("#saved-block");
const savedList = document.querySelector<HTMLElement>("#saved-list");
const savedCvcMount = document.querySelector<HTMLElement>("#saved-cvc");
const paySaved = document.querySelector<HTMLButtonElement>("#pay-saved");
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh");
const seedButton = document.querySelector<HTMLButtonElement>("#seed");
const seedStatus = document.querySelector<HTMLElement>("#seed-status");
const appearanceForm = document.querySelector<HTMLFormElement>("#appearance-form");
const appearanceStatus = document.querySelector<HTMLPreElement>("#appearance-status");
const partsSampleButton = document.querySelector<HTMLButtonElement>("#parts-sample");

let session: PaymentSession | undefined;
// Mounted new-card elements (one combined, or four split) and the saved card's cvc element.
let fieldElements: { destroy(): void }[] = [];
let cvcElement: CardFieldElement | undefined;
let unsubscribeMethods: (() => void) | undefined;
let selectedSavedId: string | undefined;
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
  if (seedButton) seedButton.hidden = backend !== "sandbox";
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

const SAMPLE_APPEARANCE: Appearance = {
  parts: {
    "input:focus-visible": { borderColor: "{color.focus.ring}", borderWidth: 2 },
    label: { fontWeight: 600 },
  },
};

// Reads the editor and the locale select; undefined (with a message) when the JSON is not an object.
const readElementsOptions = (): ElementsOptions | undefined => {
  const text = input(appearanceForm, "appearance")?.value ?? "{}";
  const locale = value(appearanceForm, "locale");
  try {
    const parsed: unknown = JSON.parse(text.trim() === "" ? "{}" : text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      showIn(appearanceStatus, "The appearance must be a JSON object.");
      return undefined;
    }
    return { appearance: parsed, ...(locale !== "" && { locale }) };
  } catch (error) {
    showIn(appearanceStatus, `Invalid JSON: ${String(error)}`);
    return undefined;
  }
};

const isSplit = (): boolean => modeSelect?.value === "split";

// The events carry completeness, brand and an error code, never card values.
const mountNewCard = (next: PaymentSession): void => {
  const elements = next.elements(readElementsOptions());
  if (isSplit()) {
    const splitElements = [
      ["cardholderName", "#split-name", elements.create("cardholderName")],
      ["cardNumber", "#split-number", elements.create("cardNumber")],
      ["cardExpiry", "#split-expiry", elements.create("cardExpiry")],
      ["cardCvc", "#split-cvc", elements.create("cardCvc")],
    ] as const;
    for (const [type, selector, element] of splitElements) {
      element.on("change", (event) => {
        showIn(cardEvents, { [type]: event });
      });
      element.mount(selector);
      fieldElements.push(element);
    }
  } else {
    const element = elements.create("card");
    element.on("change", (event) => {
      showIn(cardEvents, event);
    });
    element.mount("#card");
    fieldElements.push(element);
  }
};

partsSampleButton?.addEventListener("click", () => {
  const field = input(appearanceForm, "appearance");
  if (field) field.value = JSON.stringify(SAMPLE_APPEARANCE, null, 2);
});

// Before a session the options are applied when the elements are created; after, as an update.
appearanceForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const options = readElementsOptions();
  if (!options) return;
  if (!session) {
    showIn(appearanceStatus, "Saved; applied when the session starts.");
    return;
  }
  try {
    session.elements(options);
    showIn(appearanceStatus, "Applied.");
  } catch (error) {
    showIn(appearanceStatus, `Not applied: ${String(error)}`);
  }
});

const destroyCvc = (): void => {
  cvcElement?.destroy();
  cvcElement = undefined;
};

const selectSaved = (next: PaymentSession, method: SavedPaymentMethod): void => {
  selectedSavedId = method.id;
  destroyCvc();
  if (savedCvcMount) savedCvcMount.hidden = !method.requiresCvc;
  if (method.requiresCvc) {
    const brand = method.card?.brand;
    const element = next
      .elements(readElementsOptions())
      .create("cardCvc", brand === undefined ? {} : { brand });
    element.mount("#saved-cvc-field");
    cvcElement = element;
  }
  if (paySaved) paySaved.disabled = method.card?.isExpired === true;
};

const renderSaved = (next: PaymentSession): void => {
  if (!savedList) return;
  const methods = next.savedPaymentMethods;
  savedList.replaceChildren();
  destroyCvc();
  if (savedCvcMount) savedCvcMount.hidden = true;
  const keep = methods.find((method) => method.id === selectedSavedId) ?? methods[0];
  if (keep === undefined) {
    selectedSavedId = undefined;
    savedList.textContent = "No saved cards.";
    if (paySaved) paySaved.disabled = true;
    return;
  }
  for (const method of methods) {
    const label = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "saved";
    radio.checked = method.id === keep.id;
    radio.addEventListener("change", () => {
      selectSaved(next, method);
    });
    const card = method.card;
    const text =
      card === undefined
        ? method.type
        : `${card.brand ?? "card"} ending ${card.last4}, ${String(card.expiryMonth).padStart(2, "0")}/${card.expiryYear}` +
          `${card.isExpired ? " (expired)" : ""}${method.isDefault ? " (default)" : ""}`;
    label.append(radio, ` ${text}`);
    const row = document.createElement("div");
    row.append(label);
    savedList.append(row);
  }
  selectSaved(next, keep);
};

const updateMode = (): void => {
  const mode = modeSelect?.value ?? "card";
  if (newCardBlock) newCardBlock.hidden = mode === "saved";
  if (savedBlock) savedBlock.hidden = mode !== "saved";
  const split = document.querySelector<HTMLElement>("#split-block");
  const combined = document.querySelector<HTMLElement>("#combined-block");
  if (split) split.hidden = mode !== "split";
  if (combined) combined.hidden = mode !== "card";
};

const mountPayment = (next: PaymentSession): void => {
  updateMode();
  if (modeSelect) modeSelect.disabled = true;
  if (modeSelect?.value === "saved") renderSaved(next);
  else mountNewCard(next);
  unsubscribeMethods = next.on("paymentmethodschange", () => {
    if (modeSelect?.value === "saved") renderSaved(next);
    show({ paymentMethods: next.paymentMethods, savedCount: next.savedPaymentMethods.length });
  });
  if (paySection) paySection.hidden = false;
};

const teardownCard = (): void => {
  for (const element of fieldElements) element.destroy();
  fieldElements = [];
  destroyCvc();
  unsubscribeMethods?.();
  unsubscribeMethods = undefined;
  selectedSavedId = undefined;
  if (modeSelect) modeSelect.disabled = false;
  if (paySection) paySection.hidden = true;
  showIn(cardEvents, "");
  showIn(confirmResult, "");
};

const reportError = (error: unknown): void => {
  if (error instanceof IntegrationError) {
    showIn(confirmResult, `IntegrationError ${error.code}: ${error.message}`);
  } else if (isOpError(error)) showIn(confirmResult, { opError: error });
  else showIn(confirmResult, String(error));
};

const pay = async (button: HTMLButtonElement | null): Promise<void> => {
  if (!session) return;
  if (button) button.disabled = true;
  showIn(confirmResult, "Confirming…");
  try {
    const params =
      modeSelect?.value === "saved" && selectedSavedId !== undefined
        ? {
            paymentMethod: {
              savedPaymentMethodId: selectedSavedId,
              ...(cvcElement && { cvc: cvcElement }),
            },
          }
        : undefined;
    const pending = params ? session.confirm(params) : session.confirm();
    // A redirect leaves the page without settling, so say so while the confirm is pending.
    showIn(confirmResult, "Redirecting…");
    const result = await pending;
    showIn(confirmResult, { status: result.status, error: result.error });
  } catch (error) {
    reportError(error);
  } finally {
    if (button) button.disabled = false;
  }
};

payButton?.addEventListener("click", () => {
  void pay(payButton);
});

paySaved?.addEventListener("click", () => {
  void pay(paySaved);
});

modeSelect?.addEventListener("change", updateMode);

refreshButton?.addEventListener("click", () => {
  const current = session;
  if (!current) return;
  void current
    .refresh()
    .then((result) => {
      show({ refreshed: { error: result.error, savedCount: current.savedPaymentMethods.length } });
    })
    .catch((error: unknown) => {
      show(String(error));
    });
});

seedButton?.addEventListener("click", () => {
  if (seedStatus) seedStatus.textContent = "Seeding…";
  void seedSavedCard()
    .then((result) => {
      if (seedStatus) {
        seedStatus.textContent = result.seeded
          ? "Seeded a saved card. Create a new payment, then start a session."
          : "A saved card already exists.";
      }
    })
    .catch((error: unknown) => {
      if (seedStatus) seedStatus.textContent = `Seed failed: ${String(error)}`;
    });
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
    if (next) mountPayment(next);
    show({
      id: next?.id,
      state: next?.state,
      payment: next?.payment,
      paymentMethods: next?.paymentMethods,
      savedCount: next?.savedPaymentMethods.length,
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
    const returned = await op?.retrievePayment({ clientSecret });
    showIn(returnStatus, { returned: { status: returned?.status, error: returned?.error } });
  } catch (error) {
    showIn(returnStatus, `Return failed: ${String(error)}`);
  }
};

const returnedSecret = new URLSearchParams(location.search).get("payment_intent_client_secret");
if (returnedSecret) void showReturnedPayment(returnedSecret);
