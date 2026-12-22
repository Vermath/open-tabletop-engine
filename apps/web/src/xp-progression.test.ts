import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8");
const advancementSource = readUiSource(resolve(__dirname, "use-character-advancement.tsx"), "utf8");
const combatSource = readUiSource(resolve(__dirname, "use-combat-session.ts"), "utf8");
const sheetSource = readUiSource(resolve(__dirname, "use-actor-sheet.ts"), "utf8");
const actorPanelSource = readUiSource(resolve(__dirname, "actor-panel.tsx"), "utf8");
const boardTokenSource = readUiSource(resolve(__dirname, "board-token.tsx"), "utf8");
const stylesSource = readUiSource(resolve(__dirname, "styles.css"), "utf8");
const advancementCatalogSource = readUiSource(resolve(__dirname, "advancement-catalog.ts"), "utf8");

describe("xp progression", () => {
  it("surfaces xp progress from the advancement endpoint", () => {
    expect(advancementCatalogSource).toContain("interface XpProgressInfo");
    expect(advancementCatalogSource).toContain("xp: result.xp");
    expect(advancementCatalogSource).toContain("input.actor?.updatedAt");
    expect(advancementSource).toContain("xp: xpProgress");
  });

  it("lets the GM award xp from the sheet and split from combat", () => {
    expect(sheetSource).toContain("async function awardActorXp");
    expect(combatSource).toContain("function awardPartyXp");
    expect(actorPanelSource).toContain('aria-label="Award XP amount"');
  });

  it("shows a glowing level up button when a threshold is crossed", () => {
    expect(actorPanelSource).toContain("level-up-button");
    expect(actorPanelSource).toContain("advancementReady");
    expect(stylesSource).toContain("@keyframes level-up-pulse");
    expect(stylesSource).toContain(".xp-bar-fill");
  });

  it("marks bloodied and down token states", () => {
    expect(boardTokenSource).toContain('hpRatio !== undefined && hpRatio <= 0 ? "down" : hpRatio !== undefined && hpRatio <= 0.5 ? "bloodied" : ""');
    expect(stylesSource).toContain(".token.down::after");
    expect(stylesSource).toContain(".token.bloodied");
  });
});
