import type { Actor, ChatMessage, Item, JournalEntry, RollableTable } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { ChatMessageItem } from "./chat-rail.js";
import { localDraftKey, writeLocalDraft } from "./local-draft-storage.js";
import { drawDetails } from "./rollable-draw-details.js";
import { filterTableTargets, ResultLinkPicker } from "./rollable-result-link.js";
import Editor, { validTableDraft } from "./rollable-table-editor.js";
import { tableLinkIndex, validResultLink } from "./rollable-table-links.js";
import { exportTablePreset, parseTablePreset } from "./rollable-table-preset.js";

const at = "2026-12-18T18:00:00.000Z";
const scope = { campaignId: "vault", createdAt: at, updatedAt: at };
const player: CampaignMemberInfo = {
  ...scope, id: "seat", userId: "aria", user: { id: "aria", displayName: "Aria" }, role: "player", active: true,
  permissions: ["campaign.read", "chat.read", "actor.read", "journal.read", "dice.roll"],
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
const ticket = { tableId: table.id, tableUpdatedAt: at, entryIndex: 0, ticket: 1, ticketCount: 1 };
const message: ChatMessage = {
  ...scope, id: "message", userId: "other", body: "An old outcome", type: "system", recipientUserIds: [],
  visibility: "public", rollableTableId: table.id, tableDraws: [ticket],
};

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

it("reopens a local draft, keeps existing links editable and blocks saving a missing target", () => {
  const { name, visibility, category, entries } = table;
  const input = { name, visibility, category, entries };
  expect(validTableDraft(input)).toBe(true);
  for (const link of [null, { kind: "journal", id: "" }, { ...entries[0]!.link, title: "A secret" }]) {
    expect(validTableDraft({ ...input, entries: [{ ...entries[0], link }] })).toBe(false);
  }
  const key = localDraftKey("table", scope.campaignId, gm.userId, gm.id, gm.role, at);
  const storage = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  } });
  const render = (journals: JournalEntry[], saved?: RollableTable) => renderToStaticMarkup(
    <Editor active readOnly={false} busy={false} changed={false} close={vi.fn()} save={vi.fn()} error=""
      links={tableLinkIndex(gm, [], { ...source, journals })} source={saved} draftKey={key} />,
  );
  try {
    expect(writeLocalDraft(key, input)).toBe(true);
    expect(render([journal])).toContain("Draft restored from this device");
    expect(render([journal], table)).toContain("Journal · The road");
    const updated = render([{ ...journal, title: "The ridge" }]);
    expect(updated).toContain("Journal · The ridge");
    expect(updated).not.toContain("The road");
    expect(updated).not.toMatch(/<button type="submit"[^>]*disabled/);
    const gone = render([]);
    expect(gone).toContain("Remove link for result 1");
    expect(gone).toContain("Change or remove the unavailable link on result 1");
    expect(gone).toMatch(/<button type="submit"[^>]*disabled/);
    expect(gone).not.toMatch(/The road|The ridge/);
    expect([...storage.values()].join("")).not.toMatch(/The road|The ridge|Look to the east/);
    for (const format of ["csv", "tsv"] as const) {
      const file = exportTablePreset(entries, format);
      expect(file).not.toMatch(/journal|road|link/);
      expect(parseTablePreset(file)).toEqual([{ text: "East", weight: 1 }]);
    }
  } finally { vi.unstubAllGlobals(); }
});

it("offers a compact searchable selector for one result without putting record bodies in the editor", () => {
  const picker = renderToStaticMarkup(<ResultLinkPicker row={2} links={tableLinkIndex(gm, [actor], source)}
    expanded toggle={vi.fn()} choose={vi.fn()} />);
  expect(picker).toContain("Find a record for result 2");
  expect(picker).toContain("Record for result 2");
  for (const label of ["Journal · The road", "Item · Brass key", "Character · Rose"]) expect(picker).toContain(label);
  expect(picker).not.toMatch(/Opens a gate|Look to the east|Blackmail/);
});

it("finds composed and decomposed names while preserving the original label, link and preview", () => {
  const title = "Le cafe\u0301";
  const body = "تحت الجسر";
  const links = tableLinkIndex(player, [], { ...source, journals: [{ ...journal, title, body }] })!;
  expect(filterTableTargets(links.choices(), " CAFÉ ")).toEqual([
    { label: "Journal · " + title, link: { kind: "journal", id: journal.id }, description: body },
  ]);
  expect(filterTableTargets(links.choices(), "cafe")).toEqual([]);
  expect(filterTableTargets(links.choices(), "   ")).toBe(links.choices());
});

