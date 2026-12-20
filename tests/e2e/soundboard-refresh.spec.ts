import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { AudioTrack, Scene, Token } from "../../packages/core/src/types.js";
import { expectCurrentCampaign, tableApi, tableRoute, temporaryCampaign } from "./table-seats.js";

function gate() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return { pending, release };
}

test("a soundboard save survives a token move during its refresh without adding the track twice", async ({ page }) => {
  test.setTimeout(75_000);
  const name = "Rehearsal " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const headers = () => ({ "idempotency-key": randomUUID() });
  const acknowledgement = gate();
  const snapshots = gate();
  try {
    const scenes = await page.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find(row => row.active)!;
    const created = await page.request.post(tableApi + "/scenes/" + scene.id + "/tokens", {
      headers: headers(), data: { name: "Scout", x: 100, y: 100, width: 50, height: 50, expectedUpdatedAt: scene.updatedAt },
    });
    await expect(created).toBeOK();
    const token = await created.json() as Token;
    const track = "Evening bells";
    const panel = page.getByRole("complementary", { name: "Soundboard" });
    const piece = page.locator(`button[data-token-id="${token.id}"]`);
    const stored = () => page.evaluate(id => Object.entries(localStorage)
      .find(([key]) => key.includes("otte:draft:audio-track:v1:" + encodeURIComponent(id) + ":"))?.[1], campaign.id);
    const openTracks = async () => {
      await expectCurrentCampaign(page, name);
      await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
      await expect(piece).toBeVisible();
      await page.getByRole("button", { name: "Soundboard", exact: true }).click();
      await panel.getByRole("button", { name: "Tracks", exact: true }).click();
      await panel.getByText("Link an audio file", { exact: true }).click();
    };
    await page.goto(campaign.live);
    await openTracks();
    await panel.getByLabel("Track name").fill(track);
    await panel.getByLabel("Track kind").selectOption("music");
    await panel.getByLabel("Track URL").fill("/audio/unsent-link.wav");
    const draft = await stored();
    expect(JSON.parse(draft!).value).toEqual({ name: track, kind: "music" });
    await page.reload();
    await openTracks();
    await expect(panel.getByLabel("Track name")).toHaveValue(track);
    await expect(panel.getByLabel("Track kind")).toHaveValue("music");
    await expect(panel.getByLabel("Track URL")).toHaveValue("");
    await expect(panel.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    await panel.getByLabel("Track URL").fill("/audio/evening-bells.wav");
    const position = () => piece.evaluate(element => (element as HTMLElement).style.left);
    const original = await position();

    // Let the real write trigger its realtime read before the sender receives
    // the acknowledgement. Both snapshots must contain the old token position.
    let writes = 0;
    let captured = 0;
    await page.route(tableRoute(campaign.url + "/audio"), async route => {
      if (route.request().method() !== "POST") return route.continue();
      writes++;
      const response = await route.fetch();
      await expect(response).toBeOK();
      await acknowledgement.pending;
      await route.fulfill({ response });
    });
    await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      const snapshot = await response.json() as { bundled: { audioTracks: AudioTrack[] }; tokens: Token[] };
      expect(snapshot.bundled.audioTracks.map(row => row.name)).toContain(track);
      expect(snapshot.tokens.find(row => row.id === token.id)?.x).toBe(token.x);
      captured++;
      await snapshots.pending;
      await route.fulfill({ response });
    }, { times: 2 });
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect.poll(() => captured, { timeout: 15_000 }).toBe(1);
    expect(await stored()).toBe(draft);
    acknowledgement.release();
    await expect.poll(() => captured, { timeout: 15_000 }).toBe(2);
    expect(await stored()).toBeUndefined();
    const moved = await page.request.patch(tableApi + "/tokens/" + token.id, {
      headers: headers(), data: { x: token.x + 100, expectedUpdatedAt: token.updatedAt },
    });
    await expect(moved).toBeOK();
    await expect.poll(position).not.toBe(original);
    snapshots.release();

    await expect(panel.getByRole("button", { name: "Play " + track, exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByLabel("Track name")).toHaveValue("");
    await expect(panel.getByLabel("Track kind")).toHaveValue("ambient");
    await expect(panel.getByLabel("Track URL")).toHaveValue("");
    expect(await stored()).toBeUndefined();
    expect(await position()).not.toBe(original);
    expect(writes).toBe(1);
  } finally {
    acknowledgement.release();
    snapshots.release();
    await campaign.remove();
  }
});
