// Typed fakes of the core public API: `satisfies` makes a core type change break these tests' build.
import type {
  AvailablePaymentMethod,
  CardCvcOptions,
  CardElement,
  CardFieldChangeEvent,
  CardFieldElement,
  Elements,
  MountTarget,
  OpenPurchase,
  PaymentMethodsChange,
  PaymentSession,
  PaymentSessionOptions,
  SavedPaymentMethod,
  SecureFieldType,
  SessionState,
} from "@openpurchase/js";
import { vi } from "vitest";

type Listener = (event?: CardFieldChangeEvent) => void;

export interface FakeElement {
  readonly type: SecureFieldType;
  readonly options: CardCvcOptions | undefined;
  readonly handle: CardElement & CardFieldElement;
  readonly mount: ReturnType<typeof vi.fn<(target: string | MountTarget) => void>>;
  readonly destroy: ReturnType<typeof vi.fn<() => void>>;
  readonly unsubscribe: ReturnType<typeof vi.fn<() => void>>;
  emit(type: "ready" | "change", event?: CardFieldChangeEvent): void;
}

export interface FakeSession {
  readonly session: PaymentSession;
  readonly elements: Elements;
  readonly created: FakeElement[];
  readonly create: ReturnType<
    typeof vi.fn<
      (type: SecureFieldType, options?: CardCvcOptions) => CardElement & CardFieldElement
    >
  >;
  readonly update: ReturnType<typeof vi.fn<Elements["update"]>>;
  readonly elementsCall: ReturnType<typeof vi.fn<PaymentSession["elements"]>>;
  readonly destroy: ReturnType<typeof vi.fn<() => void>>;
  readonly confirm: ReturnType<typeof vi.fn<PaymentSession["confirm"]>>;
  readonly unsubscribeMethods: ReturnType<typeof vi.fn<() => void>>;
  state: SessionState;
  /** When set, `mount()` of every element this session creates throws it. */
  mountError: Error | undefined;
  setMethods(change: PaymentMethodsChange): void;
}

export const CARD_METHOD = {
  type: "card",
  experience: "inline",
} as unknown as AvailablePaymentMethod;

export function createFakeElement(
  type: SecureFieldType,
  options: CardCvcOptions | undefined,
): FakeElement {
  const listeners = { ready: new Set<Listener>(), change: new Set<Listener>() };
  const unsubscribe = vi.fn<() => void>();
  const mount = vi.fn<(target: string | MountTarget) => void>();
  const destroy = vi.fn<() => void>();
  const handle = {
    mount,
    unmount: vi.fn<() => void>(),
    destroy,
    on(eventType: "ready" | "change", listener: Listener) {
      listeners[eventType].add(listener);
      return () => {
        unsubscribe();
        listeners[eventType].delete(listener);
      };
    },
  } as unknown as CardElement & CardFieldElement;
  return {
    type,
    options,
    handle,
    mount,
    destroy,
    unsubscribe,
    emit(eventType, event) {
      for (const listener of listeners[eventType]) listener(event);
    },
  };
}

export function createFakeSession(): FakeSession {
  const created: FakeElement[] = [];
  const changeListeners = new Set<(change: PaymentMethodsChange) => void>();
  const unsubscribeMethods = vi.fn<() => void>();
  const create = vi.fn((type: SecureFieldType, options?: CardCvcOptions) => {
    const element = createFakeElement(type, options);
    element.mount.mockImplementation(() => {
      if (fake.mountError) throw fake.mountError;
    });
    created.push(element);
    return element.handle;
  });
  const update = vi.fn<Elements["update"]>();
  const elements = { create, update } as unknown as Elements;
  const elementsCall = vi.fn<PaymentSession["elements"]>(() => elements);
  const destroy = vi.fn<() => void>();
  const confirm = vi.fn<PaymentSession["confirm"]>();
  const fake: FakeSession = {
    created,
    create,
    update,
    elementsCall,
    destroy,
    confirm,
    unsubscribeMethods,
    elements,
    state: "ready",
    mountError: undefined,
    session: {
      id: "pay_fake",
      get state() {
        return fake.state;
      },
      payment: {} as PaymentSession["payment"],
      paymentMethods: [CARD_METHOD] as readonly AvailablePaymentMethod[],
      savedPaymentMethods: [] as readonly SavedPaymentMethod[],
      elements: elementsCall,
      confirm,
      refresh: vi.fn(() => Promise.resolve({})),
      on(...[, listener]) {
        changeListeners.add(listener);
        return () => {
          unsubscribeMethods();
          changeListeners.delete(listener);
        };
      },
      destroy,
    } satisfies PaymentSession,
    setMethods(change) {
      Object.assign(fake.session, change);
      for (const listener of changeListeners) listener(change);
    },
  };
  return fake;
}

export interface FakeOp {
  readonly op: OpenPurchase;
  readonly init: ReturnType<typeof vi.fn<OpenPurchase["initPaymentSession"]>>;
  /** Every session `init` handed out, in order. */
  readonly sessions: FakeSession[];
  /** Calls `init` received, with the credential exposed for assertions. */
  readonly calls: PaymentSessionOptions[];
}

/** An `OpenPurchase` whose `initPaymentSession` resolves with a new fake session once `behavior` settles. */
export function createFakeOp(
  behavior: (session: FakeSession, options: PaymentSessionOptions) => Promise<void> | void = () =>
    undefined,
): FakeOp {
  const sessions: FakeSession[] = [];
  const calls: PaymentSessionOptions[] = [];
  const init = vi.fn<OpenPurchase["initPaymentSession"]>(async (options) => {
    calls.push(options);
    const fake = createFakeSession();
    await behavior(fake, options);
    sessions.push(fake);
    return fake.session;
  });
  const op = {
    version: "0.0.0-test",
    initPaymentSession: init,
    retrievePayment: vi.fn(),
  } satisfies OpenPurchase;
  return { op, init, sessions, calls };
}
