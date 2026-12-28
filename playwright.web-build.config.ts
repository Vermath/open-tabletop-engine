import { tabletopTests } from "./playwright.config.js";

// The service worker and offline entry are only emitted by the production build.
export default {
  ...tabletopTests(true),
  testDir: "./tests",
  // Module workers need correct production MIME types and policy headers.
  testMatch: ["**/web-build/**/*.spec.ts", "**/e2e/page-clips.spec.ts", "**/e2e/chat-private-delivery.spec.ts"],
};
