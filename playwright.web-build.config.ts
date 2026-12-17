import { tabletopTests } from "./playwright.config.js";

// The service worker and offline entry are only emitted by the production build.
export default tabletopTests(true);
