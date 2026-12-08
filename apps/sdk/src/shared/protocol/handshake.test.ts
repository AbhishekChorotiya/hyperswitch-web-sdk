import { afterEach, describe, expect, it, vi } from "vitest";

import type { FrameBootParams } from "./boot-params.js";
import { PROTOCOL_VERSION } from "./envelope.js";
import { acceptHostLink, acceptSiblingLinks, connectFrame } from "./handshake.js";

const sdkOrigin = "https://sdk.example";
const elementId = `el_${"a".repeat(16)}`;
const boot: FrameBootParams = {
  protocol: PROTOCOL_VERSION,
  runtime: "element",
  frameId: elementId,
  controllerId: `ctl_${"b".repeat(16)}`,
  hostOrigin: "https://merchant.example",
  bootNonce: "c".repeat(32),
};

type MessageListener = (event: MessageEvent) => void;

/** Minimal `window`: just the message-listener registry the handshakes use. */
function createFakeWindow() {
  const listeners = new Set<MessageListener>();
  const win = {
    addEventListener(type: string, listener: MessageListener) {
      listeners.add(listener);
    },
    removeEventListener(type: string, listener: MessageListener) {
      listeners.delete(listener);
    },
    parent: undefined as unknown,
  };
  return {
    win,
    dispatch(event: {
      origin: string;
      source?: unknown;
      data?: unknown;
      ports?: readonly MessagePort[];
    }) {
      for (const listener of [...listeners]) listener(asEvent(event));
    },
    listenerCount: () => listeners.size,
  };
}

function asEvent(event: {
  origin: string;
  source?: unknown;
  data?: unknown;
  ports?: readonly MessagePort[];
}): MessageEvent {
  return { source: null, ports: [], ...event } as unknown as MessageEvent;
}

