import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expectCurrentCampaign, prepareTableSeat, tableApi, tableSeat, temporaryCampaign } from "./table-seats.js";

interface BrowserTool {
  name: string;
  naturalLanguageProperties: { annotations: { effectHint: string } };
  execute(args: object): Promise<{ structuredContent?: { data?: { body: string; userId: string } }; isError: boolean }>;
}
type AgentWindow = Window & { tools: Map<string, BrowserTool> };

async function installToolManager(page: Page) {
  await page.addInitScript(() => {
    const tools = new Map<string, BrowserTool>();
    Object.defineProperty(window, "tools", { value: tools });
    Object.defineProperty(window, "toolManager", { value: {
      async registerTool(tool: BrowserTool, options: { signal: AbortSignal }) {
        if (tools.has(tool.name)) throw new Error("duplicate registration");
        tools.set(tool.name, tool);
        options.signal.addEventListener("abort", () => tools.delete(tool.name));
      },
    } });
  });
}

test("account owner connects a client, delegates a browser action and revokes both", async ({ page, baseURL }) => {
  await installToolManager(page);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Account\b/ }).click();
  const panel = manage.locator(".mcp-panel");
  await panel.locator("summary").click();
  await expect(panel).toContainText("choose OAuth");
  await expect(panel.getByRole("button", { name: "Copy server URL" })).toBeVisible();
  await expect(panel.getByLabel("Server URL")).toHaveValue(baseURL + "/api/v1/mcp");
  await expect(panel.getByLabel("Agent name")).toBeHidden();
  await panel.getByRole("button", { name: "Use a bearer token instead" }).click();
  await panel.getByLabel("Agent name").fill("Session helper");
  await panel.getByRole("button", { name: "Create token" }).click();
  const secret = panel.getByLabel("Bearer token for Session helper");
  await expect(secret).toBeVisible();
  const token = await secret.inputValue();
  const list = () => page.request.post(tableApi + "/mcp", {
    headers: { authorization: "Bearer " + token }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect((await list()).status()).toBe(200);
  expect(await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage]).includes(secret), token)).toBe(false);
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(secret).toHaveCount(0);
  await panel.getByRole("button", { name: "Turn on WebMCP" }).click();
  await expect(panel).toContainText("tools available in this tab");
  expect(await page.evaluate(() => (window as unknown as AgentWindow).tools.has("otte_admin_users"))).toBe(false);
  const message = await page.evaluate(async () => {
    const tool = (window as unknown as AgentWindow).tools.get("otte_post_chat_message")!;
    if (tool.naturalLanguageProperties.annotations.effectHint !== "consequential") throw new Error("Missing write warning");
    return tool.execute({ idempotencyKey: crypto.randomUUID(), body: { body: "A message from the table assistant" } });
  });
  expect(message).toMatchObject({ isError: false, structuredContent: { data: { userId: "usr_demo_gm", body: "A message from the table assistant" } } });
  await panel.getByRole("button", { name: "Turn off WebMCP" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as AgentWindow).tools.size)).toBe(0);
  await panel.getByLabel("Include workspace and server administration in this tab").check();
  await panel.getByRole("button", { name: "Turn on WebMCP" }).click();
  await expect(panel).toContainText("WebMCP on with server administration");
  await expect.poll(() => page.evaluate(() => (window as unknown as AgentWindow).tools.has("otte_admin_users"))).toBe(true);
  await page.getByRole("button", { name: "Disconnect WebMCP with server administration" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as AgentWindow).tools.size)).toBe(0);
  await panel.getByRole("button", { name: "Revoke Session helper" }).click();
  await expect(panel).toContainText("Session helper disconnected.");
  expect((await list()).status()).toBe(401);
});

