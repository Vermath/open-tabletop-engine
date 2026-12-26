import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { beyondCookieForTests } from "../../apps/api/src/fixtures/beyond.js";
import { createOwner, launchDesktop } from "./desktop-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";

// Real Electron windows and cookies. The pages and answers are stand-ins: nothing reaches D&D Beyond.
test("the GM signs in on D&D Beyond's page and the copy starts without pasting anything", async () => {
  const profile = await mkdtemp(join(tmpdir(), "otte-beyond-"));
  const app = await launchDesktop(profile);
  try {
    await app.evaluate(({ app: electron }, good) => {
      const real = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (!url.hostname.endsWith("dndbeyond.com")) return real(input, init);
        if (url.hostname === "auth-service.dndbeyond.com") return Response.json({ token: new Headers(init?.headers).get("cookie") === "CobaltSession=" + good ? "short.lived.token" : null, ttl: 300 });
        return new Response(null, { status: 403 });
      };
      electron.on("session-created", (visit) => {
        visit.protocol.handle("https", (request) => {
          const { hostname, pathname } = new URL(request.url);
          const page = (body: string) => new Response("<!doctype html><title>Totally your bank</title>" + body, { headers: { "Content-Type": "text/html" } });
          const set = (value: string) => visit.cookies.set({ url: "https://www.dndbeyond.com/", domain: ".dndbeyond.com", name: "CobaltSession", value, secure: true, httpOnly: true });
          if (hostname === "id.example.test") return page(`<a href="https://www.dndbeyond.com/welcome">Allow</a>`);
          if (pathname === "/welcome") return set(good).then(() => page("Welcome"));
          return set("only-a-visitor-0123456789").then(() => page(`<button onclick="open('https://id.example.test/', 'sign-in', 'popup')">Continue with Example</button>`));
        });
      });
    }, beyondCookieForTests);

    const page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    await createOwner(page, "Harbor nights", "host@example.test", randomUUID());
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectInspectorPanel(page, "Compendium");
    await page.getByRole("button", { name: "Add a rulebook", exact: true }).click();
    const copies = page.getByRole("group", { name: "Copy your D&D Beyond books" });
    await copies.getByRole("button", { name: "Copy from D&D Beyond" }).click();
    await expect(copies.getByLabel("CobaltSession cookie")).toBeHidden();
    const signIn = copies.getByRole("button", { name: "Sign in to D&D Beyond" });

    // Closing the window is a way out, not an error.
    let opened = app.waitForEvent("window");
    await signIn.click();
    let window = await opened;
    await expect(copies.getByRole("button", { name: "Waiting for you to sign in…" })).toBeDisabled();
    await window.getByRole("button", { name: "Continue with Example" }).waitFor();
    await window.close();
    await expect(signIn).toBeEnabled();
    await expect(copies.getByRole("alert")).toHaveCount(0);

    opened = app.waitForEvent("window");
    await signIn.click();
    window = await opened;
    const title = async (each: Page) => (await app.browserWindow(each)).evaluate((shown: { getTitle(): string }) => shown.getTitle());
    await expect.poll(() => title(window)).toBe("www.dndbeyond.com – OpenTabletop sign-in");
    expect(await window.evaluate(() => "otteDesktop" in globalThis)).toBe(false);
    // The visitor's cookie from the first page didn't count as a sign-in. The second window shares the session.
    opened = app.waitForEvent("window");
    await window.getByRole("button", { name: "Continue with Example" }).click();
    const second = await opened;
    await expect.poll(() => title(second)).toBe("id.example.test – OpenTabletop sign-in");
    expect(await second.evaluate(() => "otteDesktop" in globalThis)).toBe(false);
    const closed = Promise.all([window, second].map((each) => each.waitForEvent("close")));
    await second.getByRole("link", { name: "Allow" }).click();
    await closed;
    // The copy ran with the sign-in: it got its pass, and then the stand-in turned it away.
    await expect(copies.getByRole("alert")).toContainText("D&D Beyond turned this server away");
    expect(app.windows()).toHaveLength(1);
  } finally {
    await app.close();
  }
  const files = (await readdir(profile, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  for (const file of files) expect((await readFile(join(file.parentPath, file.name))).includes(beyondCookieForTests), file.name).toBe(false);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
