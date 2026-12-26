import { expect, test, type Page } from "@playwright/test";
import { tableSeat } from "./table-seats.js";

// Keep the simulated provider's sign-in responses on Playwright's routes.
test.use({ hasTouch: true, viewport: { width: 876, height: 551 }, serviceWorkers: "block" });

/** A server whose ChatGPT account is signed out until `signIn` is called. Every refused action gets a new code, as OpenAI's do. */
async function signedOutServer(page: Page, admin: boolean) {
  const server = { signedIn: false, codes: 0, actions: [] as { path: string; body: Record<string, unknown> }[] };
  await page.route(/\/ai\/policy$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), enabled: true, status: "enabled", readinessIssues: [], provider: { configured: true, status: "configured", message: "Ready" } } });
  });
  await page.route(/\/ai\/sign-in$/, (route) => route.fulfill({ json: { signedIn: server.signedIn } }));
  await page.route(/\/ai\/(threads|session-recap|generate-map-asset)$/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    server.actions.push({ path: new URL(route.request().url()).pathname.split("/").at(-1)!, body: route.request().postDataJSON() });
    if (server.signedIn) return route.fulfill({ json: { thread: { id: "thr_signed_in", status: "completed" }, events: [{ type: "message.completed", content: "The gate is guarded." }], assistantMessage: "The gate is guarded." } });
    server.codes += 1;
    return route.fulfill({ status: 428, json: { error: "codex_auth_required", message: "Codex app-server ChatGPT sign-in is required.",
      codexAuth: admin ? { type: "chatgptDeviceCode", loginId: `login-${server.codes}`, verificationUrl: "https://auth.openai.test/codex/device", userCode: `ABCD-000${server.codes}` } : { type: "chatgptDeviceCode" } } });
  });
  await page.context().route("https://auth.openai.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>OpenAI</h1>" }));
  return server;
}

const openRecap = async (page: Page) => {
  await page.getByRole("button", { name: "AI Studio", exact: true }).tap();
  await page.getByRole("button", { name: /^Session recap/ }).tap();
};

const signIn = (page: Page) => page.getByRole("dialog", { name: "Sign in to OpenAI", exact: true });

test("asking the agent while signed out leads to OpenAI and then answers by itself", async ({ page, context }) => {
  const server = await signedOutServer(page, true);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Tools", exact: true }).tap();
  await page.getByRole("button", { name: "AI Agent", exact: true }).tap();
  const agent = page.getByRole("complementary", { name: "AI Agent" });
  await agent.getByLabel("AI Agent prompt").fill("Who guards the gate?");
  await agent.getByRole("button", { name: "Send", exact: true }).tap();

  const dialog = signIn(page);
  await expect(dialog).toContainText("ABCD-0001");
  const link = dialog.getByRole("link", { name: "Go to OpenAI sign-in" });
  const box = (await link.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(551);
  const [openai] = await Promise.all([context.waitForEvent("page"), link.tap()]);
  await expect(openai.getByRole("heading", { name: "OpenAI" })).toBeVisible();

  // Closing keeps the request. Coming back to it asks for a code that still works.
  await dialog.getByRole("button", { name: "Close", exact: true }).tap();
  await agent.getByRole("button", { name: "Sign in to OpenAI" }).tap();
  await expect(dialog).toContainText("ABCD-0002");

  // Waiting must not ask again: a new request would replace the code being typed.
  await page.waitForResponse(/\/ai\/sign-in$/);
  expect(server.codes).toBe(2);
  await expect(dialog).toContainText("ABCD-0002");
  server.signedIn = true;
  await openai.close();
  await expect(dialog).toHaveCount(0, { timeout: 10_000 });
  await expect(agent).toContainText("The gate is guarded.");
  expect(server.actions.map((action) => [action.path, action.body.prompt])).toEqual(Array(3).fill(["threads", "Who guards the gate?"]));
});

test("an Agent retry after sign-in honors a switch back to manual approval", async ({ page }) => {
  const server = await signedOutServer(page, true);
  let release = () => {};
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/ai\/threads$/, async (route) => { await waiting; await route.fallback(); });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Tools", exact: true }).tap();
  await page.getByRole("button", { name: "AI Agent", exact: true }).tap();
  const agent = page.getByRole("complementary", { name: "AI Agent" });
  const mode = agent.getByRole("combobox", { name: "AI Agent approval mode" });
  try {
    await mode.selectOption("auto");
    await agent.getByLabel("AI Agent prompt").fill("Who guards the gate?");
    const sent = page.waitForRequest(/\/ai\/threads$/);
    await agent.getByRole("button", { name: "Send", exact: true }).tap();
    await sent;
    await mode.selectOption("manual");
    release();
    await expect(signIn(page)).toContainText("ABCD-0001");
    server.signedIn = true;
    await expect(agent).toContainText("The gate is guarded.", { timeout: 10_000 });
    expect(server.actions.map(({ body }) => body.approvalMode)).toEqual(["auto", "manual"]);
  } finally {
    release();
  }
});

test("an AI Studio action leads to the same sign-in, and closing it drops the action", async ({ page }) => {
  const server = await signedOutServer(page, true);
  await tableSeat(page, "gm");
  await openRecap(page);
  await page.getByRole("button", { name: "Recap Session" }).tap();
  const dialog = signIn(page);
  await expect(dialog).toContainText("ABCD-0001");
  await dialog.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(dialog).toHaveCount(0);
  server.signedIn = true;
  await page.waitForTimeout(4_500);
  expect(server.actions).toHaveLength(1);

  server.signedIn = false;
  await page.getByRole("button", { name: "Recap Session" }).tap();
  await expect(dialog).toContainText("ABCD-0002");
  server.signedIn = true;
  await expect(dialog).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => server.actions.length).toBe(3);
});

test("someone who cannot sign the server in is told who can", async ({ page }) => {
  await signedOutServer(page, false);
  await tableSeat(page, "gm");
  await openRecap(page);
  await page.getByRole("button", { name: "Recap Session" }).tap();
  await expect(signIn(page)).toContainText("Ask a server admin to sign in.");
  await expect(signIn(page).getByRole("link")).toHaveCount(0);
});

test("the local demo sends people to sign in instead of a dead end", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play the adventure" }).tap();
  await page.getByRole("button", { name: "AI Studio", exact: true }).tap();
  const note = page.getByRole("status", { name: "AI availability" });
  await expect(note).toContainText("Sign in to use AI.");
  await note.getByRole("button", { name: "Go to sign-in" }).tap();
  await expect(page.getByRole("textbox", { name: "Login email" })).toBeVisible();
});