test("WebMCP updates a live player's tools when the GM changes their role", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const name = "Agent permissions " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const player = await browser.newPage({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const headers = () => ({ "idempotency-key": randomUUID() });
  const changeRole = async (role: "player" | "observer") => {
    const members = await page.request.get(campaign.url + "/members");
    await expect(members).toBeOK();
    const row = (await members.json()).find((seat: { userId: string }) => seat.userId === "usr_demo_player");
    await expect(await page.request.patch(campaign.url + "/members/" + row.id, {
      headers: headers(), data: { role, expectedUpdatedAt: row.updatedAt },
    })).toBeOK();
  };
  const available = () => player.evaluate(() => {
    const tools = (window as unknown as AgentWindow).tools;
    return { read: tools.has("otte_read_chat"), write: tools.has("otte_post_chat_message") };
  });
  try {
    await installToolManager(player);
    await prepareTableSeat(player, "player");
    const invite = await page.request.post(campaign.url + "/invites", {
      headers: headers(), data: { email: "player@example.test", role: "player" },
    });
    await expect(invite).toBeOK();
    const invitation = await invite.json();
    await expect(await player.request.post(tableApi + "/invites/accept", {
      headers: headers(), data: { token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt },
    })).toBeOK();
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, name);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await player.getByRole("button", { name: "Account", exact: true }).click();
    const panel = player.locator(".mcp-panel");
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: "Turn on WebMCP" }).click();
    await expect.poll(available).toEqual({ read: true, write: true });
    const original = await player.evaluateHandle(() => (window as unknown as AgentWindow).tools.get("otte_post_chat_message")!);
    await changeRole("observer");
    await expect.poll(available).toEqual({ read: true, write: false });
    await changeRole("player");
    await expect.poll(available).toEqual({ read: true, write: true });
    // A client might still hold a reference to the earlier registration.
    const stale = await original.evaluate(async tool => {
      try { await tool.execute({ idempotencyKey: crypto.randomUUID(), body: { body: "Stale registration" } }); }
      catch (error) { return (error as Error).name; }
      return "unexpected success";
    });
    expect(stale).toBe("AbortError");
    const posted = await player.evaluate(() => (window as unknown as AgentWindow).tools.get("otte_post_chat_message")!
      .execute({ idempotencyKey: crypto.randomUUID(), body: { body: "Back at the table" } }));
    expect(posted).toMatchObject({ isError: false, structuredContent: { data: { userId: "usr_demo_player", body: "Back at the table" } } });
    await player.getByRole("button", { name: "Logout", exact: true }).click();
    await expect.poll(available).toEqual({ read: false, write: false });
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("uses Chromium's native document tools when available and stays usable without WebMCP", async ({ page }) => {
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Account\b/ }).click();
  const panel = manage.locator(".mcp-panel");
  await panel.locator("summary").click();
  await expect(panel.getByLabel("Server URL")).toBeVisible();
  const hasDocumentTools = await page.evaluate(() => "modelContext" in document && !("toolManager" in window));
  if (!hasDocumentTools) {
    const supported = await page.evaluate(() => "toolManager" in window || "modelContext" in navigator);
    if (!supported) await expect(panel).toContainText("WebMCP needs a supported browser");
    return;
  }
  await panel.getByRole("button", { name: "Turn on WebMCP" }).click();
  await expect(panel).toContainText("tools available in this tab");
  type Native = Document & { modelContext: {
    getTools(): Promise<Array<{ name: string }>>;
    executeTool(tool: { name: string }, input: object): Promise<string>;
  } };
  const result = await page.evaluate(async () => {
    const registry = (document as Native).modelContext;
    const tools = await registry.getTools();
    const roll = tools.find(t => t.name === "otte_make_dice_roll");
    if (!roll) throw new Error("Native dice tool is missing");
    return JSON.parse(await registry.executeTool(roll, { idempotencyKey: crypto.randomUUID(), body: { formula: "1d20" } }));
  });
  expect(result).toMatchObject({ isError: false, structuredContent: { data: { userId: "usr_demo_gm", formula: "1d20" } } });
  await panel.getByRole("button", { name: "Turn off WebMCP" }).click();
  await expect.poll(() => page.evaluate(async () =>
    (await (document as Native).modelContext.getTools()).filter(t => t.name.startsWith("otte_")).length)).toBe(0);
});

