import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { get } from "node:http";
import { createInterface } from "node:readline";
import type { CloudflareHelper } from "./cloudflare-helper.js";
import { openCloudflareOrigin } from "./cloudflare-origin.js";
import type { DesktopShareStatus } from "./desktop-api.js";
import { verifiedRelayMount } from "./relay-mount.js";

const closed = { provider: "cloudflare", relayBaseUrl: "https://trycloudflare.com" } as const;
const startupFailure = "Cloudflare could not connect. Check your network, then retry or use the relay.";
const interrupted = "Cloudflare stopped. Share again and send players the new link.";

/** In particular, do not inherit TUNNEL_TOKEN, named-tunnel config or API credentials. */
function startHelper(executable: string, url: string) {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ["SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "PATH"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return spawn(executable, ["tunnel", "--config=", "--no-autoupdate", "--grace-period", "0s", "--metrics", "127.0.0.1:0", "--url", url], {
    env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
  });
}

// Cloudflare prints the assigned address before it connects to the edge.
// /ready is the local connector's readiness check. No public probe or invite is sent.
function ready(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const check = get({ hostname: "127.0.0.1", port, path: "/ready", agent: false, signal: AbortSignal.timeout(2000) }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    check.once("error", () => resolve(false));
  });
}

export class CloudflareSession {
  private value: DesktopShareStatus = { ...closed, state: "starting" };
  private origin?: Awaited<ReturnType<typeof openCloudflareOrigin>>;
  private child?: ReturnType<typeof startHelper>;
  private timer?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private finish?: () => void;
  private checking = false;
  private metricsPort?: number;
  private remote?: string;
  private readonly slug = "tbl_" + randomBytes(20).toString("base64url");
  private ended = false;
  private closing?: Promise<void>;

  constructor(
    private readonly localWebBaseUrl: string,
    private readonly helper: Pick<CloudflareHelper, "executable">,
    private readonly launch = startHelper
  ) {}

  status(): DesktopShareStatus {
    return { ...this.value };
  }

  async start() {
    if (this.ended || this.origin) return;
    try {
      const executable = await this.helper.executable();
      if (this.ended) return;
      const origin = await openCloudflareOrigin();
      if (this.ended) return origin.close();
      this.origin = origin;
      const child = this.child = this.launch(executable, origin.url);
      await new Promise<void>(resolve => {
        this.finish = resolve;
        this.deadline = setTimeout(() => this.fail(this.connectionProblem()), 45_000);
        child.once("error", () => this.fail("Could not run cloudflared. Check installation and execution permissions."));
        child.once("exit", () => this.fail(this.value.state === "starting" ? this.connectionProblem() : interrupted));
        for (const input of [child.stdout, child.stderr]) {
          const lines = createInterface({ input });
          lines.on("error", () => this.fail(startupFailure));
          lines.on("line", line => this.readStartup(line));
        }
      });
    } catch {
      this.fail("Cloudflare setup failed. Check cloudflared and retry, or use the relay.");
    }
  }

  // Distinguish acquiring a hostname over HTTPS from connecting to the edge.
  // Connector output can include sensitive details and must stay local.
  private connectionProblem() {
    return this.remote
      ? "Cloudflare assigned a link but the tunnel didn’t connect. Check outbound access on port 7844 or use the relay."
      : "Cloudflare couldn’t create a link. Check HTTPS access to api.trycloudflare.com or use the relay.";
  }

  private readStartup(line: string) {
    if (this.ended || this.value.state !== "starting") return;
    this.remote ??= /(?:^|[\s|])(https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com)(?=[\s|]|$)/.exec(line)?.[1];
    const port = Number(/Starting metrics server on 127\.0\.0\.1:(\d{1,5})\/metrics\b/.exec(line)?.[1]);
    if (port > 0 && port <= 65535) this.metricsPort ??= port;
    if (!this.timer) void this.checkConnection();
  }

  async checkConnection() {
    if (this.ended || this.checking || !this.remote || !this.metricsPort) return;
    clearTimeout(this.timer);
    this.checking = true;
    try {
      const connected = await ready(this.metricsPort);
      if (this.ended) return;
      if (connected && this.value.state !== "connected") {
        const publicUrl = this.remote + "/t/" + this.slug;
        this.origin!.publish(verifiedRelayMount({
          localWebBaseUrl: this.localWebBaseUrl, relayBaseUrl: this.remote
        }, { slug: this.slug, publicUrl }));
        this.value = {
          provider: "cloudflare", state: "connected", relayBaseUrl: this.remote,
          tableSlug: this.slug, publicUrl, since: new Date().toISOString()
        };
        clearTimeout(this.deadline);
        this.finish?.();
      } else if (!connected && this.value.state === "connected") {
        this.value = { ...this.value, state: "reconnecting", since: new Date().toISOString() };
      }
      this.timer = setTimeout(() => void this.checkConnection(), connected ? 8000 : 1000);
    } catch {
      this.fail(startupFailure);
    } finally {
      this.checking = false;
    }
  }

  private fail(lastError: string) {
    if (this.ended) return;
    void this.stop();
    this.value = { ...closed, state: "error", lastError };
  }

  stop() {
    if (this.ended) return this.closing;
    this.ended = true;
    this.value = { ...closed, state: "stopped" };
    clearTimeout(this.timer);
    clearTimeout(this.deadline);
    // Revoke access immediately, even if the helper is still draining.
    this.origin?.close();
    const child = this.child;
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      // Electron waits for stop() before quitting. Keep the fallback alive
      // if a connector ignores SIGTERM so it cannot outlive the local port.
      this.closing = new Promise<void>(resolve => {
        const force = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 1500);
        child.once("exit", () => { clearTimeout(force); resolve(); });
        child.kill();
      });
    }
    this.finish?.();
    return this.closing;
  }
}
