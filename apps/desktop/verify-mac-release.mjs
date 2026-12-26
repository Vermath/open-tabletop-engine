import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signingConfiguration } from "./release-signing.mjs";

function singleArtifact(directory, suffix) {
  const files = readdirSync(directory).filter(file => file.endsWith(suffix));
  if (files.length !== 1) throw new Error("Expected exactly one " + suffix + " in " + directory);
  return join(directory, files[0]);
}

export function verifyMacRelease(directory, env, run = spawnSync) {
  const { dmg, mac } = signingConfiguration(env);
  const image = singleArtifact(directory, ".dmg");
  // Never print an argument list or notarization credentials on a failed command.
  function invoke(command, ...args) {
    const result = run(command, args, { encoding: "utf8" });
    if (result.error || result.status == null) throw new Error("Could not run " + command);
    return result;
  }
  function check(command, ...args) {
    const result = invoke(command, ...args);
    if (result.status !== 0) throw new Error(command + " " + args[0] + " failed.");
    return result.stdout;
  }
  function signature(path) {
    const result = invoke("codesign", "--display", "--verbose=4", path);
    if (result.status === 0) {
      if (result.stderr.includes("Authority=Developer ID Application:")) return "developer";
      if (result.stderr.includes("Signature=adhoc")) return "local";
    } else if (result.stderr.includes("code object is not signed at all")) return "unsigned";
    throw new Error("Unexpected signature on " + path);
  }

  const imageSignature = signature(image);
  const signed = imageSignature === "developer";
  if (imageSignature !== (dmg.sign ? "developer" : "unsigned")) {
    throw new Error("Disk image signature does not match the release configuration.");
  }
  if (signed) check("codesign", "--verify", "--strict", image);
  if (mac.notarize) {
    // electron-builder notarizes the application before constructing the image.
    // Submit and staple the final, independently signed DMG before checksumming.
    const auth = env.APPLE_API_KEY
      ? ["--key", env.APPLE_API_KEY, "--key-id", env.APPLE_API_KEY_ID, "--issuer", env.APPLE_API_ISSUER]
      : ["--apple-id", env.APPLE_ID, "--password", env.APPLE_APP_SPECIFIC_PASSWORD, "--team-id", env.APPLE_TEAM_ID];
    const response = check("xcrun", "notarytool", "submit", image, "--wait", "--output-format", "json", ...auth);
    if (JSON.parse(response).status !== "Accepted") throw new Error("Apple did not accept the disk image.");
    check("xcrun", "stapler", "staple", image);
    check("xcrun", "stapler", "validate", image);
    check("codesign", "--verify", "--strict", image);
  }

  // Inspect the app distributed inside the final image, even when the builder
  // left an unpacked app on the runner for the Playwright startup check.
  const mount = mkdtempSync(join(tmpdir(), "otte-dmg-"));
  try {
    check("hdiutil", "attach", image, "-readonly", "-nobrowse", "-mountpoint", mount);
    try {
      const app = singleArtifact(mount, ".app");
      check("codesign", "--verify", "--deep", "--strict", app);
      if (signature(app) !== (signed ? "developer" : "local")) throw new Error("Unexpected app signing identity.");
      const appStatus = invoke("spctl", "--assess", "--type", "execute", app).status;
      const imageStatus = invoke("spctl", "--assess", "--type", "open", "--context", "context:primary-signature", image).status;
      if (mac.notarize && (appStatus || imageStatus)) throw new Error("Gatekeeper rejected the app or disk image.");
      return !signed ? "Unsigned" : mac.notarize ? "Notarized" : "Signed";
    } finally {
      check("hdiutil", "detach", mount);
    }
  } finally {
    rmdirSync(mount);
  }
}

if (import.meta.main) {
  const status = verifyMacRelease("apps/desktop/release", process.env);
  appendFileSync(process.env.GITHUB_OUTPUT, "status=" + status + "\n");
}