test("previews, denies and approves a registered OAuth client in the signed-in browser", async ({ page, baseURL }) => {
  await prepareTableSeat(page, "player");
  const metadata = await page.request.get("/.well-known/oauth-authorization-server");
  expect(metadata.status()).toBe(200);
  const { authorization_endpoint, token_endpoint } = await metadata.json();
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL(authorization_endpoint);
  const client = { client_id: "test-client", redirect_uri: baseURL + "/client-return", resource: baseURL + "/api/v1/mcp" };
  for (const [key, value] of Object.entries({
    ...client, scope: "table", response_type: "code", state: "round-trip",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })) url.searchParams.set(key, value);
  await page.route("**/client-return?*", route => route.fulfill({ contentType: "text/plain", body: "Returned to the client." }));
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto(url.href);
  await expect(page.getByText("Campaign companion", { exact: true })).toBeVisible();
  expect(await page.locator(".mcp-consent").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Deny" }).click();
  await page.waitForURL("**/client-return?*");
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
  await page.goto(url.href);
  await page.getByRole("button", { name: "Allow access" }).click();
  await page.waitForURL("**/client-return?*");
  const returned = new URL(page.url()).searchParams;
  expect(returned.get("state")).toBe("round-trip");
  const result = await page.request.post(token_endpoint, { form: {
    ...client, grant_type: "authorization_code", code: returned.get("code")!, code_verifier: verifier,
  } });
  expect(result.status()).toBe(200);
  const { access_token } = await result.json();
  const campaigns = await page.request.post(client.resource, {
    headers: { authorization: "Bearer " + access_token },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_campaigns" } },
  });
  expect((await campaigns.json()).result.structuredContent.campaigns).toContainEqual(expect.objectContaining({ id: "camp_demo" }));
});

test("a signed-out desktop user logs in, approves the agent and revokes its access", async ({ page, baseURL, request, playwright }) => {
  const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
  expect(await request.post(tableApi + "/auth/register", { data: { ...credentials, displayName: "Table Keeper" } })).toBeOK();
  const desktop = await playwright.request.newContext();
  try {
    const resource = baseURL + "/api/v1/mcp";
    const rpc = (token?: string) => desktop.post(resource, {
      headers: token ? { authorization: "Bearer " + token } : {},
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    const challenge = await rpc();
    expect(challenge.status()).toBe(401);
    const metadata = /resource_metadata="([^"]+)"/.exec(challenge.headers()["www-authenticate"]!)![1]!;
    const { authorization_servers } = await (await desktop.get(metadata)).json();
    const server = await (await desktop.get(authorization_servers[0] + "/.well-known/oauth-authorization-server")).json();
    expect(server.authorization_response_iss_parameter_supported).toBe(true);
    const redirect_uri = "http://127.0.0.1:41843/callback";
    const registration = await desktop.post(server.registration_endpoint, { data: {
      redirect_uris: [redirect_uri], token_endpoint_auth_method: "none", client_name: "Unverified caller",
    } });
    expect(registration.status()).toBe(201);
    const { client_id } = await registration.json();
    const verifier = randomBytes(32).toString("base64url");
    const url = new URL(server.authorization_endpoint);
    const parameters = { client_id, redirect_uri, resource };
    for (const [key, value] of Object.entries({
      ...parameters, scope: "table", response_type: "code", state: "desktop-sign-in",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    })) url.searchParams.set(key, value);
    await page.route(redirect_uri + "?*", route => route.fulfill({ contentType: "text/plain", body: "Connected." }));
    await page.goto(url.href);
    await expect(page.getByRole("heading", { name: "Sign in to connect an agent" })).toBeVisible();
    await expect(page.getByText("Unverified caller")).toHaveCount(0);
    await page.getByLabel("Login email").fill(credentials.email);
    await page.getByLabel("Login password").fill(credentials.password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page.getByText("Codex on this device", { exact: true })).toBeVisible();
    await expect(page.locator(".mcp-consent")).toContainText("Table Keeper");
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Allow access" }).click();
    await page.waitForURL(redirect_uri + "?*");
    const returned = new URL(page.url()).searchParams;
    expect(returned.get("iss")).toBe(server.issuer);
    expect(returned.get("state")).toBe("desktop-sign-in");
    const result = await desktop.post(server.token_endpoint, { form: {
      ...parameters, grant_type: "authorization_code", code: returned.get("code")!, code_verifier: verifier,
    } });
    expect(result.status()).toBe(200);
    const { access_token } = await result.json();
    expect(await rpc(access_token)).toBeOK();
    const grants = await (await page.request.get(tableApi + "/auth/mcp-grants")).json();
    expect(grants).toMatchObject([{ name: "Codex on this device" }]);
    expect(grants[0].administration).toBeUndefined();
    expect(await page.request.delete(tableApi + "/auth/mcp-grants/" + grants[0].id)).toBeOK();
    expect((await rpc(access_token)).status()).toBe(401);
  } finally {
    await desktop.dispose();
  }
});

test("an expired browser hint returns to sign-in without repeating consent requests", async ({ page }) => {
  await prepareTableSeat(page, "player");
  await page.context().clearCookies();
  let previews = 0;
  page.on("request", request => { if (request.url().endsWith("/auth/mcp/authorize")) previews++; });
  await page.goto("/?mcp-authorize=1");
  await expect(page.locator("#auth-title")).toBeVisible();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.locator("#reset-title")).toBeVisible();
  expect(previews).toBe(1);
});

