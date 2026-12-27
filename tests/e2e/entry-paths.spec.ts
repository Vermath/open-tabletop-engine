import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { capture } from "./map-drawing.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign, watchForSentText } from "./table-seats.js";

const account = () => ({ email: "entry-" + randomUUID() + "@example.test", password: randomUUID() });

test("keyboard navigation keeps the welcome actions and password controls in view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a campaign" }).focus();
  await page.keyboard.press("Tab");
  const canvas = page.getByRole("button", { name: "Try Blank Canvas" });
  await expect(canvas).toBeFocused();
  await expect(canvas).toBeInViewport({ ratio: .99 });

  await page.setViewportSize({ width: 768, height: 600 });
  await page.locator(".auth-shell").evaluate(shell => shell.scrollTo(0, 0));
  await page.getByLabel("Login email").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Login password")).toBeInViewport({ ratio: .99 });
  await page.keyboard.press("Tab");
  const reveal = page.getByRole("button", { name: "Show password" });
  await expect(reveal).toBeFocused();
  await expect(reveal).toBeInViewport({ ratio: .99 });
});

test("password recovery starts at the email step and returns focus to help", async ({ page }) => {
  await page.goto("/");
  const password = page.getByLabel("Login password");
  const help = page.getByRole("button", { name: "Forgot password?" });
  const reset = page.getByRole("heading", { name: "Reset Password" });
  for (const [width, height] of [[320, 568], [568, 320], [844, 390], [915, 412]] as const) {
    await page.setViewportSize({ width, height });
    await page.getByLabel("Login email").press("Tab");
    await expect(password).toBeFocused();
    await password.fill("temporary local entry");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.locator(".entry-shell").evaluate(shell => shell.scrollTo(0, shell.scrollHeight));
    if (width === 568 || width === 915) await help.press("Enter");
    else await help.click();
    await expect(reset).toBeFocused();
    await expect(reset).toBeInViewport({ ratio: .99 });
    await expect(page.getByLabel("Reset email")).toBeInViewport({ ratio: .99 });
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeInViewport({ ratio: .99 });
    expect(await page.locator(".auth-shell").evaluate(shell => shell.scrollTop)).toBe(0);
    await page.getByRole("button", { name: "Back to sign in" }).click();
    await expect(help).toBeFocused();
    await expect(help).toBeInViewport({ ratio: .99 });
    await expect(password).toHaveValue("");
    await expect(password).toHaveAttribute("type", "password");
  }
});

test("welcome keeps translated titles clear of artwork and the whole choice reachable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => { localStorage.setItem("otte.locale", "es"); });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "La Bóveda de Ascuas" })).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.dataset.textSize = "largest";
    await document.fonts.ready;
  });
  await expect(page.getByRole("button", { name: "Jugar la aventura" })).toBeInViewport({ ratio: .99 });
  const layout = await page.locator(".entry-shell").evaluate(shell => ({
    overflow: shell.scrollWidth - shell.clientWidth,
    clearance: shell.querySelector("#vault-title")!.getBoundingClientRect().top -
      shell.querySelector(".vault-cover-art")!.getBoundingClientRect().bottom
  }));
  expect(layout.overflow).toBe(0);
  expect(layout.clearance).toBeGreaterThan(0);
});

async function register(page: Page, credentials: ReturnType<typeof account>) {
  await page.getByRole("button", { name: "New account", exact: true }).click();
  await page.getByLabel("Register email").fill(credentials.email);
  await page.getByLabel("Register display name").fill("Vault Keeper");
  const password = page.getByLabel("Register password");
  await password.fill(credentials.password);
  await expect(password).toHaveAccessibleDescription("Use at least 8 characters.");
  await page.getByRole("button", { name: "Register", exact: true }).click();
}

async function login(page: Page, credentials: ReturnType<typeof account>) {
  await page.getByLabel("Login email").fill(credentials.email);
  await page.getByLabel("Login password").fill(credentials.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

function watchWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && !["GET", "OPTIONS", "HEAD"].includes(request.method())) writes.push(path);
  });
  return writes;
}

async function playerInvite(host: Page, campaign: { url: string }) {
  const response = await host.request.post(campaign.url + "/invites", {
    headers: { "idempotency-key": randomUUID() }, data: { role: "player" }
  });
  await expect(response).toBeOK();
  return await response.json() as { token: string; invite: { updatedAt: string } };
}

