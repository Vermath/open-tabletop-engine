import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Campaign, CampaignArchive, EngineState, TableRules } from "../../packages/core/src/types.js";
import { createOwner, invitePlayers, joinDesktopTable } from "../e2e/desktop-fixtures.js";
import { expectCurrentCampaign } from "../e2e/table-seats.js";
import { withTableHost } from "./table-host.js";

const title = "The Bell at Low Water";
const heroes = ["Ada Coppervein", "Finch Vale", "Kest Breakwater", "Sori Wren"];

async function read<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(new URL("/api/v1/campaigns" + path, page.url()).href);
  await expect(response).toBeOK();
  return response.json();
}

test("Low Water imports as its own playable campaign with offered heroes and paused rules", async ({ page: gm, browser }) => {
  const dir = await mkdtemp(join(tmpdir(), "table-low-water-"));
  const player = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await withTableHost(["apps/desktop/dist/local-table.js", "--data-dir", dir], {}, async origin => {
      await gm.goto(origin);
      await createOwner(gm, "First table", "owner@example.test", randomUUID());
      await expectCurrentCampaign(gm, "First table");
      const original = (await read<Campaign[]>(gm, ""))[0]!;
      await gm.getByRole("button", { name: "Manage", exact: true }).click();
      const manage = gm.getByRole("region", { name: "Manage workspace panel" });
      await manage.getByRole("button", { name: /^Archives\b/ }).click();
      await gm.getByLabel("Import campaign archive").setInputFiles(resolve("docs/demo/low-water.ottx.json"));
      const review = gm.getByRole("dialog", { name: "Review archive import" });
      await expect(review).toContainText(title);
      await expect(review).toContainText("New independent campaign");
      await review.getByRole("button", { name: "Apply reviewed import" }).click();
      await expectCurrentCampaign(gm, title);
      await expect(review).toBeHidden();
      const campaigns = await read<Campaign[]>(gm, "");
      expect(campaigns).toHaveLength(2);
      expect(campaigns.find(row => row.id === original.id)).toMatchObject({ ...original });
      const campaign = campaigns.find(row => row.name === title)!;
      expect(campaign.visibility).toBe("private");
      const base = "/" + campaign.id;
      const { data } = await read<CampaignArchive>(gm, base + "/export");
      expect(data.members).toHaveLength(1);
      expect(data.actors).toHaveLength(8);
      expect(data.tokens).toHaveLength(8);
      expect(data.journals).toHaveLength(4);
      expect(data.scenes[0]?.metadata).toMatchObject({ mapCalibrationComplete: true });
      const offered = data.actors.filter(a => a.characterClaimOffered);
      expect(offered.map(a => a.name).sort()).toEqual(heroes);
      for (const hero of offered) {
        expect(hero.data.level).toBe(3);
        expect(hero.ownerUserId).toBe(original.ownerUserId);
        expect(data.tokens.filter(t => t.actorId === hero.id)).toHaveLength(1);
      }
      // The independent import assigns new IDs. Saved rules must follow the new items and clock.
      const fighter = offered.find(a => a.name === "Kest Breakwater")!;
      const sword = data.items.find(i => i.actorId === fighter.id && i.data.compendiumId === "greatsword" && i.data.equipped)!;
      const board = await read<TableRules>(gm, base + "/table-rules");
      expect(board).toMatchObject({ paused: true, pending: [], history: [] });
      expect(board.rules).toHaveLength(6);
      expect(board.rules.every(rule => !rule.armed && !rule.preview.problem)).toBe(true);
      expect(board.rules.find(rule => rule.name === "Rimewake")?.trigger).toMatchObject({ actorId: fighter.id, itemId: sword.id });
      expect(board.rules.filter(rule => rule.effects.clockId === data.tableClocks[0]!.id)).toHaveLength(4);

      if (await manage.isVisible()) await manage.getByRole("button", { name: "Close", exact: true }).click();
      await gm.getByRole("button", { name: "Live Table", exact: true }).click();
      await expect(gm.locator(".scene-board")).toHaveAttribute("data-scene-id", data.scenes[0]!.id);
      await expect.poll(() => gm.locator("img.scene-map, img.token-image").evaluateAll(images =>
        images.filter(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0).length
      )).toBe(9);

      const email = "kest@example.test";
      const [invite] = await invitePlayers(gm, [email]);
      const url = new URL("/join", origin);
      url.searchParams.set("invite", invite!);
      await joinDesktopTable(player, url, title, email, "Kest");
      const choices = player.getByRole("region", { name: "Choose your character" });
      await expect(choices.getByRole("button", { name: /^Claim / })).toHaveCount(4);
      await choices.getByRole("button", { name: "Claim Kest Breakwater" }).click();
      await expect(choices).toHaveCount(0);
      const view = await read<Pick<EngineState, "actors" | "tokens" | "journals">>(player, base + "/snapshot");
      const owner = view.actors.find(a => a.id === fighter.id)?.ownerUserId;
      expect(owner).toBeTruthy();
      expect(owner).not.toBe(original.ownerUserId);
      expect(view.tokens.find(t => t.actorId === fighter.id)?.ownerUserIds).toEqual([owner]);
      expect(view.journals.map(j => j.title).sort()).toEqual(["Four hands on deck", "The pilot’s card"]);
      expect(JSON.stringify(view)).not.toContain("Rimewake");
    });
  } finally {
    await player.close();
    await rm(dir, { recursive: true, force: true });
  }
});