test("a player's external agent posts to another live seat, respects GM privacy and loses access on logout", async ({ page, browser, baseURL, playwright }) => {
  test.setTimeout(75_000);
  const gm = await browser.newPage({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const external = await playwright.request.newContext();
  const frames: string[] = [];
  gm.on("websocket", socket => {
    if (new URL(socket.url()).pathname === "/api/v1/realtime") socket.on("framereceived", ({ payload }) => frames.push(String(payload)));
  });
  const records: { id: string; updatedAt: string }[] = [];
  try {
    await Promise.all([tableSeat(page, "player"), tableSeat(gm, "gm")]);
    await selectInspectorPanel(gm, "Chat");
    await expect.poll(() => frames.some(frame => frame.includes("presence.snapshot"))).toBe(true);
    await page.getByRole("button", { name: "Account", exact: true }).click();
    // Self-hosted installations without OAuth retain the manual token flow.
    await page.route("**/.well-known/oauth-protected-resource/api/v1/mcp", route => route.fulfill({ status: 404 }));
    const panel = page.locator(".mcp-panel");
    await panel.locator("summary").click();
    await expect(panel.getByRole("checkbox")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Use a bearer token instead" })).toHaveCount(0);
    await panel.getByLabel("Agent name").fill("Player companion");
    await panel.getByRole("button", { name: "Create token" }).click();
    const token = await panel.getByLabel("Bearer token for Player companion").inputValue();
    await panel.getByRole("button", { name: "Done" }).click();

    const call = (name: string, args: object) => external.post(tableApi + "/mcp", {
      headers: { authorization: "Bearer " + token, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: randomUUID(), method: "tools/call", params: { name, arguments: { campaignId: "camp_demo", ...args } } },
    });
    const secret = "Hidden passage " + randomUUID().slice(0, 8);
    const whisper = await gm.request.post(tableApi + "/chat/messages", {
      headers: { "idempotency-key": randomUUID() }, data: { campaignId: "camp_demo", body: secret, visibility: "gm_only" },
    });
    expect(whisper.ok()).toBe(true);
    records.push(await whisper.json());
    const body = "The party crosses the bridge " + randomUUID().slice(0, 8);
    const message = { body: { body }, idempotencyKey: randomUUID() };
    const first = (await (await call("post_chat_message", message)).json()).result.structuredContent;
    expect(first.data).toMatchObject({ userId: "usr_demo_player", body });
    records.push(first.data);
    const retry = (await (await call("post_chat_message", message)).json()).result.structuredContent;
    expect(retry).toMatchObject({ replayed: true, data: { id: first.data.id } });
    const chat = gm.getByRole("region", { name: "Chat messages", exact: true });
    await expect(chat.locator(".chat-body").filter({ hasText: body })).toHaveCount(1);
    expect(frames.some(frame => frame.includes(body))).toBe(true);
    const view = await (await call("read_chat", {})).text();
    expect(view).toContain(body);
    expect(view).not.toContain(secret);
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expect.poll(async () => (await call("read_chat", {})).status()).toBe(401);
  } finally {
    for (const record of records) await gm.request.delete(tableApi + "/chat/messages/" + record.id, {
      headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: record.updatedAt },
    });
    await external.dispose();
    await gm.close();
  }
});
