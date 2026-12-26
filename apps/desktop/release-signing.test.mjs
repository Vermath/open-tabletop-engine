import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { signingConfiguration } from "./release-signing.mjs";
import { verifyMacRelease } from "./verify-mac-release.mjs";

const builder = createRequire(createRequire(import.meta.url).resolve("electron-builder"));
const { getConfig, validateConfiguration } = builder("app-builder-lib/out/util/config/config.js");
const { expandMacro } = builder("app-builder-lib/out/util/macroExpander.js");

const windows = { OTTE_DESKTOP_RELEASE_TARGET: "windows" };
const mac = { OTTE_DESKTOP_RELEASE_TARGET: "macos" };
const required = { REQUIRE_DESKTOP_SIGNING: "true" };
const certificate = { CSC_LINK: "test.p12", CSC_KEY_PASSWORD: "fixture-password" };
const azure = {
  AZURE_TENANT_ID: "tenant", AZURE_CLIENT_ID: "client", AZURE_CLIENT_SECRET: "fixture-secret",
  AZURE_TRUSTED_SIGNING_ENDPOINT: "https://example.invalid/",
  AZURE_TRUSTED_SIGNING_ACCOUNT_NAME: "account",
  AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME: "profile",
};
const appleId = { APPLE_ID: "owner@example.invalid", APPLE_APP_SPECIFIC_PASSWORD: "fixture-password", APPLE_TEAM_ID: "team" };
const apiKey = { APPLE_API_KEY: "test.p8", APPLE_API_KEY_ID: "key", APPLE_API_ISSUER: "issuer" };
const folders = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

// The first validation compiles electron-builder's full schema on a cold worker.
const configurationTimeoutMs = 20_000;
it.each([
  ["local build", {}],
  ["unsigned Windows", windows],
  ["Windows certificate", { ...windows, ...certificate, ...required }],
  ["Azure Trusted Signing", { ...windows, ...azure, ...required }],
  ["local Mac app", mac],
  ["Developer ID", { ...mac, ...certificate }],
  ["Apple ID notarization", { ...mac, ...certificate, ...appleId, ...required }],
  ["API key notarization", { ...mac, ...certificate, ...apiKey, ...required }],
])("loads valid electron-builder settings for %s without credential values", async (_, env) => {
  for (const name of Object.keys({ ...mac, ...required, ...certificate, ...azure, ...appleId, ...apiKey })) {
    vi.stubEnv(name, env[name]);
  }
  // Load and validate the actual merged configuration, without building or signing.
  const config = await getConfig(import.meta.dirname, null, null);
  await validateConfiguration(config, { isEnabled: false });
  expect(config.win.target).toEqual(["nsis"]);
  expect(config.mac.target).toEqual(["dmg"]);
  expect(JSON.stringify(config)).not.toMatch(/fixture-(password|secret)|test\.p(8|12)|owner@example/);
  if (env.OTTE_DESKTOP_RELEASE_TARGET === "windows") {
    const app = { sanitizedProductName: config.productName, version: "1.2.3" };
    expect(expandMacro(config.nsis.artifactName, "x64", app, { ext: "exe" })).toBe("OpenTabletop-Setup-1.2.3-x64.exe");
  } else {
    expect(config.nsis?.artifactName).toBeUndefined();
  }
  if (env.AZURE_CLIENT_ID) {
    expect(config.win.signtoolOptions).toBeUndefined();
    expect(config.win.azureSignOptions).toEqual({
      endpoint: azure.AZURE_TRUSTED_SIGNING_ENDPOINT, publisherName: "OpenTabletop",
      certificateProfileName: "profile", codeSigningAccountName: "account",
    });
  } else if (env.OTTE_DESKTOP_RELEASE_TARGET === "macos") {
    expect(config.dmg.sign).toBe(Boolean(env.CSC_LINK));
    expect(config.mac.notarize).toBe(Boolean(env.APPLE_ID || env.APPLE_API_KEY));
    if (!env.CSC_LINK) expect(config.mac).toMatchObject({ identity: "-", hardenedRuntime: false });
  } else {
    expect(config.win.signtoolOptions).toEqual({ publisherName: "OpenTabletop" });
    expect(config.win.azureSignOptions).toBeUndefined();
  }
  if (env.CSC_LINK || env.AZURE_CLIENT_ID) expect(config.forceCodeSigning).toBe(true);
}, configurationTimeoutMs);

