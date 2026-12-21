import type { Actor, Item } from "@open-tabletop/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActorLoadoutPanel, actorLoadoutItemAnchorId, actorLoadoutOperationError, filterActorLoadoutItems } from "./actor-loadout-panel.js";
import { itemEquippedLabel } from "./actor-sheet-data.js";

const timestamp = "2026-07-13T00:00:00.000Z";

function actorFixture(data: Record<string, unknown> = {}): Actor {
  return {
    id: "actor-1",
    campaignId: "campaign-1",
    systemId: "dnd-5e-srd",
    name: "Nyx",
    type: "character",
    data,
    createdAt: timestamp,
    updatedAt: timestamp
  } as Actor;
}

function itemFixture(id: string, name: string, type: string, data: Record<string, unknown>, actorId = "actor-1"): Item {
  return {
    id,
    campaignId: "campaign-1",
    actorId,
    systemId: "dnd-5e-srd",
    name,
    type,
    data,
    createdAt: timestamp,
    updatedAt: timestamp
  } as Item;
}

describe("ActorLoadoutPanel", () => {
  it("provides a stable exact-item focus target", () => {
    expect(actorLoadoutItemAnchorId("item/one")).toBe("campaign-search-item-item%2Fone");
  });
  it("filters loadout items by inventory state, magic kind, and searchable metadata", () => {
    const sword = itemFixture("sword", "Longsword", "weapon", { equipped: true, category: "martial" });
    const potion = itemFixture("potion", "Potion", "consumable", { equipped: false, quantity: 2 });
    const spell = itemFixture("spell", "Fire Bolt", "spell", { prepared: true, category: "evocation" });
    const clue = itemFixture("clue", "Cipher", "clue", {});
    const items = [sword, potion, spell, clue];

    expect(filterActorLoadoutItems(items, "", "equipped")).toEqual([sword]);
    expect(filterActorLoadoutItems(items, "", "consumable")).toEqual([potion]);
    expect(filterActorLoadoutItems(items, "", "magic")).toEqual([spell]);
    expect(filterActorLoadoutItems(items, "EVOCATION", "all")).toEqual([spell]);
  });

  it("requires an individual choice for legacy D&D weapons and keeps empty stacks unavailable", () => {
    const actor = actorFixture();
    const legacy = itemFixture("sword", "Sword", "item", { category: "weapon" });
    const stowed = itemFixture("bow", "Bow", "item", { weaponKind: "ranged", equipped: false });
    const empty = itemFixture("spear", "Spear", "item", { equipmentCategory: "weapon", quantity: 0, equipped: true });
    const ready = itemFixture("club", "Club", "item", { category: "weapon", equipped: true });
    const armor = itemFixture("coat", "Coat", "item", { category: "armor" });
    const items = [legacy, stowed, empty, ready, armor];
    const render = (entries: Item[]) => renderToStaticMarkup(<ActorLoadoutPanel
      actor={actor} actors={[actor]} items={entries} search="" filter="all" canUpdateActor
      onSearchChange={vi.fn()} onFilterChange={vi.fn()} updateItemData={vi.fn()}
      changeActorAttunement={vi.fn()} assignItemToActor={vi.fn()} onSpellPreparationApplied={vi.fn()}
    />);
    const html = render(items);
    const checkbox = (name: string) => html.match(new RegExp('<input[^>]*aria-label="' + name + ' equipped"[^>]*>'))?.[0];
    expect(checkbox("Sword")).toBeDefined();
    expect(checkbox("Sword")).not.toMatch(/checked|disabled/);
    expect(checkbox("Spear")).toContain("disabled");
    expect(checkbox("Spear")).not.toContain("checked");
    expect(checkbox("Club")).toContain("checked");
    expect(checkbox("Coat")).toContain("checked");
    expect(filterActorLoadoutItems(items, "", "equipped")).toEqual([ready, armor]);
    expect(items.map(itemEquippedLabel)).toEqual(["No equipment choice", "unequipped", "unequipped", "equipped", "equipped"]);
    expect(html.match(/aria-label="Stow [^"]+"/g)).toEqual(['aria-label="Stow Sword"']);

    const bulkButton = (markup: string) => markup.split("Ready carried gear")[0]!.split("<button").at(-1);
    expect(bulkButton(html)).toContain("disabled");
    expect(bulkButton(render([stowed, { ...armor, data: { equipped: false } }]))).not.toContain("disabled");
    const generic = { ...legacy, systemId: "generic-fantasy" };
    expect(itemEquippedLabel(generic)).toBe("equipped");
    expect(filterActorLoadoutItems([generic], "", "equipped")).toEqual([generic]);
  });

  it("offers one-click equip or stow for an undecided Staff of Power without changing attunement", () => {
    const actor = actorFixture({ class: "Wizard", attunedItemIds: ["staff"] });
    const staff = itemFixture("staff", "Staff of Power", "item", {
      equipmentCategory: "weapon", requiresAttunement: true, armorClassBonus: 2
    });
    const render = (item: Item, canUpdateActor = true) => renderToStaticMarkup(<ActorLoadoutPanel
      actor={actor} actors={[actor]} items={[item]} search="" filter="all" canUpdateActor={canUpdateActor}
      onSearchChange={vi.fn()} onFilterChange={vi.fn()} updateItemData={vi.fn()}
      changeActorAttunement={vi.fn()} assignItemToActor={vi.fn()} onSpellPreparationApplied={vi.fn()}
    />);
    const controls = (html: string) => html.match(/<(?:input|button)[^>]*aria-label="(?:Staff of Power equipped|Stow Staff of Power)"[^>]*>/g);
    const html = render(staff);
    expect(html).toContain("No equipment choice");
    expect(html).toContain('id="equipment-choice-staff">Passive bonuses may still apply.');
    expect(controls(html)).toHaveLength(2);
    for (const control of controls(html)!) {
      expect(control).toContain('aria-describedby="equipment-choice-staff"');
      expect(control).not.toMatch(/checked|disabled/);
    }
    expect(controls(render(staff, false))?.filter(control => control.includes("disabled"))).toHaveLength(2);
    expect(staff.data).not.toHaveProperty("equipped");
    for (const patch of [{ equipped: false }, { equipped: true }, { quantity: 0 }]) {
      const decided = render({ ...staff, data: { ...staff.data, ...patch } });
      expect(decided).not.toMatch(/No equipment choice|Stow Staff of Power|Passive bonuses/);
      expect(decided).toContain("Unattune");
    }
  });

  it("renders permission-gated preparation and attunement controls with explicit status", () => {
    const actor = actorFixture({ attunedItemIds: ["wand"] });
    const items = [
      itemFixture("blessing", "Ancestral Blessing", "spell", { prepared: true, alwaysPrepared: true }),
      itemFixture("wand", "Wand of Sparks", "equipment", { equipped: true, requiresAttunement: true })
    ];
    const html = renderToStaticMarkup(
      <ActorLoadoutPanel
        actor={actor}
        actors={[actor]}
        items={items}
        search=""
        filter="all"
        canUpdateActor={false}
        onSearchChange={vi.fn()}
        onFilterChange={vi.fn()}
        updateItemData={vi.fn(async () => undefined)}
        changeActorAttunement={vi.fn(async () => undefined)}
        assignItemToActor={vi.fn(async () => undefined)}
        onSpellPreparationApplied={vi.fn()}
      />
    );

    expect(html).toContain("Actor loadout sheet");
    expect(html).toContain("1 outside capacity");
    expect(html).toContain("Ancestral Blessing · Always prepared");
    expect(html).toContain("Attuned");
    expect(html).toContain("Unattune");
    expect(html).toContain("D&amp;D spell preparation");
    expect(html).not.toContain('aria-label="Ancestral Blessing prepared"');
    expect(html).toContain('aria-label="Wand of Sparks equipped"');
    expect(html).toContain("Unattune</button>");
  });

  it("formats actionable mutation failures", () => {
    expect(actorLoadoutOperationError("Attune Wand of Sparks", new Error("limit reached"))).toBe("Attune Wand of Sparks failed: limit reached");
  });

  it("renders a manager-only documented curse-break transaction", () => {
    const actor = actorFixture({ rulesEngine: { attunedItemIds: ["cursed-ring"] } });
    const cursedRing = itemFixture("cursed-ring", "Cursed Ring", "equipment", {
      equipped: true,
      requiresAttunement: true,
      cursed: true
    });
    const html = renderToStaticMarkup(
      <ActorLoadoutPanel
        actor={actor}
        actors={[actor]}
        items={[cursedRing]}
        search=""
        filter="all"
        canUpdateActor
        canManageActorRules
        onSearchChange={vi.fn()}
        onFilterChange={vi.fn()}
        updateItemData={vi.fn(async () => undefined)}
        changeActorAttunement={vi.fn(async () => undefined)}
        assignItemToActor={vi.fn(async () => undefined)}
        onSpellPreparationApplied={vi.fn()}
      />
    );

    expect(html).toContain("Curse-break ruling");
    expect(html).toContain('aria-label="Cursed Ring curse-break reason"');
    expect(html).toContain("Break curse &amp; unattune");
    expect(html).toContain("disabled");
  });

  it("uses a visible retryable alert instead of console-only mutation failures", () => {
    const source = readFileSync(resolve(__dirname, "actor-loadout-panel.tsx"), "utf8");

    expect(source).toContain('role={operation.kind === "error" ? "alert" : "status"}');
    expect(source).toContain("retryOperation");
    expect(source).toContain("Retry");
    expect(source).not.toContain("console.error");
  });

  it("keeps every loose item available in a campaign-scale drag tray", () => {
    const actor = actorFixture();
    const looseItems = Array.from({ length: 120 }, (_, index) => itemFixture(`loose-${index + 1}`, `Loose item ${index + 1}`, "equipment", {}, ""));
    const html = renderToStaticMarkup(
      <ActorLoadoutPanel
        actor={actor}
        actors={[actor]}
        items={looseItems}
        search=""
        filter="all"
        canUpdateActor
        onSearchChange={vi.fn()}
        onFilterChange={vi.fn()}
        updateItemData={vi.fn(async () => undefined)}
        changeActorAttunement={vi.fn(async () => undefined)}
        assignItemToActor={vi.fn(async () => undefined)}
        onSpellPreparationApplied={vi.fn()}
      />
    );

    expect(html).toContain("Loose item 120");
  });
});
