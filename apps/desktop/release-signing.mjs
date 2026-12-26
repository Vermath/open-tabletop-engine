const azure = [
  "AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET",
  "AZURE_TRUSTED_SIGNING_ENDPOINT", "AZURE_TRUSTED_SIGNING_ACCOUNT_NAME",
  "AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME",
];
const appleId = ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"];
const apiKey = ["APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER"];
const publisherName = "OpenTabletop";

// electron-builder reads credentials from its environment. Only public
// signing metadata belongs in the effective config it may write to disk.
export function signingConfiguration(env) {
  const target = env.OTTE_DESKTOP_RELEASE_TARGET;
  const signtool = { signtoolOptions: { publisherName } };
  if (!target) return { win: signtool }; // Keep local builds and CLI overrides intact.

  const has = (name) => Boolean(env[name]?.trim());
  const complete = (keys) => {
    const missing = keys.filter((name) => !has(name));
    if (missing.length) throw new Error("Missing signing inputs: " + missing.join(", "));
  };
  const certificate = has("CSC_LINK");
  const required = env.REQUIRE_DESKTOP_SIGNING?.toLowerCase() === "true";
  if (has("CSC_KEY_PASSWORD") && !certificate) throw new Error("CSC_KEY_PASSWORD requires CSC_LINK.");

  if (target === "windows") {
    // Keep the published asset name identical to the one in SHA256SUMS.
    const nsis = { artifactName: "${productName}-Setup-${version}-${arch}.${ext}" };
    if (azure.some(has)) {
      if (certificate) throw new Error("Choose either Azure Trusted Signing or a Windows certificate.");
      complete(azure);
      const endpoint = env.AZURE_TRUSTED_SIGNING_ENDPOINT;
      const url = URL.parse(endpoint);
      if (url?.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
        throw new Error("Azure Trusted Signing requires an HTTPS endpoint without credentials.");
      }
      return {
        forceCodeSigning: true,
        nsis,
        win: { azureSignOptions: {
          publisherName, endpoint,
          codeSigningAccountName: env.AZURE_TRUSTED_SIGNING_ACCOUNT_NAME,
          certificateProfileName: env.AZURE_TRUSTED_SIGNING_CERTIFICATE_PROFILE_NAME,
        } },
      };
    }
    if (required && !certificate) throw new Error("Windows signing is required.");
    return { win: signtool, nsis, forceCodeSigning: certificate };
  }

  if (target !== "macos") throw new Error("Unknown desktop release target.");
  const withKey = apiKey.some(has);
  const withId = has("APPLE_ID") || has("APPLE_APP_SPECIFIC_PASSWORD");
  if (withId && withKey) throw new Error("Choose either an Apple ID or an App Store Connect API key.");
  const notarize = withId || withKey || has("APPLE_TEAM_ID");
  if (!certificate) {
    if (required || notarize) throw new Error("A Developer ID certificate is required.");
    // Apple silicon requires a local signature even for the unsigned release.
    return { mac: { identity: "-", hardenedRuntime: false, notarize: false }, dmg: { sign: false } };
  }
  if (required || notarize) complete(withKey ? apiKey : appleId);
  return { forceCodeSigning: true, mac: { notarize }, dmg: { sign: true } };
}

export default function releaseSigning() {
  return signingConfiguration(process.env);
}
