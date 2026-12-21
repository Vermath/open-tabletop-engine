import type { Actor, Dnd5eSrdSpellPreparationMutationResult, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdCompendiumEntry, dnd5eSrdSheet } from "../../../../packages/system-sdk/src/index.js";
import { actorSpellPools } from "../actor-action-resources.js";
import { DndSpellPreparationPanel, initialPreparedSpellIds, spellItemRevisionMap } from "../dnd-spell-preparation-panel.js";
import { mergePreparedSpells } from "../use-actor-records.js";
import { bookSpells, matchesSpell } from "./actions.js";
import Spellbook from "./dialog.js";
import { SpellbookLauncher } from "./launcher.js";
import { ClassCapacity } from "./prepare.js";
import { classOptions } from "./spells.js";

const now = "2026-12-20T21:00:00.000Z";
const next = "2026-12-20T21:00:01.000Z";
const record = { campaignId: "campaign", systemId: "dnd-5e-srd", createdAt: now, updatedAt: now };
const actor: Actor = {
  ...record, id: "hero", type: "character", name: "Wren", permissions: {},
  data: { class: "Cleric", level: 3, attributes: { wisdom: 16 },
    spellSlots: { level1: { current: 2, max: 4 }, level2: { current: 2, max: 2 } } }
};
const catalog = ["guiding-bolt", "healing-word", "sacred-flame", "detect-magic", "bless", "alarm", "revivify"].map((id) =>
  dnd5eSrdCompendiumEntry(id)!);
function spell(id: string, data: Record<string, unknown> = {}): Item {
  const entry = dnd5eSrdCompendiumEntry(id)!;
  return { ...record, type: "spell", actorId: actor.id, id: "itm-" + id, name: entry.name,
    data: { ...entry.data, prepared: true, compendiumId: id, preparedForClass: "Cleric", ...data } };
}
const healing = spell("healing-word");
const bless = spell("bless", { prepared: false });
const bolt = spell("guiding-bolt");
const items = [healing, bless];
const sheet = dnd5eSrdSheet(actor, items);
const cleric = sheet.spellClasses![0]!;
const props = { actor, spells: items, classes: sheet.spellClasses, quickRolls: sheet.quickRolls, catalog,
  consume: true, targetActorId: actor.id, onRetry: vi.fn(), onAction: vi.fn() };

