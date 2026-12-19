import { expect, test } from "@playwright/test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withTableHost } from "./table-host.js";

test("a chatty local host can flush its log while players are still at the table", async () => {
  const dir = await mkdtemp(join(tmpdir(), "otte-log-test-"));
  const marker = join(dir, "flushed");
  // Fill both the readline queue and the pipe behind it. No game or port required.
  const fixture = `
    const timer = setInterval(() => {}, 60_000);
    process.once("SIGTERM", () => clearInterval(timer));
    console.log("Open http://127.0.0.1:3157");
    const line = "x".repeat(255) + "\\n";
    process.stdout.write(line.repeat(16384), () => {
      require("node:fs").writeFileSync(process.argv[1], "done");
    });
  `;
  try {
    await withTableHost(["--input-type=commonjs", "--eval", fixture, marker], {}, async url => {
      expect(url).toBe("http://127.0.0.1:3157");
      await expect.poll(() => readFile(marker, "utf8").catch(() => ""), { timeout: 5_000 }).toBe("done");
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