test("a copied link and a typed code preview one game, preserve the account choice and send only the selected credentials", async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  const host = await browser.newPage();
  const game = "The Salt Door " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(host, game, "dnd-5e-srd");
  const credentials = account();
  const returning = await browser.newPage();
  const restricted = await browser.newPage();
  try {
    const first = await playerInvite(host, campaign);
    const noForeignSecret = watchForSentText(page, "oti_wrong_table");
    const noExtraData = watchForSentText(page, "private-fragment");
    const previews: string[] = [];
    page.on("request", request => {
      if (request.method() === "GET" && request.url().includes("/invites/preview?")) previews.push(new URL(request.url()).search);
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    const entry = page.url();
    await expect(page.getByRole("button", { name: "Login", exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Join a game" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Accept Invite" })).toBeFocused();
    const input = page.getByRole("textbox", { name: "Invite link or code" });
    await input.fill("https://other.example/join?invite=oti_wrong_table");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("button", { name: "Accept Invite" })).toBeDisabled();
    await input.fill(entry + "join?invite=" + first.token + "#private-fragment");
    await expect(input).toHaveValue(first.token);
    const preview = page.getByRole("region", { name: "Invitation details" });
    await expect(preview).toContainText(game);
    await expect(preview).toContainText("Invited as Player");
    await expect(page.getByLabel("Join password")).toHaveCount(0);
    await page.getByRole("button", { name: "Existing account" }).click();
    await page.getByLabel("Join email").fill(credentials.email);
    const password = page.getByLabel("Join password");
    await password.fill("must not carry over");
    await expect(password).toHaveAccessibleDescription("Use your current password for this server.");
    await page.getByRole("button", { name: "New account" }).click();
    await expect(preview).toContainText(game);
    await expect(input).toHaveValue(first.token);
    await expect(page.getByLabel("Join email")).toHaveValue(credentials.email);
    await expect(password).toHaveValue("");
    await expect(password).toHaveAttribute("autocomplete", "new-password");
    await page.getByLabel("Display name").fill("Guest");
    await password.fill(credentials.password);
    await expect(password).toHaveAccessibleDescription("Choose at least 8 characters. Accepting creates your account.");
    expect(await page.locator(".auth-shell").evaluate(shell => shell.scrollWidth <= shell.clientWidth)).toBe(true);
    expect(previews).toEqual(["?token=" + first.token]);
    expect(page.url()).toBe(entry);
    expect(await page.evaluate(token => [localStorage, sessionStorage].some(store => JSON.stringify(store).includes(token)), first.token)).toBe(false);
    await capture(page, info, "new-player");
    const request = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/invites/accept"));
    await page.getByRole("button", { name: "Accept Invite" }).click();
    expect((await request).postDataJSON()).toMatchObject({ token: first.token, accountMode: "new", expectedUpdatedAt: first.invite.updatedAt });
    await expectCurrentCampaign(page, game);
    expect(noForeignSecret).toEqual([]);
    expect(noExtraData).toEqual([]);

    const next = await playerInvite(host, campaign);
    await returning.goto(entry);
    await returning.getByRole("button", { name: "Join a game" }).click();
    await returning.getByRole("textbox", { name: "Invite link or code" }).fill(next.token);
    await expect(returning.getByRole("region", { name: "Invitation details" })).toContainText(game);
    await returning.getByRole("button", { name: "Existing account" }).click();
    await expect(returning.getByLabel("Display name")).toHaveCount(0);
    await returning.getByLabel("Join email").fill(credentials.email);
    await returning.getByLabel("Join password").fill(credentials.password);
    const existing = returning.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/invites/accept"));
    await returning.getByRole("button", { name: "Accept Invite" }).click();
    const payload = (await existing).postDataJSON();
    expect(payload).toMatchObject({ token: next.token, accountMode: "existing", expectedUpdatedAt: next.invite.updatedAt });
    expect(payload).not.toHaveProperty("displayName");
    await expectCurrentCampaign(returning, game);

    // Invitation membership grants a player seat, not the GM's setup access.
    const writes = watchWrites(restricted);
    await restricted.goto(entry);
    await restricted.getByRole("button", { name: "Start a campaign" }).click();
    await login(restricted, credentials);
    await expectCurrentCampaign(restricted, game);
    await expect(restricted.locator(".toast-stack")).toContainText("This account cannot start a campaign here.");
    await expect(restricted.getByLabel("Starting adventure")).toHaveCount(0);
    expect(writes.filter(path => path.includes("/campaigns") || path.includes("/invites"))).toEqual([]);
  } finally {
    await restricted.close();
    await returning.close();
    await campaign.remove();
    await host.close();
  }
});

