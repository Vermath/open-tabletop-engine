import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Actor, DeclarativeActorSheet, Item } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { CharacterTools } from "./character-tools.js";
import { CharacterPrintSheet } from "./character-print-sheet.js";
import { CharacterTimeline } from "./character-workspace.js";

const at = "2026-12-18T00:00:00.000Z";
const actor: Actor = {
  id: "private-actor-id", name: "Fern", type: "character", campaignId: "camp_one", systemId: "dnd-5e-srd",
  ownerUserId: "private-owner", createdAt: at, updatedAt: at, permissions: {},
  data: {
    classes: [{ className: "Rogue", level: 2 }, { className: "Wizard", level: 1 }],
    hitDicePools: [{ className: "Rogue", size: "d8", current: 1, max: 2 }, { className: "Wizard", size: "d6", current: 1, max: 1 }],
    hp: { current: 0, max: 19 }, spellSlots: { level1: { current: 1, max: 2 } },
    dnd5eCharacterCreation: { private: "private-options" }, notes: "private-notes",
  },
};
const player: CampaignMemberInfo = {
  id: "mem_1", userId: "private-owner", user: { id: "private-owner", displayName: "Fern" },
  campaignId: actor.campaignId, createdAt: at, updatedAt: at, active: true, role: "player", permissions: ["actor.read"],
};
const item = (id: string, name: string, data: Item["data"], type = "gear"): Item => ({
  id, name, type, campaignId: actor.campaignId, actorId: actor.id, systemId: actor.systemId, createdAt: at, updatedAt: at, data,
});

describe("character tools", () => {
  it("requires an active, private sheet and a separate create grant", () => {
    const render = (seat: CampaignMemberInfo, record = actor) => renderToStaticMarkup(
      <CharacterTools actor={record} seat={seat} sheet={{}} items={[]} onCharacterChange={async () => {}} />,
    );
    expect(render(player)).toContain("Level history");
    expect(render(player)).toContain("Print character");
    expect(render(player)).not.toContain("Duplicate");
    expect(render({ ...player, permissions: ["actor.read", "actor.create"] })).toContain("Duplicate");
    expect(render({ ...player, active: false })).toBe("");
    expect(render({ ...player, campaignId: "camp_two" })).toBe("");
    expect(render(player, { ...actor, ownerUserId: "other" })).toBe("");
    expect(render({ ...player, permissions: ["actor.read", "actor.readPrivate"] }, { ...actor, redacted: true } as Actor)).toBe("");
  });

  it("prints only playable values, all class pools and server rolls, including failure and zero quantities", () => {
    const items = [
      item("private-pack", "Quiver", {}),
      item("private-arrows", "Bolts", { dnd5eInventory: { parentItemId: "private-pack", quantity: 0, ammunitionSpent: 3 } }),
      item("private-spell", "Light", { level: 0, prepared: true, notes: "private-spell-notes" }, "spell"),
      { ...item("private-other", "Other player", {}), actorId: "other" },
      { ...item("private-wrong", "Other campaign", {}), campaignId: "camp_two" },
    ];
    const html = renderToStaticMarkup(<CharacterPrintSheet actor={actor} items={items}
      sheet={{ quickRolls: [
        { id: "save-dexterity", label: "Dexterity", formula: "1d20+3" },
        { id: "strike", label: "Strike", formula: "1d20+4", metadata: { sourceItemId: "private-id" } },
      ] }}
      stats={{
        abilities: [{ key: "dexterity", label: "Dexterity", score: 16, save: { rollId: "save-dexterity", formula: "1d20+3", automaticFailure: true } }],
        skills: [], passives: [], deathSave: { rollId: "death-save", formula: "1d20", successes: 1, failures: 2 },
      }} />);
    for (const line of ["Rogue 2 / Wizard 1", "0 / 19", "Rogue d8 · 1 / 2", "Wizard d6 · 1 / 1", "Level 1 · 1 / 2",
      "Bolts × 0", "In Quiver", "Cantrip · prepared", "Successes 1 / 3 · Failures 2 / 3", "Auto fail", "Strike", "1d20+4"]) {
      expect(html).toContain(line);
    }
    expect(html).not.toMatch(/Other player|Other campaign|private-|ammunitionSpent|1d20\+3/);
  });

  it("prints declarative fields and roll costs using labels without hidden fields or raw data", () => {
    const sheet = {
      kind: "declarative-v1", fields: [
        { label: "Torchlight", present: true, value: 0 },
        { label: "Open door", present: true, value: false },
        { label: "private-hidden", present: false, value: "private-value" },
      ],
      quickRolls: [{ label: "Glimmer", formula: "2d6", cost: { amount: 1 }, available: false }],
    } as DeclarativeActorSheet;
    const html = renderToStaticMarkup(<CharacterPrintSheet actor={actor} items={[]} sheet={sheet} />);
    expect(html).toContain("Torchlight");
    expect(html).toContain("false");
    expect(html).toContain("2d6 · Cost 1 · Unavailable");
    expect(html).not.toMatch(/private-|Rogue|Wizard/);
  });

  it("only offers undo for the newest eligible entry, explains history bounds and archived status", () => {
    const entry = {
      id: "step-2", title: "Wizard 1", choices: ["Fixed HP"],
      changes: [{ label: "Classes", before: "Rogue 2", after: "Rogue 2 / Wizard 1" }],
      addedSpells: ["Light"], updatedSpells: ["Shield"], recordedAt: at,
    };
    const history = { actorId: actor.id, entries: [entry, { ...entry, id: "step-1", fromArchive: true }], olderCount: 2 };
    const render = (entryId: string) => renderToStaticMarkup(<CharacterTimeline
      history={{ ...history, undo: { entryId, expectedUpdatedAt: at } }} onUndo={() => {}} />);
    const html = render(entry.id);
    for (const line of ["Undo last advancement", "Fixed HP", "Rogue 2 / Wizard 1", "Light", "Shield", "From a campaign archive", "2 older entries"]) {
      expect(html).toContain(line);
    }
    expect(render("step-1")).not.toContain("Undo last");
    const readOnly = renderToStaticMarkup(<CharacterTimeline history={{ ...history, undoUnavailable: "Only a GM" }} />);
    expect(readOnly).toContain("Only a GM");
    expect(readOnly).not.toContain("Undo last");
  });
});
