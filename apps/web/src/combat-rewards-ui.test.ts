import { resolve } from "node:path";
import type { Combat } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { combatRewardRemainderLabel, combatRewardSummary } from "./combat-panel.js";
import { readUiSource } from "./source-text.js";

const panelSource = readUiSource(resolve(__dirname, "combat-panel.tsx"), "utf8");

const reward: NonNullable<Combat["rewards"]>[number] = {
  id: "rwrd_test",
  campaignId: "camp_test",
  combatId: "cmb_test",
  awardedByUserId: "usr_gm",
  recipientActorIds: ["act_one", "act_two"],
  totalXp: 101,
  xpPerActor: 50,
  unallocatedXp: 1,
  totalGp: 11,
  gpPerActor: 5,
  unallocatedGp: 1,
  loot: ["Potion of Healing"],
  createdAt: "2026-07-13T00:00:00.000Z",
  updatedAt: "2026-07-13T00:00:00.000Z"
};

describe("combat reward history UI", () => {
  it("summarizes distributed totals and visible remainders", () => {
    expect(combatRewardSummary(reward)).toBe("101 XP (50 each) + 11 gp (5 each) + 1 loot item");
    expect(combatRewardRemainderLabel(reward)).toBe("1 XP + 1 gp unallocated");
  });

  it("exposes the history and the unallocated remainder", () => {
    expect(panelSource).toContain('aria-label="Combat reward history"');
    expect(panelSource).toContain('aria-label="Combat loot award"');
    expect(panelSource).toContain("reward.unallocatedXp");
  });
});