test("a signed-in player can dismiss a link, use its code from Account and accept a direct link", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const host = await browser.newPage();
  const homeName = "Home " + randomUUID().slice(0, 8);
  const awayName = "Away " + randomUUID().slice(0, 8);
  const home = await temporaryCampaign(host, homeName, "dnd-5e-srd");
  const away = await temporaryCampaign(host, awayName, "dnd-5e-srd");
  const credentials = account();
  const sessionId = async () => {
    const response = await page.request.get(tableApi + "/auth/session");
    await expect(response).toBeOK();
    const { session } = await response.json();
    expect(session.id).toBeTruthy();
    return session.id as string;
  };
  const preview = page.getByRole("region", { name: "Invitation details" });
  const accept = async (mode: "New account" | "Existing account", submit = "Accept Invite") => {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.getByLabel("Join email").fill(credentials.email);
    await page.getByLabel("Join password").fill(credentials.password);
    await page.getByRole("button", { name: submit, exact: true }).click();
  };
  try {
    const first = await playerInvite(host, home);
    await page.goto("/join?invite=" + first.token);
    await expect(preview).toContainText(homeName);
    await accept("New account");
    await expectCurrentCampaign(page, homeName);
    const originalSession = await sessionId();

    const next = await playerInvite(host, away);
    const writes = watchWrites(page);
    await page.goto("/join?invite=" + next.token);
    await expect(preview).toContainText(awayName);
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Return to my table" }).click();
    await expectCurrentCampaign(page, homeName);
    expect(page.url()).not.toContain("invite=");
    expect(await sessionId()).toBe(originalSession);
    expect(writes.filter(path => path.includes("/auth/") || path.includes("/invites/"))).toEqual([]);

    await page.getByRole("group", { name: "Workspace mode" }).getByRole("button", { name: "Account" }).click();
    const panel = page.getByRole("region", { name: "Manage workspace panel" });
    await expect(panel).toBeVisible();
    const sections = panel.getByRole("navigation", { name: "Manage sections" });
    await expect(sections.getByRole("button", { name: /^People\b/ })).toHaveCount(0);
    await panel.locator("summary").filter({ hasText: "Join a game" }).click();
    const input = panel.getByRole("textbox", { name: "Invite link or code" });
    await expect(input).toHaveValue("");
    await input.fill(next.token);
    await expect(preview).toContainText(awayName);
    await panel.getByRole("button", { name: "Use " + credentials.email, exact: true }).click();
    await expect(panel.getByLabel("Join password")).toHaveCount(0);
    const request = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/invites/accept"));
    await panel.getByRole("button", { name: "Join", exact: true }).click();
    const payload = (await request).postDataJSON();
    expect(payload).toEqual({
      token: next.token, expectedUpdatedAt: next.invite.updatedAt, expectedUserId: await page.evaluate(() => localStorage.getItem("otte:userId"))
    });
    await expectCurrentCampaign(page, awayName);

    const back = await playerInvite(host, home);
    await page.goto("/join?invite=" + back.token);
    await expect(preview).toContainText(homeName);
    await expect(page.getByRole("button", { name: "Return to my table" })).toBeVisible();
    await accept("Existing account");
    await expectCurrentCampaign(page, homeName);
    expect(writes.filter(path => path.endsWith("/invites/accept"))).toHaveLength(2);
  } finally {
    await away.remove();
    await home.remove();
    await host.close();
  }
});

// WebKit's installed worker can bypass page.route. Block it only for tests
// that supply their own sign-in, recovery or invitation responses.
const routedTest = test.extend({ serviceWorkers: "block" });

