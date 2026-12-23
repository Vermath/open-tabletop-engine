import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import { openBoardActions } from "./hotbar";
import type { Campaign, Scene, SceneLevelCommand, Token } from "../../packages/core/src/types.js";
import { button } from "./audio-fixture.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi } from "./table-seats.js";

const headers = () => ({ "idempotency-key": randomUUID() });
const scenePath = (scene: Scene) => "/scenes/" + scene.id;
const board = (seat: Page, scene: Scene) => seat.getByRole("group", { name: scene.name + " interactive battle map", exact: true });
const piece = (token: Token) => `button[data-token-id="${token.id}"]`;

async function json<T>(pending: Promise<APIResponse>): Promise<T> {
  const response = await pending;
  await expect(response).toBeOK();
  return response.json();
}

test("the scout keeps control while sight and sound follow the party from Gatehouse to Cistern", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const viewport = { width: 1600, height: 1000 };
  await page.setViewportSize(viewport);
  await prepareTableSeat(page, "gm");
  const post = <T>(path: string, data: object) => json<T>(page.request.post(tableApi + path, { headers: headers(), data }));
  const revision = async (path: string) => (await json<{ updatedAt: string }>(page.request.get(tableApi + path))).updatedAt;
  const campaign = await post<Campaign>("/campaigns", { name: "Waterworks " + randomUUID().slice(0, 8), permissionTemplate: "standard" });
  const path = "/campaigns/" + campaign.id;
  const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    const player = await context.newPage();
    await prepareTableSeat(player, "player");
    const invitation = await post<{ token: string; invite: { updatedAt: string } }>(path + "/invites", { email: "player@example.test", role: "player" });
    const { user } = await json<{ user: { id: string } }>(player.request.post(tableApi + "/invites/accept", {
      headers: headers(), data: { token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt },
    }));

    // Both sides are lit on each floor. Only the window lets the scout see the far guard.
    const floor = async (name: string, upstairs: boolean) => post<Scene>(path + "/scenes", {
      name, active: upstairs, width: 800, height: 600, gridType: "square", gridSize: 50, visibilityMode: "dynamic",
      walls: [{ id: "divider", kind: upstairs ? "window" : "wall", x1: 375, y1: 0, x2: 375, y2: 600,
        blocksMovement: true, blocksVision: !upstairs }],
      lights: [225, 475].map((x) => ({ id: "lamp-" + x, x, y: 275, radius: 200, color: "#ffd582" })),
      soundZones: [{ sound: upstairs ? "stream" : "cave", x: upstairs ? 475 : 125, y: 275,
        radius: upstairs ? 500 : 100, volume: .8, walls: "muffle" }],
      expectedUpdatedAt: await revision(path),
    } satisfies Partial<Scene> & { expectedUpdatedAt: string });
    const gate = await floor("Gatehouse", true);
    const cistern = await floor("Cistern", false);
    const place = async (scene: Scene, name: string, x: number, owned = false) => post<Token>(scenePath(scene) + "/tokens", {
      name, x, y: 250, width: 50, height: 50, visionEnabled: owned, visionRadius: owned ? 400 : 0,
      ownerUserIds: owned ? [user.id] : [], expectedUpdatedAt: await revision(scenePath(scene)),
    });
    const scout = await place(gate, "Scout", 200, true);
    const guard = await place(gate, "Window guard", 450);
    const keeper = await place(cistern, "Keeper", 250);
    const ambush = await place(cistern, "Hidden patrol", 450);
    await post(scenePath(gate) + "/levels", {
      action: "connect", kind: "stairs", linkId: "spiral", audience: "players", destinationSceneId: cistern.id,
      entry: { x: 200, y: 250, width: 50, height: 50, label: "Spiral stair" },
      exit: { x: 100, y: 250, width: 50, height: 50, label: "Back upstairs" },
      expectedUpdatedAt: await revision(scenePath(gate)), expectedDestinationUpdatedAt: await revision(scenePath(cistern)),
    } satisfies SceneLevelCommand);

    const open = async (seat: Page) => {
      await seat.goto("/#/c/" + campaign.id + "/live/" + gate.id);
      await expectCurrentCampaign(seat, campaign.name);
      await expect(board(seat, gate).locator(piece(scout))).toBeVisible();
      await expect(seat.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
    };
    await Promise.all([open(page), open(player)]);
    await expect(board(player, gate).locator(piece(guard))).toBeVisible();
    const snapshot = (seat: Page) => json<{ scenes: Scene[]; tokens: Token[] }>(seat.request.get(tableApi + path + "/snapshot"));
    expect((await snapshot(player)).scenes.map((scene) => scene.id)).toEqual([gate.id]);
    const desk = page.getByRole("complementary", { name: "Soundboard" });
    await button(page, "Soundboard").click();
    await button(desk, "Map").click();
    await button(desk, "Play map ambience").click();
    await button(player, "Table audio").click();
    const nearby = player.getByRole("complementary", { name: "Table audio" }).locator(".audio-nearby");
    await expect(nearby).toHaveText("Nearby · Running water 10%");
    await button(desk, "Close soundboard").click();

    await openBoardActions(page);
    await button(page, "Levels").click();
    const levels = page.getByRole("dialog", { name: "Levels", exact: true });
    await button(levels, "Move party").click();
    await expect(levels.getByLabel("Switch the active table")).toBeChecked();
    await button(levels, "Move 1 character").click();
    const landing = board(player, cistern);
    await expect(landing.locator(piece(scout))).toBeVisible();
    await expect(board(player, gate)).toHaveCount(0);
    await expect(board(page, cistern).locator(piece(ambush))).toBeVisible();
    await expect(landing.locator(piece(keeper))).toBeVisible();
    await expect(landing.locator(piece(ambush))).toHaveCount(0);
    await expect(nearby).toHaveText("Nearby · Cave drops 80%");

    // A real player move changes the listener position without starting another cue.
    await landing.locator(piece(scout)).press("ArrowRight");
    await expect(nearby).toHaveText("Nearby · Cave drops 40%");
    const visible = await snapshot(player);
    expect(visible.scenes.map((scene) => scene.id)).toEqual([cistern.id]);
    expect(visible.scenes[0]).not.toHaveProperty("soundZones");
    expect(visible.tokens.map((token) => token.id).sort()).toEqual([scout.id, keeper.id].sort());
    const prepared = await snapshot(page);
    expect(prepared.tokens.filter((token) => token.id === scout.id)).toMatchObject([
      { sceneId: cistern.id, ownerUserIds: [user.id], x: 150, y: 250, visionRadius: 400 },
    ]);
    for (const { id, walls, lights, soundZones } of [gate, cistern]) {
      expect(prepared.scenes.find((scene) => scene.id === id)).toMatchObject({
        active: id === cistern.id, walls, lights, soundZones, levels: { links: [{ id: "spiral" }] },
      });
    }
  } finally {
    await context.close();
    await expect(await page.request.delete(tableApi + path, { headers: headers(), params: { expectedUpdatedAt: await revision(path) } })).toBeOK();
  }
});