it("rejects incomplete, ambiguous and missing required signing inputs", () => {
  for (const env of [
    { ...windows, ...required }, { ...mac, ...required }, { ...mac, ...certificate, ...required },
    { ...windows, CSC_KEY_PASSWORD: "fixture-password" }, { ...windows, ...certificate, ...azure },
    { ...windows, ...azure, AZURE_TRUSTED_SIGNING_ENDPOINT: "http://example.invalid/" },
    { ...mac, ...appleId }, { ...mac, ...apiKey }, { ...mac, ...certificate, ...appleId, ...apiKey },
    ...Object.keys(azure).map(key => ({ ...windows, ...azure, [key]: "" })),
    ...Object.keys(appleId).map(key => ({ ...mac, ...certificate, ...appleId, [key]: "" })),
    ...Object.keys(apiKey).map(key => ({ ...mac, ...certificate, ...apiKey, [key]: "" })),
  ]) expect(() => signingConfiguration(env)).toThrow();
});

// Stub native commands on every OS. The workflow runs these against the real image.
function diskImage(env, fail = "") {
  const folder = mkdtempSync(join(tmpdir(), "release-image-"));
  folders.push(folder);
  writeFileSync(join(folder, "OpenTabletop Installer.dmg"), "");
  const calls = [];
  function run(tool, args) {
    calls.push([tool, ...args]);
    const action = args[0];
    const path = args.at(-1);
    if (action === "attach") writeFileSync(join(path, "OpenTabletop.app"), "");
    if (action === "detach") unlinkSync(join(path, "OpenTabletop.app"));
    if (action === "--display") {
      if (env.CSC_LINK) return { status: 0, stderr: "Authority=Developer ID Application: Test" };
      if (path.endsWith(".app")) return { status: 0, stderr: "Signature=adhoc" };
      return { status: 1, stderr: fail === "damaged" ? "invalid signature" : "code object is not signed at all" };
    }
    if (fail === action || fail === args[1]) return { status: 1 };
    if (action === "notarytool") return { status: 0, stdout: JSON.stringify({ status: fail === "deny" ? "Invalid" : "Accepted" }) };
    return { status: 0 };
  }
  return { calls, verify: () => verifyMacRelease(folder, env, run) };
}

it("accepts ad-hoc and signed-only Mac releases while refusing broken images", () => {
  expect(diskImage(mac).verify()).toBe("Unsigned");
  expect(diskImage(mac, "damaged").verify).toThrow();
  expect(diskImage(mac, "--verify").verify).toThrow();
  expect(diskImage({ ...mac, ...certificate }).verify()).toBe("Signed");
  expect(diskImage({ ...mac, ...certificate }, "--verify").verify).toThrow();
});

it.each([["--key", apiKey], ["--apple-id", appleId]])("staples and checks the final DMG using %s", (flag, inputs) => {
  const env = { ...mac, ...certificate, ...inputs, ...required };
  const { verify, calls } = diskImage(env);
  expect(verify()).toBe("Notarized");
  const commands = calls.filter(([tool]) => tool === "xcrun");
  expect(commands.map(([, , action]) => action)).toEqual(["submit", "staple", "validate"]);
  expect(commands[0]).toContain(flag);
  expect(commands[0][3]).toMatch(/\.dmg$/);
  expect(calls.filter(([tool]) => tool === "spctl")).toHaveLength(2);
  expect(calls.at(-1).slice(0, 2)).toEqual(["hdiutil", "detach"]);
  for (const failure of ["submit", "deny", "staple", "validate", "--verify", "--assess"]) {
    const broken = diskImage(env, failure);
    expect(broken.verify).toThrow();
    if (failure === "--assess") expect(broken.calls.at(-1).slice(0, 2)).toEqual(["hdiutil", "detach"]);
  }
});
