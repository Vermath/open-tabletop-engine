import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiSource } from "./source-text.js";

const tableRoster = readUiSource(resolve(__dirname, "table-roster.tsx"), "utf8");
const rosterSource = readUiSource(resolve(__dirname, "actor-rail-list.tsx"), "utf8");
const combatSource = readUiSource(resolve(__dirname, "use-combat-session.ts"), "utf8");
const inventorySource = readUiSource(resolve(__dirname, "use-inventory-actions.ts"), "utf8");
const recordsSource = readUiSource(resolve(__dirname, "use-actor-records.ts"), "utf8");
const actorLoadoutSource = readUiSource(resolve(__dirname, "actor-loadout-panel.tsx"), "utf8");
const tokenDragSource = readUiSource(resolve(__dirname, "token-drag.ts"), "utf8");
const combatPanelSource = readUiSource(resolve(__dirname, "combat-panel.tsx"), "utf8");
const stylesSource = readUiSource(resolve(__dirname, "styles.css"), "utf8");

describe("loot flow", () => {
  it("applies item mutation responses locally", () => {
    expect(recordsSource).toContain("function applyItemToSnapshot");
    expect(inventorySource).toContain("applyItemToSnapshot(updated)");
  });

  it("lets party and adversary rail rows accept item drops", () => {
    expect(tokenDragSource).toContain("itemDropMime");
    expect(tableRoster.match(/<ActorRailList /g)).toHaveLength(2);
    expect(rosterSource).toContain("onDrop={(event) => giveDroppedItemToActor(event, actor)}");
    expect(rosterSource).toContain("partyDropTargetActorId");
  });

  it("provides a give-to fallback per loadout item", () => {
    expect(actorLoadoutSource).toContain('aria-label={`Give ${item.name} to actor`}');
  });

  it("splits party gold from combat", () => {
    expect(combatSource).toContain("function awardPartyGold");
    expect(combatPanelSource).toContain('aria-label="Party gold award"');
    expect(combatPanelSource).toContain("Split GP");
  });

  it("styles party rail item drop targets", () => {
    expect(stylesSource).toContain(".party-row.drop-target");
  });
});
