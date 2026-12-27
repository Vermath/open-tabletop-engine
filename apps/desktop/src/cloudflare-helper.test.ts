import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudflareHelper, cloudflaredAsset, cloudflaredVersion } from "./cloudflare-helper.js";

const fixture = "this is a harmless test fixture, not a program";
const asset = { name: "connector-test", bytes: fixture.length, sha256: createHash("sha256").update(fixture).digest("hex") };
let profile: string;
function response(body: BodyInit) {
  return Object.defineProperty(new Response(body), "url", { value: "https://release-assets.githubusercontent.com/fixture" });
}
beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "otte-cloudflare-install-"));
  vi.stubEnv("OTTE_CLOUDFLARED_PATH", "");
  vi.stubGlobal("fetch", vi.fn(async () => response(fixture)));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(profile, { recursive: true, force: true });
});

describe("Cloudflare setup", () => {
  it("selects a pinned release for each supported desktop platform", () => {
    for (const platform of ["linux", "win32", "darwin"]) {
      for (const arch of ["x64", "arm64"]) {
        const selected = cloudflaredAsset(platform, arch)!;
        expect(selected.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(selected.bytes).toBeGreaterThan(1_000_000);
        if (platform === "darwin") expect(selected.unpacked).toMatch(/^[0-9a-f]{64}$/);
      }
    }
    expect(cloudflaredAsset("other", "x64")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does nothing until requested and verifies every launch, including after repair", async () => {
    const helper = new CloudflareHelper(profile, "", asset);
    expect(helper.status()).toMatchObject({ state: "missing", downloadBytes: fixture.length });
    await expect(helper.executable()).rejects.toThrow(/set up/i);
    expect(fetch).not.toHaveBeenCalled();
    const installing = helper.install();
    expect(helper.status().state).toBe("installing");
    await Promise.all([installing, helper.install()]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith("https://github.com/cloudflare/cloudflared/releases/download/" + cloudflaredVersion + "/connector-test", expect.anything());
    expect(helper.status().state).toBe("ready");
    const binary = await helper.executable();
    expect(await readFile(binary, "utf-8")).toBe(fixture);
    if (process.platform !== "win32") expect((await stat(binary)).mode & 0o777).toBe(0o700);
    await writeFile(binary, "changed");
    await expect(helper.executable()).rejects.toThrow(/reinstall/i);
    expect(helper.status()).toMatchObject({ state: "missing", problem: expect.stringContaining("Reinstall") });
    await helper.install();
    expect(await helper.executable()).toBe(binary);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["short", fixture + ".", "x".repeat(fixture.length)])("cleans up a failed or altered download", async body => {
    vi.mocked(fetch).mockResolvedValueOnce(response(body));
    const helper = new CloudflareHelper(profile, "", asset);
    await helper.install();
    expect(helper.status()).toMatchObject({ state: "missing", problem: expect.stringMatching(/retry/i) });
    expect(await readdir(join(profile, "tools", cloudflaredVersion))).toEqual([]);
    await expect(helper.executable()).rejects.toThrow();
  });

  it.skipIf(process.platform === "win32")("checks both the Darwin archive and the unpacked helper", async () => {
    await writeFile(join(profile, "cloudflared"), fixture);
    const data = execFileSync("/usr/bin/tar", ["-czf", "-", "-C", profile, "cloudflared"]);
    const archive = {
      name: "mac-test.tgz", bytes: data.length,
      sha256: createHash("sha256").update(data).digest("hex"), unpacked: asset.sha256
    };
    vi.mocked(fetch).mockImplementation(async () => response(new Uint8Array(data)));
    const altered = new CloudflareHelper(profile, "", { ...archive, unpacked: "0".repeat(64) });
    await altered.install();
    expect(altered.status().state).toBe("missing");
    const helper = new CloudflareHelper(profile, "", archive);
    await helper.install();
    expect(await readFile(await helper.executable(), "utf8")).toBe(fixture);
  });

  it("only accepts the externally configured path when absolute and does not replace it", async () => {
    expect(new CloudflareHelper(profile, "relative").status().state).toBe("unavailable");
    const file = join(profile, "fixture");
    await writeFile(file, fixture);
    const helper = new CloudflareHelper(profile, file);
    await helper.install();
    expect(await helper.executable()).toBe(file);
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(helper.status())).not.toContain(file);
  });
});
