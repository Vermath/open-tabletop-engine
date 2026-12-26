import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { placeSceneToken } from "./active-scene-fixture.js";
import type { Actor, CampaignSession, Combat, Scene } from "../../packages/core/src/types.js";
import { routeOnce } from "./route-once.js";
import { signedInStudio } from "./studio-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, temporaryCampaign } from "./table-seats.js";

// These tests pause a request and intercept the local model. Keep the
// browser's worker from bypassing Playwright routing on a built-client reload.
test.use({ serviceWorkers: "block" });

const headers = () => ({ "idempotency-key": randomUUID() });

async function addPlayer(owner: Page, player: Page, url: string) {
  await prepareTableSeat(player, "player");
  const invite = await owner.request.post(url + "/invites", { headers: headers(), data: { email: "player@example.test", role: "player" } });
  await expect(invite).toBeOK();
  const invitation = await invite.json();
  await expect(await player.request.post(tableApi + "/invites/accept", {
    headers: headers(), data: { token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt },
  })).toBeOK();
  const hero = await owner.request.post(url + "/systems/dnd-5e-srd/characters", {
    headers: headers(), data: { templateId: "fighter", name: "Rowan", ownerUserId: "usr_demo_player" },
  });
  await expect(hero).toBeOK();
  return (await hero.json()).actor.id as string;
}