function createFakeFrame() {
  const postMessage =
    vi.fn<(data: unknown, origin: string, transfer?: readonly MessagePort[]) => void>();
  const contentWindow = { postMessage };
  const iframe = { contentWindow, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  return { iframe: iframe as unknown as HTMLIFrameElement, contentWindow, postMessage };
}

function createFakePort() {
  const postMessage = vi.fn<(data: unknown) => void>();
  const close = vi.fn();
  return { port: { postMessage, close } as unknown as MessagePort, postMessage, close };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("connectFrame", () => {
  const hello = {
    protocol: PROTOCOL_VERSION,
    type: "frame.hello",
    frameId: boot.frameId,
    bootNonce: boot.bootNonce,
  };

  it("hands the port only to this frame, on the SDK origin, with the loader's nonce", async () => {
    const windowFake = createFakeWindow();
    vi.stubGlobal("window", windowFake.win);
    const { iframe, contentWindow, postMessage } = createFakeFrame();
    const linked = connectFrame(iframe, { sdkOrigin, boot, signal: undefined });

    windowFake.dispatch({ origin: "https://evil.example", source: contentWindow, data: hello });
    windowFake.dispatch({ origin: sdkOrigin, source: {}, data: hello });
    windowFake.dispatch({
      origin: sdkOrigin,
      source: contentWindow,
      data: { ...hello, bootNonce: "d".repeat(32) },
    });
    windowFake.dispatch({
      origin: sdkOrigin,
      source: contentWindow,
      data: { ...hello, frameId: `el_${"f".repeat(16)}` },
    });
    expect(postMessage).not.toHaveBeenCalled();

    windowFake.dispatch({ origin: sdkOrigin, source: contentWindow, data: hello });
    await expect(linked).resolves.toBeInstanceOf(MessagePort);
    expect(postMessage).toHaveBeenCalledTimes(1);
    const [initCall] = postMessage.mock.calls;
    expect(initCall?.[0]).toEqual({
      protocol: PROTOCOL_VERSION,
      type: "frame.init",
      frameId: boot.frameId,
    });
    expect(initCall?.[1]).toBe(sdkOrigin);
    expect(initCall?.[2]).toHaveLength(1);
    expect(windowFake.listenerCount()).toBe(0);
    (await linked).close();
  });

  it("times out when the frame never says hello", async () => {
    vi.useFakeTimers();
    const windowFake = createFakeWindow();
    vi.stubGlobal("window", windowFake.win);
    const { iframe } = createFakeFrame();
    const linked = connectFrame(iframe, { sdkOrigin, boot, signal: undefined });
    const assertion = expect(linked).rejects.toMatchObject({
      name: "HandshakeError",
      code: "frame_handshake_timeout",
    });
    vi.advanceTimersByTime(30_000);
    await assertion;
    expect(windowFake.listenerCount()).toBe(0);
  });

  it("rejects with the abort reason and unhooks", async () => {
    const windowFake = createFakeWindow();
    vi.stubGlobal("window", windowFake.win);
    const { iframe } = createFakeFrame();
    const controller = new AbortController();
    const linked = connectFrame(iframe, { sdkOrigin, boot, signal: controller.signal });
    controller.abort(new Error("destroyed"));
    await expect(linked).rejects.toThrow("destroyed");
    expect(windowFake.listenerCount()).toBe(0);
  });
});

describe("acceptHostLink", () => {
  it("rejects when the frame is not embedded", async () => {
    const windowFake = createFakeWindow();
    windowFake.win.parent = windowFake.win;
    vi.stubGlobal("window", windowFake.win);
    vi.stubGlobal("location", {});
    await expect(acceptHostLink(boot)).rejects.toThrow("security.host_origin_mismatch");
  });

  it("rejects when the real embedder origin differs from the claimed one", async () => {
    const windowFake = createFakeWindow();
    windowFake.win.parent = { postMessage: vi.fn() };
    vi.stubGlobal("window", windowFake.win);
    vi.stubGlobal("location", { ancestorOrigins: ["https://attacker.example"] });
    await expect(acceptHostLink(boot)).rejects.toThrow("security.host_origin_mismatch");
  });

  it("says hello to the host origin and takes frame.init only from the parent", async () => {
    const windowFake = createFakeWindow();
    const parentPost = vi.fn<(data: unknown, origin: string) => void>();
    const parent = { postMessage: parentPost };
    windowFake.win.parent = parent;
    vi.stubGlobal("window", windowFake.win);
    vi.stubGlobal("location", { ancestorOrigins: [boot.hostOrigin] });

    const linked = acceptHostLink(boot);
    expect(parentPost).toHaveBeenCalledTimes(1);
    const [helloCall] = parentPost.mock.calls;
    expect(helloCall?.[0]).toEqual({
      protocol: PROTOCOL_VERSION,
      type: "frame.hello",
      frameId: boot.frameId,
      bootNonce: boot.bootNonce,
    });
    expect(helloCall?.[1]).toBe(boot.hostOrigin);

    const { port1, port2 } = new MessageChannel();
    const init = { protocol: PROTOCOL_VERSION, type: "frame.init", frameId: boot.frameId };
    windowFake.dispatch({
      origin: "https://evil.example",
      source: parent,
      data: init,
      ports: [port1],
    });
    windowFake.dispatch({ origin: boot.hostOrigin, source: {}, data: init, ports: [port1] });
    windowFake.dispatch({ origin: boot.hostOrigin, source: parent, data: init });
    expect(windowFake.listenerCount()).toBe(1);

    windowFake.dispatch({ origin: boot.hostOrigin, source: parent, data: init, ports: [port1] });
    await expect(linked).resolves.toBe(port1);
    expect(windowFake.listenerCount()).toBe(0);
    port1.close();
    port2.close();
  });
});

describe("acceptSiblingLinks", () => {
  const controllerBoot: FrameBootParams = {
    ...boot,
    runtime: "controller",
    frameId: boot.controllerId,
  };
  const hello = {
    protocol: PROTOCOL_VERSION,
    type: "link.hello",
    frameId: elementId,
    controllerId: controllerBoot.controllerId,
    linkNonce: "n1",
  };

  function createController() {
    const windowFake = createFakeWindow();
    vi.stubGlobal("window", windowFake.win);
    const links: { frameId: string; port: MessagePort }[] = [];
    const accepted = acceptSiblingLinks(controllerBoot, {
      sdkOrigin,
      isExpected: (frameId) => frameId === elementId,
      onLink: (link) => links.push(link),
    });
    return { windowFake, links, accepted };
  }

  it("links an announced frame and answers link.ready; retries and reloads behave", () => {
    const { windowFake, links } = createController();

    const wrongOrigin = createFakePort();
    windowFake.dispatch({ origin: "https://evil.example", data: hello, ports: [wrongOrigin.port] });
    expect(links).toHaveLength(0);
    expect(wrongOrigin.close).not.toHaveBeenCalled();

    const first = createFakePort();
    windowFake.dispatch({ origin: sdkOrigin, data: hello, ports: [first.port] });
    expect(links).toEqual([{ frameId: elementId, port: first.port }]);
    expect(first.postMessage).toHaveBeenCalledWith({
      protocol: PROTOCOL_VERSION,
      type: "link.ready",
      linkNonce: "n1",
    });

    const retry = createFakePort();
    windowFake.dispatch({ origin: sdkOrigin, data: hello, ports: [retry.port] });
    expect(retry.close).toHaveBeenCalled();
    expect(links).toHaveLength(1);

    const reloaded = createFakePort();
    windowFake.dispatch({
      origin: sdkOrigin,
      data: { ...hello, linkNonce: "n2" },
      ports: [reloaded.port],
    });
    expect(links).toHaveLength(2);
    expect(reloaded.postMessage).toHaveBeenCalledWith({
      protocol: PROTOCOL_VERSION,
      type: "link.ready",
      linkNonce: "n2",
    });
  });

  it("closes the port of wrong controllers and unannounced frames", () => {
    const { windowFake, links } = createController();

    const wrongController = createFakePort();
    windowFake.dispatch({
      origin: sdkOrigin,
      data: { ...hello, controllerId: `ctl_${"0".repeat(16)}` },
      ports: [wrongController.port],
    });
    expect(wrongController.close).toHaveBeenCalled();

    const unannounced = createFakePort();
    windowFake.dispatch({
      origin: sdkOrigin,
      data: { ...hello, frameId: `el_${"9".repeat(16)}` },
      ports: [unannounced.port],
    });
    expect(unannounced.close).toHaveBeenCalled();
    expect(links).toHaveLength(0);
  });

  it("accepts the same nonce again after forget(frameId)", () => {
    const { windowFake, links, accepted } = createController();

    const first = createFakePort();
    windowFake.dispatch({ origin: sdkOrigin, data: hello, ports: [first.port] });
    expect(links).toHaveLength(1);

    accepted.forget(elementId);
    const second = createFakePort();
    windowFake.dispatch({ origin: sdkOrigin, data: hello, ports: [second.port] });
    expect(links).toHaveLength(2);
  });
});
