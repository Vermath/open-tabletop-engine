import { expect, type Page, type Route } from "@playwright/test";
import { tableRoute } from "./table-seats.js";

/** Only look at the relevant draft, never the shared snapshot or a saved macro. */
export function draftContains(page: Page, kind: string, text: string) {
  return page.evaluate(({ prefix, text }) => Object.keys(localStorage).some((key) =>
    key.includes(prefix) && localStorage.getItem(key)?.includes(text)), { prefix: "otte:draft:" + kind + ":v1:", text });
}

/** Check the accepted write while this seat is still waiting for the table to refresh. */
export async function withPendingSnapshot(
  page: Page,
  endpoint: string,
  submit: () => Promise<void>,
  check: () => Promise<void>,
) {
  const matches = tableRoute(endpoint);
  const snapshot = "**/api/v1/campaigns/*/snapshot*";
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const hold = async (route: Route) => {
    await pending;
    await route.fallback();
  };
  await page.route(snapshot, hold);
  try {
    const [response] = await Promise.all([
      page.waitForResponse((res) => res.request().method() === "POST" && matches(res.url())),
      page.waitForRequest(snapshot),
      submit(),
    ]);
    expect(response.ok(), "The host accepted the submission").toBe(true);
    await check();
    return response;
  } finally {
    release();
    await page.unroute(snapshot, hold);
  }
}