test("a GM runs saved steps beside a live player without leaking, repeating or auto-starting actions", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const name = "Private steps " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await other.newPage();
  const secret = "The third hinge is trapped";
  const clue = "The party found the river route.";
  const leaks: string[] = [];
  player.on("websocket", (socket) => socket.on("framereceived", (frame) => {
    if (frame.payload.includes(secret)) leaks.push("socket");
  }));
  const snapshot = async (seat: Page) => {
    const response = await seat.request.get(campaign.url + "/snapshot");
    await expect(response).toBeOK();
    return response.json();
  };
  const capture = async (label: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(label + ".png"), animations: "disabled" });
  };
  try {
    const heroId = await addPlayer(page, player, campaign.url);
    const encounter = await page.request.post(campaign.url + "/encounters", { headers: headers(), data: {
      name: "Bridge watch", summary: "Stop at the gate", systemId: "dnd-5e-srd", partyActorIds: [heroId],
      threats: [{ id: "goblin-warrior", count: 1 }], tokenIds: [],
      expectedUpdatedAt: (await (await page.request.get(campaign.url)).json()).updatedAt,
    } });
    await expect(encounter).toBeOK();
    const handout = await page.request.post(campaign.url + "/handouts", { headers: headers(), data: {
      title: "A torn map", body: "Take the river road.", visibility: "gm_only",
      expectedUpdatedAt: (await (await page.request.get(campaign.url)).json()).updatedAt,
    } });
    await expect(handout).toBeOK();
    await page.goto(campaign.live);
    await player.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await expectCurrentCampaign(player, name);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await page.getByRole("button", { name: /^Party rolls/ }).click();
    const roll = page.getByRole("dialog", { name: "Party rolls" });
    await roll.getByLabel("Instructions for selected players").fill("Remember the separate draft");
    await roll.getByRole("button", { name: "Close party rolls" }).click();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    const desk = page.getByRole("region", { name: "Session Desk" });
    await desk.getByRole("button", { name: "Plan session", exact: true }).click();
    await desk.getByLabel("Session title").fill("The gate");
    await desk.getByLabel("Session agenda").fill("Search the gate\nTalk or fight\nMap fragment\nTreasure");
    await desk.locator("summary").filter({ hasText: "Run session steps" }).click();
    await desk.getByRole("button", { name: "Use agenda lines" }).click();
    await desk.getByLabel("Private instruction").fill(secret);
    await desk.getByLabel("Step action").selectOption("roll");
    await desk.getByLabel("DC (optional)").fill("14");
    await desk.getByLabel("Instructions for selected players").fill("Look at the hinges");
    await desk.getByRole("checkbox", { name: "Rowan", exact: true }).check();
    await capture("plan");
    await desk.getByRole("button", { name: /2\. Talk or fight/ }).click();
    await desk.getByLabel("Step action").selectOption("encounter");
    await desk.getByLabel("Linked record").selectOption({ label: "Bridge watch" });
    await desk.getByRole("button", { name: /3\. Map fragment/ }).click();
    await desk.getByLabel("Step action").selectOption("handout");
    await desk.getByLabel("Linked record").selectOption({ label: "A torn map" });
    await desk.getByLabel("Recap line (optional)").fill(clue);
    await desk.getByRole("button", { name: /4\. Treasure/ }).click();
    await desk.getByLabel("Step action").selectOption("rewards");
    await desk.getByRole("button", { name: "Save", exact: true }).click();
    await desk.getByRole("button", { name: "Start session", exact: true }).click();
    await desk.getByRole("button", { name: "Run session", exact: true }).click();
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const action = (text: string) => runner.getByRole("button", { name: text, exact: true });
    await expect(runner).toContainText(secret);
    await expect(page.locator("#scene-workspace")).toBeVisible();
    await expect(player.getByRole("region", { name: "Live session The gate" })).toBeVisible();
    await expect(player.getByRole("button", { name: "Run session" })).toHaveCount(0);
    await expect(player.getByText(secret)).toHaveCount(0);
    expect(JSON.stringify(await snapshot(player))).not.toContain(secret);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/(party-roll-requests|presentations|combats\/start|ai\/session-recap)$/.test(request.url()))
        writes.push(new URL(request.url()).pathname.split("/").pop()!);
    });
    await capture("live");
    const preview = page.getByRole("button", { name: /View as player/ });
    await preview.press("Enter");
    await expect(page.getByRole("dialog", { name: "Player view" })).toBeVisible();
    await expect(runner).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(runner).toBeVisible();
    await expect(preview).toBeFocused();
    await action("Skip").click();
    await action("Open Bridge watch").click();
    const builder = page.getByRole("dialog", { name: "Encounter builder" });
    await expect(builder.getByLabel("Encounter name")).toHaveValue("Bridge watch");
    await expect(builder.getByRole("checkbox", { name: /Rowan/ })).toBeChecked();
    await builder.getByRole("button", { name: "Close encounter builder" }).click();
    await action("Back").click();
    await action("Prepare party roll").press("Enter");
    await expect(roll).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(action("Prepare party roll")).toBeFocused();
    await action("Prepare party roll").press("Enter");
    await expect(roll.getByRole("checkbox", { name: "Rowan" })).toBeChecked();
    await expect(roll.getByLabel("Skill check or save")).toHaveValue("skill-perception");
    await expect(roll.getByLabel("DC (optional)")).toHaveValue("14");
    await expect(roll.getByLabel("Show DC to")).toHaveValue("gm_only");
    await expect(roll.getByLabel("Instructions for selected players")).toHaveValue("Look at the hinges");
    expect(writes).toEqual([]);
    let releaseRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    let refreshing = false;
    await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", async (route) => {
      refreshing = true;
      await refresh;
      await route.continue();
    });
    try {
      await roll.getByRole("button", { name: "Request roll" }).click();
      await expect(roll).toContainText("Roll requested");
      await expect.poll(() => refreshing).toBe(true);
      await page.keyboard.press("Escape");
      await expect(roll).toHaveCount(0);
      await expect(action("Roll results")).toBeVisible();
    } finally { releaseRefresh(); }
    await expect(player.getByRole("button", { name: /Review Perception Check · Rowan/ })).toBeVisible();
    await page.getByRole("button", { name: /^Party rolls/ }).click();
    await expect(roll.getByLabel("Instructions for selected players")).toHaveValue("Remember the separate draft");
    await roll.getByRole("button", { name: "Close party rolls" }).click();
    await action("Next").click();
    await action("Skip").click();
    await action("Hide session steps").click();
    await page.reload();
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "Run session", exact: true }).click();
    await expect(runner).toContainText("Map fragment");
    // The same GM has the presentation ready in another tab.
    const peer = await page.context().newPage();
    await peer.goto(campaign.live);
    await expectCurrentCampaign(peer, name);
    await peer.getByRole("button", { name: "Run session", exact: true }).click();
    const peerRun = peer.getByRole("region", { name: "Run session", exact: true });
    await peerRun.getByRole("button", { name: "Present A torn map" }).press("Enter");
    const peerDialog = peer.getByRole("dialog", { name: "A torn map" });
    await peerDialog.getByRole("checkbox", { name: "Demo Player" }).check();
    await action("Present A torn map").press("Enter");
    const share = page.getByRole("dialog", { name: "A torn map" });
    await expect(share.getByRole("button", { name: "Show selected players" })).toBeDisabled();
    await share.getByRole("checkbox", { name: "Demo Player" }).check();
    await capture("audience");
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let intercepted = false;
    await routeOnce(page, "**/presentations", async (route) => {
      intercepted = true;
      await pending;
      await route.continue();
    });
    try {
      await share.getByRole("button", { name: "Show selected players" }).click();
      await expect.poll(() => intercepted).toBe(true);
      await expect(share.getByRole("button", { name: "Close handout" })).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(share).toBeVisible();
    } finally { release(); }
    await expect(share).toContainText("Reached 1 of 1 selected players.");
    await expect(player.getByRole("dialog", { name: "Shared by the GM" })).toContainText("Take the river road.");
    await share.getByRole("button", { name: "Close handout" }).click();
    await expect(action("Open in Handouts")).toBeFocused();
    await expect(peerDialog).toContainText("Handout presented");
    await expect(peerDialog.getByRole("button", { name: "Show selected players" })).toHaveCount(0);
    await peerDialog.getByRole("button", { name: "Close handout" }).click();
    await expect(peerRun.getByRole("button", { name: "Open in Handouts" })).toBeFocused();
    await peerRun.getByRole("button", { name: "Next", exact: true }).click();
    await expect(peerRun).toContainText("Treasure");
    await expect(runner).toContainText("Map fragment");
    await peer.reload();
    await peer.getByRole("button", { name: "Run session", exact: true }).click();
    await peerRun.getByRole("button", { name: "Back", exact: true }).click();
    await expect(peerRun).toContainText("Handout presented");
    await peer.close();
    await runner.getByText("Mark for recap").click();
    await action("Add to session notes").click();
    await expect(runner).toContainText("Added to notes");
    await action("Next").click();
    await expect(action("Open character sheets")).toBeVisible();
    await action("Back").click();
    await expect(runner).toContainText("Handout presented");
    await expect(action("Present A torn map")).toHaveCount(0);
    await action("Next").click();
    await action("Next").click();
    await expect(action("Session highlights")).toBeVisible();
    await expect(action("AI recap")).toBeVisible();
    await expect(action("Campaign memory")).toBeVisible();
    await capture("finish");
    await action("Revisit skipped steps (1)").click();
    await action("Back").click();
    await action("Roll results").press("Enter");
    await expect(roll).toContainText("Look at the hinges");
    await expect(roll.getByRole("button", { name: "Request roll" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(action("Roll results")).toBeFocused();
    await action("Full plan").click();
    await expect(desk.getByLabel("Session title")).toHaveValue("The gate");
    await expect(desk.getByLabel("Session notes")).toHaveValue(clue);
    const state = await snapshot(page);
    expect(state.combats).toEqual([]);
    expect(state.partyRollRequests).toHaveLength(1);
    expect(state.handouts.find((row: { title: string }) => row.title === "A torn map").visibility).toBe("gm_only");
    expect(state.campaignSessions[0].status).toBe("live");
    expect(leaks).toEqual([]);
    expect(writes).toEqual(["party-roll-requests", "presentations"]);
  } finally {
    await other.close();
    await campaign.remove();
  }
});

