import type { EngineEvent } from "@open-tabletop/api-contracts";
import { afterEach, expect, expectTypeOf, it, vi } from "vitest";
import { OpenTabletopClient, type RealtimeMessageData, type RealtimeWebSocketConstructor } from "./index.js";

const client = new OpenTabletopClient("https://table.test");
const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const frame = (sequence: number) => JSON.stringify({
  id: `event-${sequence}`, campaignId: "camp", type: "chat.message.created", sequence,
  timestamp: "2026-12-18T10:00:00Z", payload: { body: "Café · 魔法 🎲" }
});

afterEach(() => vi.unstubAllGlobals());

it("requests ArrayBuffers on browser sockets and decodes mixed relay frames synchronously in order", () => {
  class BrowserSocket {
    binaryType: BinaryType = "blob";
  }
  vi.stubGlobal("WebSocket", BrowserSocket);
  const socket = client.connectRealtime("camp");
  expect(socket.binaryType).toBe("arraybuffer");

  expectTypeOf<RealtimeMessageData>().toEqualTypeOf<string | ArrayBuffer>();
  expectTypeOf<Parameters<typeof client.parseRealtimeMessage>[0]>()
    .toEqualTypeOf<RealtimeMessageData | MessageEvent<RealtimeMessageData>>();
  const frames = [
    new MessageEvent("message", { data: bytes(frame(1)) }),
    new MessageEvent("message", { data: frame(2) }),
    bytes(frame(3)),
    frame(4),
  ];
  const events = frames.map((message) => client.parseRealtimeMessage<EngineEvent<{ body: string }>>(message));
  expectTypeOf(events).toEqualTypeOf<EngineEvent<{ body: string }>[]>();
  expect(events.map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
  for (const event of events) expect(event.payload.body).toBe("Café · 魔法 🎲");
});

it("keeps custom text-only sockets working without a writable binaryType", () => {
  class TextSocket {
    constructor(readonly url: string, readonly protocols?: string[]) { Object.freeze(this); }
  }
  class FixedSocket extends TextSocket {
    get binaryType() { return "blob"; }
  }
  for (const Socket of [TextSocket, FixedSocket]) {
    const socket = client.connectRealtime("camp", {
      WebSocket: Socket as unknown as RealtimeWebSocketConstructor, protocols: ["otte.v1"]
    });
    expect(socket).toBeInstanceOf(Socket);
    expect(socket).toMatchObject({ url: "wss://table.test/api/v1/realtime?campaignId=camp", protocols: ["otte.v1"] });
    expect(Object.hasOwn(socket, "binaryType")).toBe(false);
  }
});

it("rejects malformed frames without corrupting the next event", () => {
  const invalid = new TextEncoder().encode('{"body":"x"}');
  invalid[invalid.indexOf("x".charCodeAt(0))] = 0xff;
  expect(() => client.parseRealtimeMessage(invalid.buffer)).toThrow(TypeError);
  expect(() => client.parseRealtimeMessage(bytes('{"type":'))).toThrow(SyntaxError);
  expect(() => client.parseRealtimeMessage("broken")).toThrow(SyntaxError);
  expect(() => client.parseRealtimeMessage(bytes("null"))).toThrow(TypeError);
  expect(() => client.parseRealtimeMessage("[]")).toThrow(TypeError);
  const recovered = client.parseRealtimeMessage(bytes(frame(5)));
  expectTypeOf(recovered).toEqualTypeOf<EngineEvent>();
  expect(recovered.sequence).toBe(5);
});