describe("private spellbook", () => {
  it("uses the actual sheet to present casting ability, save, spell summary, base dice and optional upcast", () => {
    const launcher = renderToStaticMarkup(<SpellbookLauncher {...props} />);
    expect(launcher).toContain("4/6 slots");
    expect(launcher).not.toContain("Healing Word");
    const markup = renderToStaticMarkup(<Spellbook {...props} spells={[healing]} pools={actorSpellPools(actor)} onClose={vi.fn()} />);
    for (const label of ["Wisdom", "Attack +5", "Save DC 13", "Healing Word", "Healing", "Preview in Actions",
      "+2d4 per slot level above 1", "Level 2 slot · upcast", "2/4 now · 1 after use", "60 ft"]) {
      expect(markup).toContain(label);
    }
    expect(markup).not.toContain("Apply prepared spells");
    expect(props.onAction).not.toHaveBeenCalled();
  });

  it("never suggests another actor's cast, a stale source, a future grant or an unprepared nonritual", () => {
    const items = [bolt, { ...healing, actorId: "wrong" }, { ...healing, campaignId: "other" }, bless,
      spell("revivify", { minimumCharacterLevel: 5 })];
    const rolls = dnd5eSrdSheet(actor, items).quickRolls;
    const rows = bookSpells(actor, items, rolls);
    expect(rows.map((entry) => entry.item.name)).toEqual(["Bless", "Guiding Bolt", "Revivify"]);
    expect(rows.map((entry) => entry.actions.map((option) => option.label))).toEqual([[], ["Attack", "Damage"], []]);
    expect(rows[2]?.status).toContain("level 5");
    expect(rows.filter((row) => matchesSpell(row, "Unprepared", "bless"))).toHaveLength(1);
    expect(rows.filter((row) => matchesSpell(row, "Prepared", "radiant"))).toHaveLength(1);
    expect(rows.filter((row) => matchesSpell(row, "Concentration", "cleric"))).toHaveLength(1);
    const other = rolls.map((roll) => ({ ...roll, metadata: { ...roll.metadata, sourceItemId: "wrong" } }));
    expect(bookSpells(actor, [bolt], other)[0]?.actions).toHaveLength(0);
  });

  it("keeps the unprepared Wizard ritual visible with no slot requirement", () => {
    const wizard = { ...actor, data: { ...actor.data, class: "Wizard", spellcasting: { spellbookSpells: ["alarm"] } } };
    const alarm = spell("alarm", { prepared: false, inSpellbook: true, preparedForClass: "Wizard",
      spellSources: [{ kind: "class", className: "Wizard" }] });
    const quick = dnd5eSrdSheet(wizard, [alarm]);
    const row = bookSpells(wizard, [alarm], quick.quickRolls)[0]!;
    expect(matchesSpell(row, "Rituals", "alarm")).toBe(true);
    expect(row.status).toBe("Ritual only");
    const markup = renderToStaticMarkup(<Spellbook {...props} actor={wizard} spells={[alarm]} classes={quick.spellClasses}
      quickRolls={quick.quickRolls} pools={actorSpellPools(wizard)} onClose={vi.fn()} />);
    expect(markup).toContain("10 minutes");
    expect(markup).toContain("Spellbook ritual · no slot");
    expect(markup).not.toContain("Spell slot or feature");
  });

  it("counts Pact Magic exactly once for single and multiclass casters", () => {
    const spellSlots = { level2: { current: 1, max: 2 } };
    const pact = { current: 1, max: 2, level: 2, pact: true };
    expect(actorSpellPools({ ...actor, data: { class: "Warlock", level: 4, spellSlots } })).toEqual([pact]);
    expect(actorSpellPools({ ...actor, data: { classes: [{ className: "Cleric", level: 1 }, { className: "Warlock", level: 4 }],
      spellSlots: { level1: { current: 0, max: 2 } }, pactSlots: spellSlots } })).toEqual([
      { current: 0, max: 2, level: 1, pact: false }, pact
    ]);
  });

  it("only offers new legal spell levels without conflating a separate class grant", () => {
    const extra = [
      { ...catalog[0]!, id: "campaign-item:custom" },
      { ...catalog[0]!, id: "invalid-type", type: "feat" },
      { ...catalog[0]!, id: "invalid-level", data: { classes: ["cleric"], level: 1.3 } }
    ];
    const wizardCopy = spell("detect-magic", { preparedForClass: "Wizard" });
    const entries = classOptions(actor, [...catalog, ...extra], [...items, wizardCopy], cleric);
    expect(entries.map((entry) => entry.name)).toEqual(["Detect Magic", "Guiding Bolt"]);
    expect(classOptions(actor, catalog, items, { ...cleric, canChooseClassSpells: false })).toEqual([]);
    expect(classOptions(actor, catalog, items, { ...cleric, timing: "class-level" })).toEqual([]);
    expect(classOptions(actor, catalog, [...items, bolt], cleric).map((entry) => entry.name)).toEqual(["Detect Magic"]);
  });

  it("offers a separate class preparation only when an origin spell uses another ability", () => {
    const available = (spellcastingAbility: string) => classOptions(actor, catalog, [
      spell("guiding-bolt", { preparedForClass: undefined, originFeatSpell: true, spellcastingAbility, alwaysPrepared: true }),
    ], cleric).map((entry) => entry.id);
    expect(available("charisma")).toContain("guiding-bolt");
    expect(available("wisdom")).not.toContain("guiding-bolt");
  });

  it("guides the GM on older combined grants without showing an alternate source as a second payment option", () => {
    const old = spell("ray-of-sickness", { preparedForClass: undefined, speciesSpell: true, originFeatSpell: true,
      originFeat: "Magic Initiate", freeCastResource: "backgroundMagicInitiate", freeCastResourceLabel: "Magic Initiate",
      speciesSpellResource: "tieflingLegacyLevel3", speciesSpellResourceLabel: "Replacement cost", spellcastingAbility: "wisdom" });
    const quick = dnd5eSrdSheet(actor, [old]);
    const markup = renderToStaticMarkup(<Spellbook {...props} spells={quick.spells} quickRolls={quick.quickRolls}
      pools={actorSpellPools(actor)} onClose={vi.fn()} />);
    expect(markup).toContain("Ask the GM to resolve a separate lineage cast");
    expect(markup).toContain("Magic Initiate · no slot");
    expect(markup).not.toContain("Replacement cost");
  });

  it("shows class timing and exclusion rules, with an editable list only for the authorized editor", () => {
    const cantrip = spell("sacred-flame", { cantrip: false });
    const items = [healing, cantrip, { ...bolt, campaignId: "other" }];
    expect(initialPreparedSpellIds(actor, items)).toEqual([healing.id]);
    expect(spellItemRevisionMap(actor, items)).toEqual({ [healing.id]: now, [cantrip.id]: now });
    const options = { actor, items, campaignId: actor.campaignId, canUpdateActor: true, catalog, classes: [cleric], onApplied: vi.fn() };
    const markup = renderToStaticMarkup(<DndSpellPreparationPanel {...options} />);
    expect(markup).toContain("1 / " + cleric.capacity + " selected");
    expect(markup).toContain("Browse Cleric spells");
    expect(markup).not.toContain("Guiding Bolt");
    const read = renderToStaticMarkup(<DndSpellPreparationPanel {...options} canUpdateActor={false} />);
    expect(read).not.toContain("Browse Cleric spells");
    const over = renderToStaticMarkup(<ClassCapacity classes={[{ ...cleric, capacity: 1 }]} selected={[healing]}
      additions={[{ name: bolt.name, compendiumEntryId: "guiding-bolt", className: "Cleric" }]} />);
    expect(over).toContain("Uncheck 1 to fit the Cleric limit.");
  });

  it("merges only reviewed new grants while retaining newer revisions and deletions", () => {
    const updated = { ...actor, updatedAt: next };
    const latest = { ...healing, updatedAt: "2026-12-20T21:00:02.000Z" };
    const current = { actors: [actor], items: [latest] };
    const receipt: Dnd5eSrdSpellPreparationMutationResult = {
      actor: updated, items: [healing, bless, bolt], applied: true,
      plan: { actorId: actor.id, status: "ready", timing: "long-rest", selectedSpellIds: [bolt.id],
        alwaysPreparedSpellIds: [], eligibleSpellIds: [], warnings: [], blockers: [], changes: [
          { itemId: bolt.id, name: bolt.name, compendiumEntryId: "guiding-bolt", fromPrepared: false, toPrepared: true,
            grant: { className: "Cleric", level: 1, contentVersion: "1" } }
        ] }
    };
    const result = mergePreparedSpells(current, receipt);
    expect(result.items).toEqual([latest, bolt]);
    expect(result.actors).toEqual([updated]);
    expect(mergePreparedSpells(result, receipt)).toBe(result);
    const absent = { ...current, actors: [] };
    expect(mergePreparedSpells(absent, receipt)).toBe(absent);
    const stale = { ...current, actors: [{ ...actor, updatedAt: latest.updatedAt }] };
    expect(mergePreparedSpells(stale, receipt)).toBe(stale);
  });
});