test("a phone GM can run a text agenda, resume after resizing and intentionally recap the selected session", async ({ page }, info) => {
  test.setTimeout(120_000);
  const name = "Agenda " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    const createSession = async (title: string, agenda: string) => {
      const response = await page.request.post(campaign.url + "/sessions", { headers: headers(), data: { title, agenda } });
      await expect(response).toBeOK();
      return await response.json() as CampaignSession;
    };
    const session = await createSession("Lanterns at the bridge", "Discuss the watch\n\nLook for the signal");
    const url = tableApi + "/campaign-sessions/" + session.id;
    await expect(await page.request.post(url + "/start", { headers: headers(), data: { expectedUpdatedAt: session.updatedAt } })).toBeOK();
    await createSession("A future plan", "A different meeting");
    await signedInStudio(page);
    const calls: Array<{ sessionId: string; approvalMode: string }> = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/ai/session-recap")) calls.push(request.postDataJSON());
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const action = (label: string) => runner.getByRole("button", { name: label, exact: true });
    await page.getByRole("button", { name: "Run session", exact: true }).click();
    await expect(runner).toContainText("Discuss the watch");
    await expect(action("Back")).toBeDisabled();
    const cue = runner.locator(".runner-cue");
    await expect(cue).toBeFocused();
    const focusMode = page.getByRole("button", { name: "Enter map focus mode" });
    await focusMode.press("Enter");
    await expect(runner).toHaveCount(0);
    await page.getByRole("button", { name: "Exit map focus mode" }).press("Escape");
    await expect(runner).toBeVisible();
    await expect(focusMode).toBeFocused();
    await action("Next").click();
    await expect(runner).toContainText("Look for the signal");
    await expect(cue).toBeFocused();
    for (const [width, height] of [[390, 844], [320, 700], [568, 320], [1180, 757]] as const) {
      await page.setViewportSize({ width, height });
      await expect(action("Full plan")).toBeInViewport();
      await expect(page.locator("#scene-workspace")).toBeInViewport();
      const map = page.locator("#scene-workspace .scene-viewport");
      await expect(map).toBeInViewport();
      await expect.poll(() => map.evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(100);
      await expect.poll(() => runner.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("agenda-" + width + ".png"), animations: "disabled" });
    }
    await action("Next").click();
    await action("Session highlights").click();
    const highlights = page.getByRole("dialog", { name: "Session highlights" });
    await expect(highlights).toContainText("Session 1");
    await page.keyboard.press("Escape");
    await expect(highlights).toHaveCount(0);
    await action("Campaign memory").click();
    await expect(page.getByLabel("Notes to remember")).toHaveValue("");
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await action("AI recap").click();
    const stage = page.getByRole("region", { name: "AI Studio workspace" });
    await expect(stage.getByRole("heading", { name: "Recap Lanterns at the bridge" })).toBeVisible();
    const auto = stage.getByRole("switch", { name: /^Auto-approve/ });
    await auto.check();
    expect(calls).toEqual([]);
    const recap = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/ai/session-recap"));
    await stage.getByRole("button", { name: "Recap Session", exact: true }).click();
    const result = await recap;
    expect(calls).toMatchObject([{ sessionId: session.id, approvalMode: "auto" }]);
    expect(result.ok(), await result.text()).toBe(true);
    const payload = await result.json();
    expect(payload.session.id).toBe(session.id);
    expect(payload.proposal.status).toBe("applied");
    const article = stage.getByRole("article", { name: "Session recap" });
    await expect(article.getByText("On your table")).toBeVisible();
    await expect(article.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(article).not.toContainText("GM is reviewing");
    await expect(stage.getByRole("button", { name: "Results", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await expect(action("Complete session")).toBeVisible();
    page.once("dialog", (dialog) => dialog.dismiss());
    await action("Complete session").click();
    await expect(runner).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await action("Complete session").click();
    await expect(runner).toHaveCount(0);
    expect((await (await page.request.get(url)).json()).status).toBe("completed");
    expect(calls).toHaveLength(1);
  } finally {
    await campaign.remove();
  }
});

test("a GM resumes additions to a finished agenda and can recap the latest played session", async ({ page }) => {
  const name = "More steps " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const create = await page.request.post(campaign.url + "/sessions", {
      headers: headers(), data: { title: "The lookout", agenda: "Reach the bridge" },
    });
    await expect(create).toBeOK();
    const session = await create.json() as CampaignSession;
    const url = tableApi + "/campaign-sessions/" + session.id;
    await expect(await page.request.post(url + "/start", { headers: headers(), data: { expectedUpdatedAt: session.updatedAt } })).toBeOK();
    await signedInStudio(page);
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const resume = page.getByRole("button", { name: "Run session", exact: true });
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const next = runner.getByRole("button", { name: "Next", exact: true });
    await resume.click();
    await next.click();
    await expect(runner).toContainText("End of plan");
    const current = await (await page.request.get(url)).json() as CampaignSession;
    await expect(await page.request.patch(url, { headers: headers(), data: {
      expectedUpdatedAt: current.updatedAt, agenda: current.agenda + "\nLower the gate\nMeet the sentry",
    } })).toBeOK();
    await expect(await page.request.post(campaign.url + "/sessions", {
      headers: headers(), data: { title: "Next week's session" },
    })).toBeOK();
    await page.reload();
    await expectCurrentCampaign(page, name);
    await resume.click();
    await expect(runner).toContainText("Lower the gate");
    await next.click();
    await expect(runner).toContainText("Meet the sentry");
    await next.click();
    await runner.getByRole("button", { name: "AI recap" }).click();
    const studio = page.getByRole("region", { name: "AI Studio workspace" });
    await studio.getByRole("button", { name: "Use latest session" }).click();
    const pending = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/ai/session-recap"));
    await studio.getByRole("button", { name: "Recap Session", exact: true }).click();
    const result = await pending;
    expect(result.request().postDataJSON()).not.toHaveProperty("sessionId");
    expect(result.ok(), await result.text()).toBe(true);
    expect((await result.json()).session.id).toBe(session.id);
  } finally {
    await campaign.remove();
  }
});

test("Run from here restores a private scene and rewards stay explicit at the table", async ({ page }, info) => {
  test.setTimeout(120_000);
  const name = "Watchtower " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const post = async <T>(path: string, data: object): Promise<T> => {
    const result = await page.request.post(path, { data, headers: headers() });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json();
  };
  const version = async () => (await (await page.request.get(campaign.url)).json()).updatedAt;
  try {
    const scene = await post<Scene>(campaign.url + "/scenes", {
      name: "Old watchtower", active: false, width: 800, height: 600, gridSize: 50,
      gridType: "square", visibilityMode: "dynamic", expectedUpdatedAt: await version(),
    });
    const sceneUrl = tableApi + "/scenes/" + scene.id;
    const isLive = async () => (await (await page.request.get(sceneUrl)).json()).active;
    const plan = await post<CampaignSession>(campaign.url + "/sessions", {
      title: "The watch", runSteps: [
        { id: "before", title: "Morning", kind: "note" },
        { id: "scene", title: "Reach the tower", kind: "scene", targetId: scene.id },
        { id: "sign", title: "Study the sign", kind: "note", note: "These runes belonged to the old guard. ".repeat(27) },
        { id: "reward", title: "Treasure", kind: "rewards" },
      ],
    });
    await post(tableApi + "/campaign-sessions/" + plan.id + "/start", { expectedUpdatedAt: plan.updatedAt });
    const changes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().endsWith("/scenes/" + scene.id)) changes.push("scene");
      if (request.method() === "POST" && request.url().endsWith("/settlement")) changes.push(request.postDataJSON().action);
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "Open desk" }).click();
    const desk = page.getByRole("region", { name: "Session Desk" });
    const steps = desk.locator("summary").filter({ hasText: "Run session steps" });
    await steps.click();
    // Wheel input over a step must scroll the plan, leaving the Prep tabs in place.
    const tabs = page.getByRole("tablist", { name: "Inspector panels" });
    const top = (target: typeof steps) => target.evaluate(node => node.getBoundingClientRect().top);
    await steps.hover();
    const tabsBefore = await top(tabs);
    const before = await top(steps);
    await page.mouse.wheel(0, 240);
    await expect.poll(() => top(steps)).toBeLessThan(before - 20);
    expect(await top(tabs)).toBe(tabsBefore);
    await desk.getByRole("button", { name: /2\. Reach the tower/ }).click();
    await desk.getByRole("button", { name: "Run from here" }).click();
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const action = (text: string) => runner.getByRole("button", { name: text, exact: true });
    await expect(runner).toContainText("Step 2 of 4");
    await page.reload();
    await page.getByRole("button", { name: "Run session", exact: true }).click();
    await action("Open Old watchtower").click();
    await expect(page.locator("#table-battle-map")).toHaveAttribute("data-scene-id", scene.id);
    await expect(action("Show Old watchtower to players")).toBeVisible();
    expect(await isLive()).toBe(false);
    expect(changes).toEqual([]);
    await action("Show Old watchtower to players").click();
    await expect(runner).toContainText("Old watchtower is live");
    expect(await isLive()).toBe(true);
    const combatants: Combat["combatants"] = [];
    for (const [index, character] of ["Peri", "Scout"].entries()) {
      const enemy = index === 1;
      const actor = await post<Actor>(campaign.url + "/actors", {
        name: character, type: enemy ? "monster" : "character", systemId: "dnd-5e-srd",
        ownerUserId: "usr_demo_gm", expectedUpdatedAt: await version(),
        data: enemy ? { monster: { statBlock: { xp: 50 } }, hp: { current: 0, max: 10 } } :
          { class: "Rogue", level: 1, xp: 10, currency: { gp: 4 }, hp: { current: 10, max: 10 } },
      });
      const token = await placeSceneToken(page.request, scene.id, { name: character, actorId: actor.id,
        disposition: enemy ? "hostile" : "friendly", x: 150 + index * 100, y: 150 });
      combatants.push({ id: "combatant-" + index, tokenId: token.id, actorId: actor.id, name: character, initiative: 12 - index, defeated: enemy });
    }
    await post<Combat>(campaign.url + "/combats", { expectedUpdatedAt: await version(), combatants });
    await page.setViewportSize({ width: 390, height: 844 });
    await action("Next").press("Enter");
    await expect(runner.locator(".runner-cue")).toBeFocused();
    await expect(runner.getByText("Study the sign", { exact: true })).toBeInViewport();
    await action("Next").press("Enter");
    await expect(runner.getByText("Treasure", { exact: true })).toBeInViewport();
    await action("Encounter rewards").click();
    const panel = page.getByRole("dialog", { name: "Encounter rewards" });
    await expect(panel).toContainText("Suggested 50 XP");
    await panel.getByLabel("Total gold (gp)").fill("5");
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("rewards.png"), animations: "disabled" });
    await panel.getByRole("button", { name: "Close rewards" }).click();
    await action("Next").click();
    await action("Back").click();
    await action("Encounter rewards").click();
    await expect(panel.getByLabel("Total gold (gp)")).toHaveValue("5");
    expect(changes).toEqual(["scene", "preview", "preview"]);
  } finally {
    await campaign.remove();
  }
});