routedTest.describe("SSO invitations", () => {
  routedTest("a passwordless player keeps the invite through SSO and a changed session cannot accept it for someone else", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const host = await browser.newPage();
    const name = "Moon Door " + randomUUID().slice(0, 8);
    const game = await temporaryCampaign(host, name, "dnd-5e-srd");
    try {
      const invite = await playerInvite(host, game);
      const writes = watchWrites(page);
      await page.route("**/api/v1/auth/oidc/config", route => route.fulfill({ json: { enabled: true } }));
      let start: URL | undefined;
      let referer: string | undefined;
      const signIn = async (seat: "player" | "gm") => {
        const response = await page.request.post(tableApi + "/auth/login", { data: { email: seat + "@example.test" } });
        await expect(response).toBeOK();
        return (await response.json()).user.id as string;
      };
      const signOut = async (tab: Page) => {
        await tab.bringToFront();
        await tab.getByRole("group", { name: "Workspace mode" }).getByRole("button", { name: "Account" }).click();
        await tab.getByRole("button", { name: "Logout", exact: true }).click();
        await expect(tab.getByLabel("Login email")).toBeVisible();
      };
      // Stand in only for the provider redirect. Both tabs share a real cookie,
      // and the table must verify it before displaying a choice or accepting.
      await page.context().route("**/api/v1/auth/oidc/start?*", async route => {
        start = new URL(route.request().url());
        referer = route.request().headers().referer;
        const id = await signIn("player");
        const location = start.searchParams.get("returnTo") + "#ssoToken=otte-cookie-session&ssoUserId=" + id;
        // WebKit does not support a synthetic 302 in route.fulfill.
        await route.fulfill({ contentType: "text/html", body: `<!doctype html><meta http-equiv="refresh" content="0;url=${location}">` });
      });
      await page.goto("/join?invite=" + invite.token);
      const preview = page.getByRole("region", { name: "Invitation details" });
      const submit = page.getByRole("button", { name: "Accept Invite" });
      const current = page.getByRole("button", { name: "Use player@example.test", exact: true });
      await expect(preview).toContainText(name);
      const link = page.getByRole("link", { name: "Sign in with SSO in a new tab" });
      const tab = page.context().waitForEvent("page");
      await link.click();
      const callback = await tab;
      await expect(callback.getByLabel("Current campaign", { exact: true })).toBeVisible({ timeout: 20_000 });
      await page.bringToFront();
      expect(start?.searchParams.get("returnTo")).toBe(new URL("/", page.url()).href);
      expect(start?.href).not.toContain(invite.token);
      expect(referer).toBeFalsy();
      await expect(preview).toContainText(name);
      await expect(current).toHaveAttribute("aria-pressed", "false");
      await expect(submit).toBeDisabled();
      expect(writes.filter(path => path.endsWith("/invites/accept"))).toEqual([]);
      await current.click();
      await expect(page.getByLabel("Join password")).toHaveCount(0);
      await expect(submit).toBeEnabled();
      const playerId = await page.evaluate(() => localStorage.getItem("otte:userId"));
      expect(playerId).toBeTruthy();
      // Logging out leaves the user ID hint in place. Remove the stale choice
      // without requiring focus to return to the invitation.
      await signOut(callback);
      await expect(current).toHaveCount(0);
      await expect(submit).toBeDisabled();
      await callback.close();

      // Log out in the original tab too. It no longer trusts stored session
      // hints, so a later 401 must recheck the cookie directly.
      await signIn("player");
      await page.goto("/#ssoToken=otte-cookie-session");
      await signOut(page);
      await page.getByRole("button", { name: "Join a game" }).click();
      await page.getByRole("textbox", { name: "Invite link or code" }).fill(invite.token);
      await expect(link).toBeVisible();
      // Native "open link in new tab" bypasses React's click handler.
      const nextTab = await page.context().newPage();
      await nextTab.goto(await link.evaluate(anchor => (anchor as HTMLAnchorElement).href));
      await expect(nextTab.getByLabel("Current campaign", { exact: true })).toBeVisible({ timeout: 20_000 });
      await nextTab.close();
      await page.bringToFront();
      await expect(current).toHaveAttribute("aria-pressed", "false");
      await current.click();
      await expect(submit).toBeEnabled();
      // Replace only the cookie, leaving this page and the visible choice intact.
      await signIn("gm");
      const rejected = page.waitForResponse(response => response.url().endsWith("/invites/accept"));
      await submit.click();
      expect((await rejected).status()).toBe(401);
      await expect(page.getByRole("status").filter({ hasText: "Your session changed" })).toBeVisible();
      await expect(current).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Use gm@example.test", exact: true })).toHaveAttribute("aria-pressed", "false");
      await expect(submit).toBeDisabled();
      await signIn("player");
      await page.goto("/join?invite=" + invite.token);
      await expect(preview).toContainText(name);
      await current.click();
      const accepted = page.waitForResponse(response => response.url().endsWith("/invites/accept"));
      await submit.click();
      const response = await accepted;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toEqual({
        token: invite.token, expectedUpdatedAt: invite.invite.updatedAt, expectedUserId: playerId
      });
      await expectCurrentCampaign(page, name);
      expect(page.url()).not.toContain("invite=");
    } finally {
      await game.remove();
      await host.close();
    }
  });
});

