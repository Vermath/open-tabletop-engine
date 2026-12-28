import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

for (const gap of [false, true]) {
  test(gap ? "a failed read and missing chat event require a fresh reconnect snapshot"
    : "a chat burst and token move during reconnect use one snapshot", async ({ page, request, activeTestScene }) => {
    const prefix = randomUUID().slice(0, 8) + " notes ";
    const scout = await placeSceneToken(request, activeTestScene.id, {
      name: "Scout", x: 250, y: 250, ownerUserIds: ["usr_demo_player"],
    });
    const headers = () => ({ "idempotency-key": randomUUID(), "x-user-id": "usr_demo_player" });
    const chat = async (n: number) => {
      await expect(await request.post(tableApi + "/chat/messages", {
        headers: headers(), data: { campaignId: "camp_demo", body: prefix + n, visibility: "public" },
      })).toBeOK();
    };
    let disconnect: () => Promise<void>;
    let frames = 0;
    let holding = false;
    await page.routeWebSocket(/\/api\/v1\/realtime\?/, client => {
      const server = client.connectToServer();
      disconnect = async () => {
        await client.close({ code: 4000 });
        await server.close({ code: 4000 }).catch(() => {});
      };
      server.onMessage(data => {
        if (holding && JSON.parse(String(data)).sequence) {
          frames++;
          if (gap && frames === 1) return;
        }
        client.send(data);
      });
    });

    const board = await openTable(page, activeTestScene.name);
    const piece = board.locator(`button[data-token-id="${scout.id}"]`);
    await expect(piece).toBeVisible();
    await selectInspectorPanel(page, "Chat");
    const messages = page.locator(".chat-body").filter({ hasText: prefix });
    await chat(0);
    await expect(messages).toHaveCount(1);

    let reads = 0;
    let release: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/campaigns\/camp_demo\/snapshot(\?|$)/, async route => {
      reads++;
      if (gap && reads === 1) return route.abort();
      const response = await route.fetch();
      if (reads === (gap ? 2 : 1)) {
        holding = true;
        await gate;
      }
      await route.fulfill({ response });
    });
    const shell = page.locator("main.shell");
    await disconnect!();
    try {
      await expect.poll(() => holding, { timeout: 12_000 }).toBe(true);
      await expect(shell).toHaveJSProperty("inert", true);
      for (let n = 1; n <= 10; n++) await chat(n);
      const scene = tableApi + "/scenes/" + activeTestScene.id;
      const current = await request.get(scene, { headers: headers() });
      await expect(current).toBeOK();
      await expect(await request.post(scene + "/tokens/move", {
        headers: headers(),
        data: { expectedSceneUpdatedAt: (await current.json()).updatedAt,
          changes: [{ tokenId: scout.id, x: 400, y: 250, expectedUpdatedAt: scout.updatedAt }] },
      })).toBeOK();
      await expect.poll(() => frames).toBeGreaterThanOrEqual(11);
    } finally {
      holding = false;
      release!();
    }
    await expect(shell).toHaveJSProperty("inert", false);
    await expect.poll(() => piece.evaluate((element, width) => {
      const { left, width: size } = (element as HTMLElement).style;
      return (parseFloat(left) + parseFloat(size) / 2) * width / 100;
    }, activeTestScene.width)).toBeCloseTo(400 + scout.width / 2);
    await chat(11);
    await expect(messages).toHaveCount(12);
    const bodies = await messages.allTextContents();
    for (let n = 0; n < 12; n++) expect(bodies).toContain(prefix + n);
    expect(reads).toBe(gap ? 3 : 1);
  });
}