test("a GM can retry an edited planned roll after losing its confirmation without asking the player twice", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const name = "Roll recovery " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    const player = await other.newPage();
    const actorId = await addPlayer(page, player, campaign.url);
    const planned = "Inspect the gate";
    const edited = "Listen for footsteps on the bridge";
    const separate = "Keep this ordinary roll draft";
    const create = await page.request.post(campaign.url + "/sessions", { headers: headers(), data: {
      title: "Night watch", runSteps: [
        { id: "watch", kind: "roll", title: "The sentry", rollId: "skill-perception", dc: 12, instruction: planned },
      ],
    } });
    await expect(create).toBeOK();
    const session = await create.json() as CampaignSession;
    const url = tableApi + "/campaign-sessions/" + session.id;
    await expect(await page.request.post(url + "/start", { headers: headers(), data: { expectedUpdatedAt: session.updatedAt } })).toBeOK();
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);

    const ordinary = page.getByRole("button", { name: /^Party rolls/ });
    const roll = page.getByRole("dialog", { name: "Party rolls" });
    const instructions = roll.getByLabel("Instructions for selected players");
    const dc = roll.getByLabel("DC (optional)");
    const recipient = roll.getByRole("checkbox", { name: "Rowan", exact: true });
    const close = roll.getByRole("button", { name: "Close party rolls" });
    const run = page.getByRole("button", { name: "Run session", exact: true });
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const prepare = runner.getByRole("button", { name: /^(Prepare party roll|Retry roll request)$/ });
    const retry = roll.getByRole("button", { name: "Retry roll request", exact: true });
    await ordinary.click();
    await instructions.fill(separate);
    await close.click();
    await run.click();

    // A second GM tab has already viewed this step before the request is sent.
    const peer = await page.context().newPage();
    await peer.goto(campaign.live);
    await expectCurrentCampaign(peer, name);
    await peer.getByRole("button", { name: "Run session", exact: true }).click();
    const peerRun = peer.getByRole("region", { name: "Run session", exact: true });
    const peerPrepare = peerRun.getByRole("button", { name: /^(Prepare party roll|Retry roll request)$/ });
    const peerRoll = peer.getByRole("dialog", { name: "Party rolls" });
    await peerPrepare.click();
    await expect(peerRoll.getByLabel("Instructions for selected players")).toHaveValue(planned);
    await peerRoll.getByRole("button", { name: "Close party rolls" }).click();

    await prepare.click();
    await expect(instructions).toHaveValue(planned);
    await expect(dc).toHaveValue("12");
    await expect(recipient).not.toBeChecked();
    await instructions.fill(edited);
    await close.click();
    await prepare.click();
    await expect(instructions).toHaveValue(edited);
    await dc.fill("17.000000");
    await recipient.check();

    const path = "/api/v1/campaigns/" + campaign.id + "/party-roll-requests";
    const response = () => page.waitForResponse((result) => result.request().method() === "POST" && result.url().endsWith(path));
    const attempts: { key: string | undefined; command: unknown }[] = [];
    let acceptedId = "";
    await page.context().route("**" + path, async (route, request) => {
      if (request.method() !== "POST") return route.continue();
      attempts.push({ key: request.headers()["idempotency-key"], command: request.postDataJSON() });
      if (attempts.length > 1) return route.continue();
      // The host commits the request. Only the GM loses the response.
      const accepted = await route.fetch();
      await expect(accepted).toBeOK();
      acceptedId = (await accepted.json()).id;
      await route.fulfill({ status: 503, json: { message: "Confirmation unavailable" } });
    });
    const lost = response();
    await roll.getByRole("button", { name: "Request roll", exact: true }).click();
    expect((await lost).status()).toBe(503);
    expect(acceptedId).toBeTruthy();
    expect(attempts[0]?.key).toBeTruthy();
    expect(attempts[0]?.command).toMatchObject({
      actorIds: [actorId], instruction: edited, challenge: { dc: 17, audience: "gm_only" },
    });
    await close.click();
    await peerPrepare.click();
    await expect(peerRoll.getByLabel("Instructions for selected players")).toHaveValue(edited);
    await expect(peerRoll.getByLabel("DC (optional)")).toHaveValue("17");
    await expect(peerRoll.getByRole("checkbox", { name: "Rowan", exact: true })).toBeChecked();
    await expect(peerRoll.getByRole("button", { name: "Retry roll request" })).toBeEnabled();
    expect(attempts).toHaveLength(1);
    await peer.close();
    const reopen = async () => {
      await prepare.click();
      await expect(instructions).toHaveValue(edited);
      await expect(dc).toHaveValue("17");
      await expect(recipient).toBeChecked();
      await expect(retry).toBeEnabled();
      expect(attempts).toHaveLength(1);
    };
    await reopen();
    await close.click();
    await page.reload();
    await expectCurrentCampaign(page, name);
    await ordinary.click();
    await expect(instructions).toHaveValue(separate);
    await close.click();
    await run.click();
    await reopen();

    const confirmation = response();
    await retry.click();
    const replay = await confirmation;
    expect(replay.ok(), await replay.text()).toBe(true);
    expect(replay.headers()["idempotency-replayed"]).toBe("true");
    expect((await replay.json()).id).toBe(acceptedId);
    expect(attempts[1]).toEqual(attempts[0]);
    await close.click();
    await runner.getByRole("button", { name: "Roll results" }).click();
    const results = roll.getByRole("region", { name: "Perception Check" });
    await expect(results).toHaveAttribute("data-request", acceptedId);
    await expect(results).toContainText(edited);
    await expect(results).toContainText("DC 17");
    await expect(retry).toHaveCount(0);
    await close.click();
    await ordinary.click();
    await expect(instructions).toHaveValue(separate);
    expect(attempts).toHaveLength(2);
    const snapshot = await player.request.get(campaign.url + "/snapshot");
    await expect(snapshot).toBeOK();
    expect((await snapshot.json()).partyRollRequests).toEqual([expect.objectContaining({ id: acceptedId, instruction: edited })]);
  } finally {
    await other.close();
    await campaign.remove();
  }
});