routedTest("leaving a host sign-in clears the pending attempt and a late challenge cannot leak into joining", async ({ page }) => {
  let count = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/auth/login", async route => {
    count++;
    await pending;
    await route.fulfill({ status: 401, json: { mfaRequired: true, message: "Delayed host MFA challenge" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a campaign" }).click();
  await page.getByLabel("Login email").fill("host@example.test");
  await page.getByLabel("Login password").fill("host password");
  const login = page.getByRole("button", { name: "Login", exact: true });
  await login.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect.poll(() => count).toBe(1);
  await expect(login).toBeDisabled();
  await page.getByRole("button", { name: "Cancel setup" }).click();
  await expect(page.getByLabel("Login password")).toHaveValue("");
  await page.getByRole("button", { name: "Join a game" }).click();
  const response = page.waitForResponse("**/api/v1/auth/login");
  release();
  await (await response).finished();
  await expect(page.getByRole("heading", { name: "Accept Invite" })).toBeVisible();
  await expect(page.getByText("Delayed host MFA challenge")).toHaveCount(0);
  expect(count).toBe(1);
});

routedTest("changing the host account clears its recovery code before another login", async ({ page }) => {
  const logins: { email: string; recoveryCode?: string }[] = [];
  await page.route("**/api/v1/auth/login", async route => {
    logins.push(route.request().postDataJSON());
    await route.fulfill({ status: 401, json: { mfaRequired: true, message: "MFA required" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a campaign" }).click();
  await login(page, account());
  const mfa = page.getByLabel("Login MFA code or recovery code");
  await mfa.fill("my-recovery-code");
  const next = account();
  await login(page, next);
  await expect.poll(() => logins.length).toBe(2);
  expect(logins[1]?.email).toBe(next.email);
  expect(logins[1]).not.toHaveProperty("recoveryCode");
  await expect(mfa).toHaveValue("");
});

routedTest("canceling account recovery drops late reset credentials, reset messages and SSO errors", async ({ page }) => {
  const writes = watchWrites(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const oidc = "**/api/v1/auth/oidc/start";
  const request = "**/api/v1/auth/password-reset/request";
  const confirm = "**/api/v1/auth/password-reset/confirm";
  await page.route("**/api/v1/auth/oidc/config", route => route.fulfill({ json: { enabled: true } }));
  for (const endpoint of [oidc, request, confirm]) {
    await page.route(endpoint, async route => {
      await pending;
      if (endpoint === confirm) await route.fulfill({ json: { token: "stale-reset", user: { id: "stale-reset" } } });
      else await route.fulfill({ status: 403, json: { message: "Stale account response" } });
    });
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Start a campaign" }).click();
  const sso = page.waitForRequest(oidc);
  await page.getByRole("button", { name: "SSO" }).click();
  await sso;
  const forgot = page.getByRole("button", { name: "Forgot password?" });
  const back = page.getByRole("button", { name: "Back to sign in" });
  await forgot.click();
  await page.getByLabel("Reset email").fill("player@example.test");
  const sent = page.waitForRequest(request);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await sent;
  await back.click();
  await forgot.click();
  await page.getByLabel("Reset token").fill("opr_example");
  await page.getByLabel("New password", { exact: true }).fill("new password");
  await page.getByLabel("Confirm password").fill("new password");
  const submitted = page.waitForRequest(confirm);
  const submit = page.getByRole("button", { name: "Reset", exact: true });
  await submit.click();
  await submitted;
  await expect(submit).toBeDisabled();
  await back.click();
  const responses = [oidc, request, confirm].map(endpoint => page.waitForResponse(endpoint).then(response => response.finished()));
  release();
  await Promise.all(responses);
  await expect(page.getByRole("heading", { name: "Start a campaign" })).toBeVisible();
  await expect(page.getByText("Stale account response")).toHaveCount(0);
  await forgot.click();
  await expect(page.getByRole("status")).toHaveText("Ready");
  for (const label of ["Reset token", "New password", "Confirm password"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveValue("");
  }
  expect(writes).not.toContain("/api/v1/auth/session/upgrade-cookie");
});

routedTest("invite credentials wait for a pending preview, including after a network error", async ({ page }) => {
  const writes = watchWrites(page);
  let attempts = 0;
  await page.route("**/api/v1/invites/preview?*", async route => {
    if (++attempts === 1) return route.fulfill({ status: 503, json: { message: "Temporarily unavailable" } });
    await route.fulfill({ json: {
      invite: { role: "player", status: "pending" }, campaign: { name: "Ambergate" }, expectedUpdatedAt: "2026-01-01T00:00:00.000Z"
    } });
  });
  await page.goto("/join?invite=oti_preview");
  await page.getByRole("button", { name: "Existing account" }).click();
  await page.getByLabel("Join email").fill("player@example.test");
  await page.getByLabel("Join password").fill("submitted password");
  const join = page.getByRole("button", { name: "Accept Invite" });
  await expect(page.getByRole("alert")).toContainText("Could not load the invitation");
  await expect(join).toBeDisabled();
  await page.getByRole("button", { name: "Retry preview" }).click();
  await expect(page.getByRole("region", { name: "Invitation details" })).toContainText("Ambergate");
  await expect(join).toBeEnabled();
  expect(writes).not.toContain("/api/v1/invites/accept");
  expect(attempts).toBe(2);
});

routedTest("MFA belongs to the returning account and an expired preview prevents credential submission", async ({ page }) => {
  const attempts: { accountMode: string; mfaCode?: string }[] = [];
  await page.route("**/api/v1/invites/preview?*", async route => {
    const expired = route.request().url().endsWith("oti_expired");
    await route.fulfill({ json: {
      invite: { role: "observer", status: expired ? "expired" : "pending" },
      campaign: { name: "Still Waters" },
      expectedUpdatedAt: "2026-01-01T00:00:00.000Z"
    } });
  });
  await page.route("**/api/v1/invites/accept", async route => {
    attempts.push(route.request().postDataJSON());
    await route.fulfill({ status: 401, json: { mfaRequired: true, message: "MFA code required" } });
  });
  await page.goto("/join?invite=oti_fresh");
  const preview = page.getByRole("region", { name: "Invitation details" });
  await expect(preview).toContainText("Invited as Observer");
  await page.getByRole("button", { name: "Existing account" }).click();
  await page.getByLabel("Join email").fill("player@example.test");
  await page.getByLabel("Join password").fill("submitted password");
  const submit = page.getByRole("button", { name: "Accept Invite" });
  await submit.click();
  const mfa = page.getByLabel("Invite MFA code or recovery code");
  await expect(mfa).toBeVisible();
  await expect(submit).toBeDisabled();
  await mfa.fill("123456");
  await submit.click();
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[1]).toMatchObject({ accountMode: "existing", mfaCode: "123456" });
  await page.getByRole("button", { name: "New account" }).click();
  await expect(mfa).toHaveCount(0);
  await expect(page.getByLabel("Join password")).toHaveValue("");
  await expect(preview).toContainText("Still Waters");
  await page.getByRole("button", { name: "Use sign in instead" }).click();
  await page.getByRole("button", { name: "Join a game" }).click();
  const code = page.getByRole("textbox", { name: "Invite link or code" });
  await expect(code).toHaveValue("oti_fresh");
  await code.fill("oti_expired");
  await expect(preview).toContainText("Invitation expired.");
  await page.getByLabel("Join password").fill("replacement password");
  await expect(submit).toBeDisabled();
  expect(attempts).toHaveLength(2);
});

routedTest("an invite-only server keeps joining available without offering public registration or hosting", async ({ page }) => {
  await page.route("**/api/v1/auth/bootstrap", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), publicRegistration: false } });
  });
  await page.addInitScript(() => localStorage.setItem("otte.locale", "es"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Crear una campaña" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cuenta nueva" })).toHaveCount(0);
  await page.getByRole("button", { name: "Unirse a una partida" }).click();
  await expect(page.getByRole("textbox", { name: "Enlace o código de invitación" })).toBeVisible();
  await page.getByRole("button", { name: "Cuenta nueva" }).click();
  await expect(page.getByText(/Usa al menos 8 caracteres/)).toBeVisible();
  await page.getByRole("button", { name: "Cuenta existente" }).click();
  await expect(page.getByText("Usa tu contraseña actual de este servidor.")).toBeVisible();
});

async function playVault(page: Page, ending: "sealed" | "recovered") {
  await page.getByRole("button", { name: "Play the adventure" }).click();
  const guide = page.getByRole("region", { name: "Ember key adventure" });
  const live = guide.locator('[aria-live="polite"][aria-atomic="true"]');
  const nativeRandom = await page.evaluateHandle(() => Math.random);
  // Fix only the local roll, restoring randomness before authentication.
  async function roll(hero: RegExp, hit: boolean) {
    try {
      await page.evaluate(success => { Math.random = () => success ? 0.99 : 0; }, hit);
      await guide.getByRole("button", { name: hero }).click();
    } finally {
      await page.evaluate(original => { Math.random = original; }, nativeRandom);
    }
  }
  const recover = ending === "recovered";
  await roll(/Mira · Pick/, recover);
  if (!recover) await expect(live).toContainText("The lock gives with a clang. One more miss seals the vault.");
  await expect(guide.getByRole("button", { name: "Move Mira" })).toBeInViewport({ ratio: .98 });
  await guide.getByRole("button", { name: "Move Mira" }).click();
  await roll(/Valen · Distract/, recover);
  if (recover) {
    await guide.getByRole("button", { name: "Move Valen" }).click();
    await roll(/Mira · Disarm/, false);
    await expect(live).toContainText("Mira rolled 4 · Miss");
    // Check immediately. Waiting for a stale 23 to fade would hide this regression.
    expect(await page.locator(".dice-cast-label strong").filter({ hasText: "23" }).count()).toBe(0);
    await expect(live).toContainText("Misses 1/2");
    await expect(live).toContainText("Ember key recovered");
    await expect(live).toContainText("The ward cracks with a bang.");
    await expect(live).not.toContainText("One more miss");
  } else {
    await expect(live).toContainText("Misses 2/2");
    await expect(live).toContainText("The vault sealed");
  }
  await nativeRandom.dispose();
  for (const name of ["See rolls", "Play again", "Run this with friends"]) {
    await expect(guide.getByRole("button", { name })).toBeInViewport({ ratio: .98 });
  }
  expect(await guide.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  return guide;
}

test("another tab signing in during solo play cannot silently replace the chosen Ember Vault setup", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const guide = await playVault(page, "sealed");
  const other = await page.context().newPage();
  const credentials = account();
  await other.goto("/");
  await register(other, credentials);
  await expect.poll(() => other.evaluate(() => localStorage.getItem("otte:sessionTransport"))).toBe("cookie");
  await other.close();
  const writes = watchWrites(page);
  await guide.getByRole("button", { name: "Run this with friends" }).click();
  const bootstrap = page.waitForResponse(response => response.url().includes("/auth/bootstrap"));
  await guide.getByRole("button", { name: "Continue to setup" }).click();
  await bootstrap;
  await expect(page.getByRole("heading", { name: "Run The Ember Vault with friends" })).toBeVisible();
  await login(page, credentials);
  await expect(page.locator(".campaign-setup-steps").getByLabel("Starting adventure")).toHaveValue("ember-vault", { timeout: 20_000 });
  expect(writes.filter(path => path.includes("/campaigns") || path.includes("/invites"))).toEqual([]);
});

test("recovering the key with a final miss leads to a fresh private draft only after the host signs up", async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 568 });
  const writes = watchWrites(page);
  await page.goto("/");
  const guide = await playVault(page, "recovered");
  await capture(page, info, "vault-recovered");
  const host = guide.getByRole("button", { name: "Run this with friends" });
  for (const viewport of [{ width: 1366, height: 810 }, { width: 844, height: 390 }, { width: 568, height: 320 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    await expect(host).toBeInViewport({ ratio: .98 });
    expect(await guide.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await host.click();
  await expect(guide).toContainText("Your solo run stays local and ends when you continue.");
  await guide.getByRole("button", { name: "Keep playing" }).click();
  await host.click();
  await guide.getByRole("button", { name: "Continue to setup" }).click();
  await expect(page.getByRole("heading", { name: "Run The Ember Vault with friends" })).toBeVisible();
  await expect(page.getByText("Your group starts fresh. Solo rolls and changes stay local.")).toBeVisible();
  expect(writes).toEqual([]);
  await register(page, account());
  const setup = page.locator(".campaign-setup-steps");
  await expect(setup.getByLabel("Starting adventure")).toHaveValue("ember-vault", { timeout: 20_000 });
  await expect(setup.getByLabel("Campaign name", { exact: true })).toHaveValue("The Ember Vault");
  await expect(setup.getByLabel("Campaign visibility")).toHaveValue("private");
  await capture(page, info, "vault-host-setup");
  await setup.getByRole("button", { name: "Next: Scene & map" }).click();
  await setup.getByRole("button", { name: "Next: Invitation" }).click();
  await expect(setup.getByRole("checkbox", { name: "Create starter invite" })).not.toBeChecked();
  await setup.getByRole("button", { name: "Next: Review" }).click();
  await expect(setup.getByLabel("Campaign setup impact")).toContainText("No starter invite");
  expect(writes.filter(path => !path.startsWith("/api/v1/auth/"))).toEqual([]);
  expect(writes.filter(path => path.endsWith("/auth/register"))).toHaveLength(1);
});

test("a sealed vault can start a fresh group game without silently overwriting a previous setup", async ({ page }, info) => {
  test.setTimeout(90_000);
  const credentials = account();
  const writes = watchWrites(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start a campaign" })).toBeVisible();
  await capture(page, info, "entry-choices");
  await page.getByRole("button", { name: "Start a campaign" }).click();
  await capture(page, info, "host-sign-in");
  await page.getByRole("button", { name: "Cancel setup" }).click();
  await expect(page.getByRole("button", { name: "Join a game" })).toBeVisible();
  await page.getByRole("button", { name: "Start a campaign" }).click();
  expect(writes).toEqual([]);
  await register(page, credentials);
  const setup = page.locator(".campaign-setup-steps");
  await expect(setup.getByLabel("Starting adventure")).toHaveValue("blank", { timeout: 20_000 });
  await setup.getByLabel("Campaign name", { exact: true }).fill("The Glass Library");
  await setup.getByRole("button", { name: "3. Invitation" }).click();
  await setup.getByRole("checkbox", { name: "Create starter invite" }).check();
  await setup.getByLabel("Setup invite email").fill("private@example.test");
  const saved = () => page.evaluate(() => Object.values(localStorage).find(value => value.includes("The Glass Library")));
  await expect.poll(saved).toContain("private@example.test");
  const original = await saved();
  await page.locator(".manage-category-button", { hasText: "Account" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();

  await page.setViewportSize({ width: 568, height: 320 });
  const guide = await playVault(page, "sealed");
  await capture(page, info, "vault-sealed");
  await guide.getByRole("button", { name: "Run this with friends" }).click();
  await expect(guide.getByRole("button", { name: "Continue to setup" })).toBeInViewport({ ratio: .98 });
  await capture(page, info, "vault-handoff");
  await guide.getByRole("button", { name: "Continue to setup" }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await login(page, credentials);
  await expect(page.getByText("You have a saved setup draft.")).toBeVisible({ timeout: 20_000 });
  expect(await saved()).toBe(original);
  await expect(page.getByRole("button", { name: "Keep saved setup" })).toBeVisible();
  await expect(setup).toHaveCount(0);
  await page.getByRole("button", { name: "Discard draft and start The Ember Vault" }).click();
  await expect(setup.getByLabel("Starting adventure")).toHaveValue("ember-vault");
  await expect(setup.getByLabel("Campaign visibility")).toHaveValue("private");
  await setup.getByRole("button", { name: "3. Invitation" }).click();
  await expect(setup.getByRole("checkbox", { name: "Create starter invite" })).not.toBeChecked();
  expect(await saved()).toBeUndefined();
  expect(writes.filter(path => path.includes("/campaigns") || path.includes("/invites"))).toEqual([]);
});

test("map focus gives a solo player a visible way back to the same choice", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Play the adventure" }).click();
  const guide = page.getByRole("region", { name: "Ember key adventure" });
  const exit = page.getByRole("button", { name: "Exit map focus mode" });
  await expect(guide).toBeVisible({ timeout: 15_000 });
  await guide.getByRole("button", { name: /^Valen ·/ }).click();
  const move = guide.getByRole("button", { name: "Move Valen" });
  await expect(move).toBeVisible();
  for (const [width, height] of [[390, 844], [820, 1180], [1280, 720]] as const) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press("f");
    await expect(guide).toBeHidden();
    await expect(exit).toBeFocused();
    await expect(exit).toBeInViewport({ ratio: 1 });
    await exit.click();
    await expect(guide).toBeFocused();
    await expect(move).toBeVisible();
  }
});
