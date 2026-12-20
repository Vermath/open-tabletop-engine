import type { Page } from "@playwright/test";

type RouteArgs = Parameters<Page["route"]>;

// Removing the last route in Chromium can stall a request sent immediately
// after the first response. Leave interception active for the test's page.
export function routeOnce(page: Page, url: RouteArgs[0], handler: RouteArgs[1]) {
  let used = false;
  return page.route(url, (route, request) => {
    if (used) return route.fallback();
    used = true;
    return handler(route, request);
  });
}
