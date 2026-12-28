import { tabletopTests } from "./playwright.config.js";

// The service worker and offline entry are only emitted by the production build.
export default {
  ...tabletopTests(true),
  testDir: "./tests",
  // Exercise uploads and live board changes through the same-origin proxy, too.
  testMatch: [
    "**/web-build/**/*.spec.ts",
    "**/e2e/page-clips.spec.ts",
    "**/e2e/chat-private-delivery.spec.ts",
    "**/e2e/archive-stream.spec.ts",
    "**/e2e/compendium-placement.spec.ts",
    "**/e2e/workspace-loading.spec.ts",
  ],
};
