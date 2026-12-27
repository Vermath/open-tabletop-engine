import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudflareSession } from "./cloudflare-session.js";

type Launch = NonNullable<ConstructorParameters<typeof CloudflareSession>[2]>;

function connector() {
  const process = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    pid: 1,
    exitCode: null,
    signalCode: null,
    kill: vi.fn(() => {
      queueMicrotask(() => process.emit("exit", 0));
      return true;
    })
  });
  const launch = vi.fn<Launch>(() => process as unknown as ReturnType<Launch>);
  const session = new CloudflareSession("http://127.0.0.1:43111", { executable: async () => "verified" }, launch);
  return { session, process, launch };
}

afterEach(() => vi.useRealTimers());

describe("Quick Tunnel lifecycle", () => {
  it("announces only the assigned URL after local readiness, reconnects without rotating and cleans up when the helper exits", async () => {
    const { session, process, launch } = connector();
    let ready = false;
    let polls = 0;
    const health = createServer((req, res) => {
      if (req.url === "/ready") polls++;
      res.writeHead(ready ? 200 : 503).end();
    }).listen(0, "127.0.0.1");
    await once(health, "listening");
    const addr = health.address();
    if (!addr || typeof addr === "string") throw new Error();
    try {
      const pending = session.start();
      await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
      expect(launch.mock.calls[0]?.[1]).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(launch.mock.calls[0]?.[1]).not.toBe("http://127.0.0.1:43111");
      process.stderr.write("URL https://wrong.trycloudflare.com.example.test\n");
      process.stderr.write("URL https://wrong.trycloudflare.com/path\n");
      process.stdout.write("Starting metrics server on 127.0.0.1:" + addr.port + "/metrics\n");
      await session.checkConnection();
      expect(polls).toBe(0);
      process.stderr.write("INF | https://copper-wire.tryclou");
      process.stderr.write("dflare.com     |\n");
      await vi.waitFor(() => expect(polls).toBe(1));
      expect(session.status().state).toBe("starting");
      expect(session.status().publicUrl).toBeUndefined();
      ready = true;
      await session.checkConnection();
      await pending;
      const first = session.status();
      expect(first).toMatchObject({ state: "connected", provider: "cloudflare", relayBaseUrl: "https://copper-wire.trycloudflare.com" });
      expect(first.publicUrl).toMatch(/^https:\/\/copper-wire\.trycloudflare\.com\/t\/tbl_[a-zA-Z0-9_-]+$/);
      ready = false;
      await session.checkConnection();
      expect(session.status()).toMatchObject({ state: "reconnecting", publicUrl: first.publicUrl });
      ready = true;
      await session.checkConnection();
      expect(session.status()).toMatchObject({ state: "connected", publicUrl: first.publicUrl });
      process.emit("exit", 1);
      expect(session.status()).toMatchObject({ state: "error", lastError: expect.stringContaining("Share again") });
      expect(session.status().publicUrl).toBeUndefined();
      await expect(fetch(launch.mock.calls[0]![1])).rejects.toThrow();
    } finally {
      session.stop();
      health.closeAllConnections();
      health.close();
    }
  });

  it("can cancel before the helper is launched", async () => {
    const { session, launch } = connector();
    const pending = session.start();
    session.stop();
    await pending;
    expect(launch).not.toHaveBeenCalled();
    expect(session.status().state).toBe("stopped");
  });

  it("can cancel while Cloudflare is connecting", async () => {
    const { session, process, launch } = connector();
    const pending = session.start();
    await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
    session.stop();
    session.stop();
    await pending;
    expect(session.status().state).toBe("stopped");
    expect(process.kill).toHaveBeenCalledOnce();
    await expect(fetch(launch.mock.calls[0]![1])).rejects.toThrow();
  });

  it("keeps desktop shutdown pending until even an unresponsive connector is terminated", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { session, process, launch } = connector();
    process.kill.mockImplementation(() => true);
    const pending = session.start();
    await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
    const closing = session.stop();
    expect(session.stop()).toBe(closing);
    await pending;
    expect(session.status().state).toBe("stopped");
    expect(process.kill).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1500);
    await closing;
    expect(process.kill).toHaveBeenLastCalledWith("SIGKILL");
  });

  it("reports a provisioning failure without exposing connector output", async () => {
    const { session, process, launch } = connector();
    const pending = session.start();
    await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
    process.stderr.write("failed to request quick Tunnel: dial tcp 192.0.2.9:443: connect: connection refused\n");
    process.emit("exit", 1);
    await pending;
    expect(session.status().state).toBe("error");
    expect(session.status().lastError).toContain("api.trycloudflare.com");
    expect(session.status().lastError).not.toContain("192.0.2.9");
  });

  it("explains an edge timeout without revealing the unpublished URL or process output", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { session, process, launch } = connector();
    const pending = session.start();
    await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
    process.stderr.write("INF | https://hidden-link.trycloudflare.com |\nPrivate diagnostics involving an invitation token\n");
    await vi.advanceTimersByTimeAsync(45_100);
    await pending;
    expect(session.status().state).toBe("error");
    expect(session.status().lastError).toContain("7844");
    expect(session.status().lastError).not.toContain("hidden-link");
    expect(session.status().publicUrl).toBeUndefined();
    expect(session.status().lastError).not.toContain("Private");
    expect(process.kill).toHaveBeenCalledOnce();
  });
});
