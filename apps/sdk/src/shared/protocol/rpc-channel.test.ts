import { IntegrationError } from "@hyperswitch/core/public";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";

import { PROTOCOL_VERSION } from "./envelope.js";
import type { Messages } from "./messages/maps.js";
import { createRpcChannel, type RejectedMessage, RpcError } from "./rpc-channel.js";

const callerSends = {
  requests: {
    "math.add": {
      request: z.object({ a: z.number(), b: z.number() }),
      response: z.object({ sum: z.number() }),
    },
  },
  events: {
    "note.sent": z.object({ text: z.string() }),
  },
} satisfies Messages;

const responderSends = { requests: {}, events: {} } satisfies Messages;

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Two channels over one real `MessageChannel` (a Node global). */
function createPair() {
  const { port1, port2 } = new MessageChannel();
  const callerRejections: RejectedMessage[] = [];
  const responderRejections: RejectedMessage[] = [];
  const caller = createRpcChannel<typeof responderSends, typeof callerSends>(port1, {
    name: "caller",
    incoming: responderSends,
    outgoing: callerSends,
    onReject: (rejection) => callerRejections.push(rejection),
  });
  const responder = createRpcChannel<typeof callerSends, typeof responderSends>(port2, {
    name: "responder",
    incoming: callerSends,
    outgoing: responderSends,
    onReject: (rejection) => responderRejections.push(rejection),
  });
  cleanups.push(() => {
    caller.close();
    responder.close();
  });
  return { caller, responder, callerRejections, responderRejections };
}

/** One channel plus the raw peer port, for crafting hostile messages. */
function createRawPair(maxBytesByType?: Readonly<Record<string, number>>) {
  const { port1, port2 } = new MessageChannel();
  const rejections: RejectedMessage[] = [];
  const channel = createRpcChannel<typeof callerSends, typeof callerSends>(port1, {
    name: "raw-peer",
    incoming: callerSends,
    outgoing: callerSends,
    ...(maxBytesByType && { maxBytesByType }),
    onReject: (rejection) => rejections.push(rejection),
  });
  cleanups.push(() => {
    channel.close();
    port2.close();
  });
  return { channel, peer: port2, rejections };
}

