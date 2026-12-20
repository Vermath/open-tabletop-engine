import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect } from "@playwright/test";
import { desktopTestEnv } from "../e2e/desktop-fixtures.js";

export async function withTableHost(args: string[], env: Record<string, string>, visit: (origin: string) => Promise<void>) {
  const host = spawn(process.execPath, args, { env: { ...desktopTestEnv(), ...env }, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(host, "close");
  const deadline = setTimeout(() => host.kill("SIGKILL"), 30_000);
  try {
    let origin: string | undefined;
    const lines = createInterface({ input: host.stdout });
    for await (const line of lines) {
      origin = /^Open (http:\/\/127\.0\.0\.1:\d+)\/?(?:\s|$)/.exec(line)?.[1];
      if (origin) break;
    }
    if (!origin) throw new Error("The local table stopped before announcing its loopback address.");
    // The iterator can pause the pipe when its queue fills during play.
    // Stop parsing after the address and drain the rest until the host exits.
    lines.close();
    host.stdout.resume();
    clearTimeout(deadline);
    await visit(origin);
    return origin;
  } finally {
    clearTimeout(deadline);
    host.kill("SIGTERM");
    const force = setTimeout(() => host.kill("SIGKILL"), 10_000);
    const [code, signal] = await closed.finally(() => clearTimeout(force));
    // Windows terminates child processes directly on SIGTERM.
    if (process.platform !== "win32") expect(code, signal ?? "Host exit code").toBe(0);
  }
}