it("resolves only authorized references from the exact revision and hides stale names", () => {
  const links = tableLinkIndex(player, [], source)!;
  expect(drawDetails(message, links)[0]?.target?.description).toBe(journal.body);
  const formerPlayer = tableLinkIndex({ ...player, permissions: ["campaign.read", "chat.read", "journal.read"] }, [], source);
  expect(drawDetails(message, formerPlayer)).toEqual([{ draw: ticket }]);
  for (const stale of [
    { ...source, rollableTables: [] },
    { ...source, rollableTables: [{ ...table, updatedAt: "later" }] },
    { ...source, rollableTables: [{ ...table, visibility: "gm_only" as const }] },
    { ...source, rollableTables: [{ ...table, entries: [{ text: "East", weight: 1 }] }] },
    { ...source, journals: [] },
    { ...source, journals: [{ ...journal, visibility: "gm_only" as const }] },
    { ...source, journals: [{ ...journal, campaignId: "elsewhere" }] },
  ]) expect(drawDetails(message, tableLinkIndex(player, [], stale))).toEqual([{ draw: ticket }]);
  const secret = { ...journal, visibility: "gm_only" as const };
  expect(drawDetails(message, tableLinkIndex(gm, [], { ...source, journals: [secret] }))[0]?.target?.label).toBe("Journal · The road");
  expect(drawDetails({ ...message, campaignId: "other" }, links)[0]?.target).toBeUndefined();
  expect(drawDetails({ ...message, tableDraws: [{ ...ticket, entryIndex: 1 }] }, links)[0]?.target).toBeUndefined();
});

it("uses original row positions in shrinking Unique pools, even for canonically equal text with different links", () => {
  const weighted: RollableTable = { ...table, entries: [
    { text: "Hélix", weight: 12, link: { kind: "journal", id: journal.id } },
    { text: "Rose", weight: 1, link: { kind: "actor", id: actor.id } },
    { text: " He\u0301lix ", weight: 7, link: { kind: "item", id: item.id } },
  ] };
  const links = tableLinkIndex(player, [actor], { ...source, rollableTables: [weighted] });
  const first = { ...ticket, entryIndex: 2, ticket: 14, ticketCount: 20 };
  const second = { ...ticket, entryIndex: 1 };
  const resolve = (index: number) => drawDetails({ ...message, tableDraws: [{ ...first, entryIndex: index }, second] }, links);
  expect(resolve(2).map(pick => pick.target?.label)).toEqual(["Item · Brass key", "Character · Rose"]);
  expect(resolve(0).map(pick => pick.target)).toEqual([undefined, undefined]);
});

it("leaves unrelated Mix links available when one companion revision changes", () => {
  const last: RollableTable = { ...table, id: "last", entries: [{ text: "Loot", weight: 1, link: { kind: "item", id: item.id } }] };
  const links = tableLinkIndex(player, [], { ...source, rollableTables: [last, table, { ...table, id: "middle", updatedAt: "later" }] });
  const mix = { ...message, tableDraws: [ticket, { ...ticket, tableId: "middle" }, { ...ticket, tableId: "last" }] };
  expect(drawDetails(mix, links).map(pick => pick.target?.description)).toEqual([journal.body, undefined, "Opens a gate."]);
});

it("keeps plain history legible and defers resolving any record until the reader opens Draw details", () => {
  const index = tableLinkIndex(player, [], source)!;
  const lookup = vi.spyOn(index, "table");
  const render = (row: ChatMessage) => renderToStaticMarkup(<ChatMessageItem memberNames={new Map()} message={row}
    tableLinks={index} campaignId={row.campaignId} />);
  const current = render(message);
  expect(current).toContain("Draw details");
  expect(current).not.toMatch(/The road|Look to the east/);
  expect(lookup).not.toHaveBeenCalled();
  for (const tableDraws of [undefined, [], [{ ...ticket, tableId: "other" }], [{ ...ticket, ticket: 0 }],
    [{ ...ticket, ticket: 2 }], [{ ...ticket, entryIndex: -1 }]]) {
    const old = render({ ...message, tableDraws });
    expect(old).toContain(message.body);
    expect(old).not.toContain("Draw details");
  }
});