test("a local live plan blocks recap notes and completion across hiding, resuming and reloading", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const name = "Unfinished plan " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const created = await page.request.post(campaign.url + "/sessions", { headers: headers(), data: {
      title: "The signal", runSteps: [{ id: "gate", title: "A clue", kind: "note", recapNote: "Gate opened" }],
    } });
    await expect(created).toBeOK();
    const plan = await created.json() as CampaignSession;
    const url = tableApi + "/campaign-sessions/" + plan.id;
    await expect(await page.request.post(url + "/start", { headers: headers(), data: { expectedUpdatedAt: plan.updatedAt } })).toBeOK();
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/campaign-sessions/" + plan.id) && ["POST", "PATCH"].includes(request.method())) {
        writes.push(request.method());
      }
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const banner = page.getByRole("region", { name: "Live session The signal" });
    const runner = page.getByRole("region", { name: "Run session", exact: true });
    const desk = page.getByRole("region", { name: "Session Desk" });
    const notes = desk.getByLabel("Session notes");
    const action = (name: string) => runner.getByRole("button", { name, exact: true });
    await banner.getByRole("button", { name: "Run session" }).click();
    await action("Full plan").click();
    await notes.fill("Private draft");
    await expect(banner.getByRole("button", { name: "Complete", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await expect(runner).toContainText("Save or discard your changes in Full plan");
    await runner.getByText("Mark for recap").click();
    await expect(action("Add to session notes")).toBeDisabled();
    await action("Next").click();
    await expect(action("Complete session")).toBeDisabled();
    await action("Hide session steps").click();
    await expect(banner.getByRole("button", { name: "Complete", exact: true })).toBeDisabled();
    await banner.getByRole("button", { name: "Full plan" }).click();
    await expect(notes).toHaveValue("Private draft");
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await expect(banner).toBeVisible();
    await page.reload();
    await expectCurrentCampaign(page, name);
    await banner.getByRole("button", { name: "Run session" }).click();
    await expect(action("Complete session")).toBeDisabled();
    await action("Back").click();
    await action("Full plan").click();
    await expect(notes).toHaveValue("Private draft");
    await expect(desk.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    expect(writes).toEqual([]);
    await desk.getByRole("button", { name: "Save", exact: true }).click();
    await desk.getByRole("button", { name: "Run session", exact: true }).click();
    await runner.getByText("Mark for recap").click();
    await action("Add to session notes").click();
    await expect(runner).toContainText("Added to notes");
    await action("Full plan").click();
    await expect(notes).toHaveValue("Private draft\nGate opened");
    await notes.fill("Temporary edit");
    await desk.getByRole("button", { name: "Discard draft" }).click();
    await expect(notes).toHaveValue("Private draft\nGate opened");
    await desk.getByRole("button", { name: "Run session", exact: true }).click();
    await action("Next").click();
    await expect(action("Complete session")).toBeEnabled();
    expect(writes).toEqual(["PATCH", "PATCH"]);
  } finally {
    await campaign.remove();
  }
});
