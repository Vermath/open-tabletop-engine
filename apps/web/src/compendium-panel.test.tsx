import type { Actor, CompendiumCatalogEntry, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { COMPENDIUM_CATALOG_WINDOW_SIZE, CompendiumPanel, compendiumCatalogPath, compendiumCatalogWindow, compendiumEntryAnchorId, compendiumEntryUpdateState, conflictChoiceDetail, conflictChoiceLabel } from "./compendium-panel.js";

const timestamp = "2026-07-13T00:00:00.000Z";

const actor = {
  id: "actor-1",
  campaignId: "campaign-1",
  systemId: "dnd-5e-srd",
  ownerUserId: "user-1",
  type: "character",
  name: "Nyx",
  data: {},
  permissions: {},
  createdAt: timestamp,
  updatedAt: timestamp
} as Actor;

const entry = {
  id: "bedroll",
  type: "item",
  name: "Bedroll",
  summary: "A portable bedroll.",
  data: { costGp: 1 },
  provenance: {
    sourceKind: "srd",
    sourceName: "Dungeons & Dragons System Reference Document",
    sourceVersion: "5.2.1",
    contentVersion: "5.2.1",
    systemId: "dnd-5e-srd",
    systemVersion: "5.2.1",
    rulesVersion: "SRD 5.2.1",
    license: { name: "CC BY 4.0", usage: "srd" }
  }
} satisfies CompendiumCatalogEntry;

describe("CompendiumPanel", () => {
  it("provides a stable exact-record focus target", () => {
    expect(compendiumEntryAnchorId("srd/longsword")).toBe("campaign-search-compendium-srd%2Flongsword");
  });
  it("renders a standalone, accessible system and actor selection surface", () => {
    const html = renderToStaticMarkup(
      <CompendiumPanel
        campaignId="campaign-1"
        systems={[{ id: "dnd-5e-srd", name: "D&D 5.5e SRD", version: "5.2.1", active: true }]}
        actors={[actor]}
        items={[]}
        canUpdateActor={() => true}
        onMutation={vi.fn()}
        onStatus={vi.fn()}
      />
    );

    expect(html).toContain('aria-label="Search"');
    expect(html).toContain("Search monsters, spells and items");
    expect(html).toContain("Everything");
    expect(html).toContain('role="status"');
  });

  it("knows when the chosen character already has an entry, and when theirs is older", () => {
    const currentItem = {
      id: "item-1",
      campaignId: "campaign-1",
      systemId: "dnd-5e-srd",
      actorId: actor.id,
      type: "item",
      name: "Bedroll",
      data: { compendiumId: entry.id, compendiumProvenance: entry.provenance },
      createdAt: timestamp,
      updatedAt: timestamp
    } as Item;
    expect(compendiumEntryUpdateState(actor, [currentItem], entry)).toBe("current");
    expect(compendiumEntryUpdateState(actor, [{ ...currentItem, data: { ...currentItem.data, compendiumProvenance: { ...entry.provenance, contentVersion: "5.2.0" } } }], entry)).toBe("outdated");
    expect(compendiumEntryUpdateState(actor, [{ ...currentItem, data: { compendiumId: entry.id } }], entry)).toBe("outdated");
    expect(compendiumEntryUpdateState(actor, [], entry)).toBe("none");
  });

  it("says what each choice does before anything changes", () => {
    expect(compendiumCatalogPath("campaign/one", "dnd 5e", " healing word ", "spell")).toBe(
      "/api/v1/campaigns/campaign%2Fone/systems/dnd%205e/compendium?q=healing+word&type=spell"
    );
    expect(conflictChoiceLabel("keep_existing", "import")).toBe("Keep what they have");
    expect(conflictChoiceLabel("merge_existing", "purchase")).toBe("Buy more");
    expect(conflictChoiceLabel("replace_existing", "purchase")).toBe("Buy a new one in its place");
    expect(conflictChoiceDetail(["keep_existing", "merge_existing"], "purchase")).toContain("adds to the same stack and charges the cost");
    expect(conflictChoiceDetail(["keep_existing", "replace_existing"], "purchase")).toContain("resets the quantity");

  });

  it("mounts a bounded result window even for very large catalogs", () => {
    const entries = Array.from({ length: 10_000 }, (_, index) => `entry-${index}`);
    const first = compendiumCatalogWindow(entries, 0);
    const middle = compendiumCatalogWindow(entries, 123);
    const last = compendiumCatalogWindow(entries, Number.MAX_SAFE_INTEGER);

    expect(first.items).toHaveLength(COMPENDIUM_CATALOG_WINDOW_SIZE);
    expect(middle.items).toHaveLength(COMPENDIUM_CATALOG_WINDOW_SIZE);
    expect(last.items.length).toBeLessThanOrEqual(COMPENDIUM_CATALOG_WINDOW_SIZE);
    expect(last.items.at(-1)).toBe("entry-9999");
  });
});
