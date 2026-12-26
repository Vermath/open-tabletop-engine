import type { Page } from "@playwright/test";

/** Sign-in and models are local stand-ins. Changes still go through the fixture API. */
export async function signedInStudio(page: Page) {
  await page.route(/\/ai\/policy$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), enabled: true, status: "enabled", readinessIssues: [], provider: { configured: true, status: "configured", message: "Ready" } } });
  });
  await page.route(/\/ai\/sign-in$/, (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route(/\/ai\/models$/, (route) => route.fulfill({ json: { selectedModel: null, activeModel: "flagship", models: [{ id: "flagship", name: "Flagship", description: "", isDefault: true }, { id: "quick", name: "Quick", description: "", isDefault: false }] } }));
}
