import type { Actor, Item, JournalEntry, RollableTable } from "@open-tabletop/core";
import { expect, it } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { tableLinkIndex, validResultLink } from "./rollable-table-links.js";

const at = "2026-12-18T18:00:00.000Z";
const scope = { campaignId: "vault", createdAt: at, updatedAt: at };
const player: CampaignMemberInfo = {
  ...scope, id: "seat", userId: "aria", user: { id: "aria", displayName: "Aria" }, role: "player", active: true,
  permissions: ["campaign.read", "chat.read", "actor.read", "journal.read"],
};
const gm: CampaignMemberInfo = {
  ...player, role: "gm", permissions: [...player.permissions, "campaign.update", "actor.readPrivate", "journal.readSecret"],
};
const actor: Actor = {
  ...scope, id: "warden", systemId: "generic-fantasy", type: "npc", name: "Rose", permissions: {}, data: { secret: "Blackmail" },
};
const item: Item = {
  ...scope, id: "key", systemId: "generic-fantasy", type: "gear", name: "Brass key", data: { description: "Opens a gate." },
};
const journal: JournalEntry = {
  ...scope, id: "road", title: "The road", body: "Look to the east.", visibleToActorIds: [], visibleToUserIds: [],
  visibility: "public", tags: [], createdBy: "gm", updatedBy: "gm",
};
const table: RollableTable = {
  ...scope, id: "omen", name: "Omens", category: "rumor", visibility: "public",
  entries: [{ text: "East", weight: 1, link: { kind: "journal", id: journal.id } }],
};
const source = { items: [item], journals: [journal], rollableTables: [table] };

it("indexes only records from this seat and campaign, including public identities without private sheet fields", () => {
  const privateBag = { ...item, id: "private", name: "Private bag", actorId: actor.id };
  const secret = { ...journal, id: "secret", title: "Secret", visibility: "gm_only" as const };
  const byHero = { ...journal, id: "chosen", title: "Chosen", visibility: "specific_characters" as const, visibleToActorIds: [actor.id] };
  const elsewhere = { ...actor, campaignId: "other", name: "Foreign" };
  const redacted = { ...item, id: "redacted", redacted: true, name: "Removed" };
  const rows = { ...source, items: [item, privateBag, redacted, { ...item, ...elsewhere }], journals: [journal, secret, byHero] };
  const available = tableLinkIndex(player, [actor, elsewhere], rows)!.choices();
  expect(available.map(row => row.label)).toEqual(["Character · Rose", "Item · Brass key", "Journal · The road"]);
  expect(JSON.stringify(available)).not.toMatch(/Private bag|Foreign|Blackmail|Removed|Secret|Chosen/);
  expect(tableLinkIndex(gm, [actor], rows)!.choices()).toHaveLength(6);
  expect(tableLinkIndex(player, [{ ...actor, ownerUserId: player.userId }], rows)!.choices()).toHaveLength(5);
  expect(tableLinkIndex({ ...player, active: false }, [actor], rows)).toBeUndefined();
  expect(tableLinkIndex({ ...player, userId: "other" }, [actor], rows)).toBeUndefined();
  expect(tableLinkIndex({ ...player, permissions: ["campaign.read"] }, [actor], rows)!.choices()).toEqual([]);
});

it("accepts only structured references without material from a linked record", () => {
  expect(validResultLink({ kind: "actor", id: "a" })).toBe(true);
  for (const bad of [null, "link", {}, { kind: "user", id: "a" }, { kind: "journal", id: "  " },
    { kind: "actor", id: "a".repeat(257) }, { kind: "item", id: "a", name: "Protected" }]) {
    expect(validResultLink(bad)).toBe(false);
  }
});
