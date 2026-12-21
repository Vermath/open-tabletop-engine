import type { Actor, CompendiumCatalogEntry } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { actorCompendiumMatches, ActorCompendiumPanel } from "./actor-compendium-panel.js";
import { COMPENDIUM_CATALOG_WINDOW_SIZE } from "./compendium-catalog-window.js";

const timestamp = "2026-12-01T00:00:00Z";
const actor: Actor = {
  id: "actor", campaignId: "campaign", systemId: "dnd-5e-srd", type: "character", name: "Fen",
  data: {}, permissions: {}, createdAt: timestamp, updatedAt: timestamp
};
const arrows: CompendiumCatalogEntry = {
  id: "arrows", type: "item", name: "Arrows", summary: "A bundle of arrows.", data: { costGp: 1 },
  provenance: {
    sourceKind: "srd", sourceName: "System Reference Document", sourceVersion: "5.2.1", contentVersion: "5.2.1",
    systemId: "dnd-5e-srd", systemVersion: "5.2.1", rulesVersion: "SRD 5.2.1", license: { name: "CC BY 4.0", usage: "srd" }
  }
};
const entries = [
  ...Array.from({ length: 2_000 }, (_, index) => ({ ...arrows, id: "bundle-" + index, name: "Bundle " + index })),
  { ...arrows, id: "fletching", name: "Arrowhead" }, arrows
];

describe("character compendium", () => {
  it("prices ammunition in packs and previews how many shots will arrive", () => {
    const shots = { ...arrows, data: { costGp: 1, ammunition: "arrow", amountPerPurchase: 20 } };
    const html = renderToStaticMarkup(<ActorCompendiumPanel actor={actor} canEdit
      entries={[shots]} search="" status="" onSearch={vi.fn()} onAdd={vi.fn()} onPurchase={vi.fn()} />);
    expect(html).toContain("Packs");
    expect(html).toContain("1 gp per pack of 20 · 20 shots · 1 gp total");
    expect(html).not.toContain("1 gp each");
  });

  it("finds exact names and IDs ahead of prefix and summary matches without dropping entries", () => {
    const results = actorCompendiumMatches(entries, "  ARROW ");
    expect(results.slice(0, 3).map((entry) => entry.id)).toEqual(["fletching", "arrows", "bundle-0"]);
    expect(results).toHaveLength(entries.length);
    expect(actorCompendiumMatches(entries, "Arrows")[0]).toBe(arrows);
    expect(actorCompendiumMatches(entries, "bundle-123")[0]).toBe(entries[123]);
    expect(actorCompendiumMatches(entries, "", "spell")).toEqual([]);
    expect(actorCompendiumMatches(entries, "arrows", "spell")).toEqual([]);
    expect(entries[0]?.name).toBe("Bundle 0");
  });

  it("mounts just the first page and keeps attribution, actions and permission checks in each result", () => {
    const html = renderToStaticMarkup(<ActorCompendiumPanel actor={actor} canEdit={false}
      entries={entries} search="arrows" status="Loaded" onSearch={vi.fn()} onAdd={vi.fn()} onPurchase={vi.fn()} />);
    expect(html.match(/<article /g)).toHaveLength(COMPENDIUM_CATALOG_WINDOW_SIZE);
    expect(html).toContain('aria-label="Next compendium page"');
    expect(html).toContain('aria-label="Arrows purchase quantity"');
    expect(html).toContain("CC BY 4.0");
    expect(html).toContain("System Reference Document v5.2.1");
    expect(html).toContain('title="Add Arrows to Fen"');
    expect(html).toContain("Purchase");
    expect(html.match(/<button class="ghost-button" type="button" disabled=""/g)).toHaveLength(2 * COMPENDIUM_CATALOG_WINDOW_SIZE);
  });
});