describe("createRpcChannel", () => {
  it("round-trips a request through the peer's handler", async () => {
    const { caller, responder } = createPair();
    responder.handle("math.add", ({ a, b }) => ({ sum: a + b }));
    await expect(caller.request("math.add", { a: 2, b: 3 })).resolves.toEqual({ sum: 5 });
  });

  it("delivers events to listeners and supports unsubscribe", async () => {
    const { caller, responder } = createPair();
    const texts: string[] = [];
    const unsubscribe = responder.on("note.sent", ({ text }) => texts.push(text));
    caller.emit("note.sent", { text: "one" });
    await vi.waitFor(() => {
      expect(texts).toEqual(["one"]);
    });
    unsubscribe();
    caller.emit("note.sent", { text: "two" });
    responder.handle("math.add", ({ a, b }) => ({ sum: a + b }));
    await caller.request("math.add", { a: 1, b: 1 });
    expect(texts).toEqual(["one"]);
  });

  it("rebuilds an IntegrationError thrown by the handler", async () => {
    const { caller, responder } = createPair();
    responder.handle("math.add", () => {
      throw new IntegrationError("invalid_option", "bad call");
    });
    const rejection = await caller.request("math.add", { a: 1, b: 2 }).catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(IntegrationError);
    expect((rejection as IntegrationError).code).toBe("invalid_option");
    expect((rejection as IntegrationError).message).toBe("bad call");
  });

  it("passes a HyperError through as plain data", async () => {
    const { caller, responder } = createPair();
    const hyperError = {
      type: "card_error",
      code: "card_declined",
      message: "Declined",
      isRetryable: true,
    };
    responder.handle("math.add", () => {
      throw hyperError as unknown;
    });
    const rejection = await caller.request("math.add", { a: 1, b: 2 }).catch((e: unknown) => e);
    expect(rejection).not.toBeInstanceOf(Error);
    expect(rejection).toEqual(hyperError);
  });

  it("replaces an unexpected handler error with a fixed message", async () => {
    const { caller, responder } = createPair();
    responder.handle("math.add", () => {
      throw new Error("secret: sk_live_123");
    });
    const rejection = await caller.request("math.add", { a: 1, b: 2 }).catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(RpcError);
    expect((rejection as RpcError).code).toBe("internal_error");
    // SECURITY: nothing of the original error crosses the frame boundary.
    expect((rejection as RpcError).message).toBe("Internal error");
  });

  it("rejects a schema-invalid request and reports it on the responder", async () => {
    const { caller, responder, responderRejections } = createPair();
    responder.handle("math.add", ({ a, b }) => ({ sum: a + b }));
    const rejection = await caller
      .request("math.add", { a: "nope" } as never)
      .catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(RpcError);
    expect((rejection as RpcError).code).toBe("invalid_request");
    expect(responderRejections).toContainEqual({
      channel: "responder",
      type: "math.add",
      reason: "schema",
    });
  });

  it("answers a request without a handler with `unsupported`", async () => {
    const { caller } = createPair();
    const rejection = await caller.request("math.add", { a: 1, b: 2 }).catch((e: unknown) => e);
    expect((rejection as RpcError).code).toBe("unsupported");
  });

  it("drops bad envelopes, unknown types and unexpected replies", async () => {
    const { peer, rejections } = createRawPair();
    peer.postMessage("garbage");
    peer.postMessage({ protocol: PROTOCOL_VERSION, type: "nope", id: 1, payload: {} });
    peer.postMessage({
      protocol: PROTOCOL_VERSION,
      type: "math.add",
      id: 2,
      replyTo: 77,
      payload: {},
    });
    await vi.waitFor(() => {
      expect(rejections).toEqual([
        { channel: "raw-peer", type: "", reason: "envelope" },
        { channel: "raw-peer", type: "nope", reason: "unknown_type" },
        { channel: "raw-peer", type: "math.add", reason: "unexpected_reply" },
      ]);
    });
  });

  it("never resolves message types through the prototype chain", async () => {
    const { peer, rejections } = createRawPair();
    peer.postMessage({ protocol: PROTOCOL_VERSION, type: "constructor", id: 1, payload: {} });
    await vi.waitFor(() => {
      expect(rejections).toContainEqual({
        channel: "raw-peer",
        type: "constructor",
        reason: "unknown_type",
      });
    });
  });

  it("drops messages over the per-type size limit", async () => {
    const { channel, peer, rejections } = createRawPair({ "note.sent": 100 });
    const texts: string[] = [];
    channel.on("note.sent", ({ text }) => texts.push(text));
    peer.postMessage({
      protocol: PROTOCOL_VERSION,
      type: "note.sent",
      id: 1,
      payload: { text: "x".repeat(200) },
    });
    peer.postMessage({
      protocol: PROTOCOL_VERSION,
      type: "note.sent",
      id: 2,
      payload: { text: "ok" },
    });
    await vi.waitFor(() => {
      expect(texts).toEqual(["ok"]);
    });
    expect(rejections).toContainEqual({
      channel: "raw-peer",
      type: "note.sent",
      reason: "too_large",
    });
  });

  it("drops a schema-invalid event and reports it", async () => {
    const { channel, peer, rejections } = createRawPair();
    const texts: string[] = [];
    channel.on("note.sent", ({ text }) => texts.push(text));
    peer.postMessage({
      protocol: PROTOCOL_VERSION,
      type: "note.sent",
      id: 1,
      payload: { text: 42 },
    });
    await vi.waitFor(() => {
      expect(rejections).toContainEqual({
        channel: "raw-peer",
        type: "note.sent",
        reason: "schema",
      });
    });
    expect(texts).toEqual([]);
  });

  it("rejects a schema-invalid response", async () => {
    const { channel, peer, rejections } = createRawPair();
    peer.onmessage = (event: MessageEvent) => {
      const { id, type } = event.data as { id: number; type: string };
      peer.postMessage({
        protocol: PROTOCOL_VERSION,
        type,
        id: 99,
        replyTo: id,
        payload: { sum: "NaN" },
      });
    };
    const rejection = await channel.request("math.add", { a: 1, b: 2 }).catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(RpcError);
    expect((rejection as RpcError).code).toBe("rpc_invalid_response");
    expect(rejections).toContainEqual({ channel: "raw-peer", type: "math.add", reason: "schema" });
  });

  it("times out a request the peer never answers", async () => {
    const { channel } = createRawPair();
    const rejection = await channel
      .request("math.add", { a: 1, b: 2 }, { timeoutMs: 30 })
      .catch((e: unknown) => e);
    expect(rejection).toBeInstanceOf(RpcError);
    expect((rejection as RpcError).code).toBe("rpc_timeout");
  });

  it("rejects with the abort reason, like fetch", async () => {
    const { channel } = createRawPair();
    const controller = new AbortController();
    const pending = channel.request("math.add", { a: 1, b: 2 }, { signal: controller.signal });
    controller.abort(new Error("user cancelled"));
    await expect(pending).rejects.toThrow("user cancelled");
  });

  it("rejects pending and new requests after close", async () => {
    const { channel } = createRawPair();
    const pending = channel.request("math.add", { a: 1, b: 2 });
    channel.close();
    await expect(pending).rejects.toMatchObject({ code: "rpc_closed" });
    await expect(channel.request("math.add", { a: 1, b: 2 })).rejects.toMatchObject({
      code: "rpc_closed",
    });
  });
});
