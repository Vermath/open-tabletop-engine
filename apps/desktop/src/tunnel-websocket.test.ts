import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RelayTunnelSession, relayWebSocketMessageMaxBytes } from "./tunnel-client.js";

class FakeSocket extends EventEmitter {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static latest: FakeSocket;
  readyState: number = FakeSocket.CONNECTING;
  readonly sent: Array<string | Buffer> = [];

  constructor() {
    super();
    FakeSocket.latest = this;
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.emit("open");
  }

  send(body: string | Buffer) {
    this.sent.push(body);
  }

  close(code: number, reason = "") {
    this.readyState = FakeSocket.CLOSED;
    this.emit("close", code, Buffer.from(reason));
  }

  terminate() {
    this.close(1006);
  }
}

vi.mock("ws", () => ({ get default() { return FakeSocket; } }));

let host: FakeSocket;
let session: RelayTunnelSession;

beforeEach(async () => {
  const slug = "tbl_desktop_test_publication";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    slug, hostToken: "ott_host_test", publicUrl: "https://relay.test/t/" + slug,
  }, { status: 201 })));
  host = new FakeSocket();
  session = new RelayTunnelSession({
    relayBaseUrl: "https://relay.test",
    localWebBaseUrl: "http://127.0.0.1:3000",
    relayWebSocketFactory() {
      queueMicrotask(() => host.open());
      return host as never;
    },
  });
  await session.start();
  host.sent.length = 0;
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await session.stop();
});

function receive(frame: object) {
  host.emit("message", Buffer.from(JSON.stringify(frame)));
}

function connect(socketId: string) {
  receive({ type: "ws.open", socketId, path: "/api/v1/realtime", headers: { origin: "https://relay.test" } });
  return FakeSocket.latest;
}

function message(socketId: string, body: string | Buffer, text?: boolean) {
  const bytes = typeof body === "string" ? Buffer.from(body) : body;
  return { type: "ws.message", socketId, bodyBase64: bytes.toString("base64"), ...(text !== undefined && { text }) };
}

function sent() {
  return host.sent.map(frame => JSON.parse(frame.toString()));
}

describe("desktop WebSocket tunnel", () => {
  const chat = JSON.stringify({ type: "chat.message", body: "Prêt 🎲" });

  it("preserves text and binary data in order during and after the local handshake", () => {
    const local = connect("one");
    const binary = Buffer.from([0, 255, 254]);
    receive(message("one", chat, true));
    receive(message("one", binary));
    receive(message("one", "", true));
    expect(local.sent).toEqual([]);
    local.open();
    receive(message("one", "\ufeff" + chat, true));
    receive(message("one", chat, false));
    receive(message("one", Buffer.alloc(0)));
    expect(local.sent).toStrictEqual([chat, binary, "", "\ufeff" + chat, Buffer.from(chat), Buffer.alloc(0)]);
  });

  it("marks only explicit text events when ws delivers buffers from the local server", () => {
    const local = connect("one");
    local.open();
    local.emit("message", Buffer.from(chat), false);
    local.emit("message", Buffer.from(chat), true);
    local.emit("message", Buffer.from(chat));
    local.emit("message", Buffer.alloc(0), false);
    expect(sent()).toStrictEqual([message("one", chat, true), message("one", chat), message("one", chat), message("one", "", true)]);
  });

  it("closes only the affected sockets on invalid UTF-8, malformed flags or a failed write", async () => {
    const healthy = connect("healthy");
    healthy.open();
    const invalid = Buffer.from([0xc3, 0x28]);
    connect("early");
    receive(message("early", invalid, true));
    connect("late").open();
    receive(message("late", invalid, true));
    connect("flag").open();
    receive({ ...message("flag", chat), text: "yes" });
    const broken = connect("write");
    broken.open();
    broken.send = () => { throw new Error("write failed"); };
    receive(message("write", chat, true));
    await Promise.resolve();
    expect(sent()).toMatchObject([
      { type: "ws.close", socketId: "early", code: 1007 },
      { type: "ws.close", socketId: "late", code: 1007 },
      { type: "ws.close", socketId: "flag", code: 1002 },
      { type: "ws.close", socketId: "write", code: 1011 },
    ]);
    receive(message("healthy", invalid));
    receive(message("healthy", chat, true));
    expect(healthy.sent).toStrictEqual([invalid, chat]);
    expect(session.status().state).toBe("connected");
  });

  it("enforces queued and single-frame limits in bytes on both hops", () => {
    const half = "🎲".repeat(relayWebSocketMessageMaxBytes / 8);
    connect("waiting");
    receive(message("waiting", half, true));
    receive(message("waiting", half, true));
    expect(sent()).toEqual([]);
    receive(message("waiting", "x", true));
    connect("oversized").open();
    receive(message("oversized", half + half + "x", true));
    const local = connect("local");
    local.open();
    local.emit("message", Buffer.alloc(relayWebSocketMessageMaxBytes + 1), false);
    expect(sent()).toMatchObject([
      { type: "ws.close", socketId: "waiting", code: 1013 },
      { type: "ws.close", socketId: "oversized", code: 1009 },
      { type: "ws.close", socketId: "local", code: 1009 },
    ]);
  });
});
