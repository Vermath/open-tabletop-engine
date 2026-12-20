import { emptyState, makeArchive, type CampaignArchive, type ChatMessage, type RollableTable } from "@open-tabletop/core";
import type { TableDrawReceipt } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  appliedContentImportRecord, archiveForExportScope, archiveForImportScope, archiveReferenceProtection,
  archiveWithRegeneratedIds, mergeArchive, rollbackAppliedContentImportRecords,
} from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";

const campaignId = "camp_original";
const userId = "usr_owner";
const createdAt = "2026-01-01T00:00:00.000Z";
const stamps = { createdAt, updatedAt: "2026-01-02T00:00:00.000Z" };
const options = { version: "0.2.0", redaction: "portable" } as const;
const receipt: TableDrawReceipt = {
  tableId: "tbl_first", tableUpdatedAt: createdAt, entryIndex: 99, ticket: 1_000_000, ticketCount: 1_000_000,
};
const second = { ...receipt, entryIndex: 0, ticket: 1, ticketCount: 990_000 };

function fixture() {
  const state = emptyState();
  state.campaigns.push({ ...stamps, id: campaignId, ownerUserId: userId, name: "Archive", description: "", visibility: "private", defaultSystemId: "generic" });
  state.actors.push({ ...stamps, campaignId, id: "actor", systemId: "generic", name: "Private actor", type: "npc", data: {}, permissions: {} });
  state.items.push({ ...stamps, campaignId, id: "item", systemId: "generic", name: "Private item", type: "treasure", data: {} });
  state.journals.push({
    ...stamps, campaignId, id: "journal", title: "Secret", body: "Hidden", visibility: "gm_only",
    createdBy: userId, updatedBy: userId, visibleToActorIds: [], visibleToUserIds: [], tags: [],
  });
  const table: RollableTable = {
    ...stamps, campaignId, id: receipt.tableId, name: "actor", category: "loot", visibility: "public",
    entries: [
      { text: "item", weight: 1, link: { kind: "actor", id: "actor" } },
      { text: "actor", weight: 2, link: { kind: "item", id: "item" } },
      { text: "journal", weight: 3, link: { kind: "journal", id: "journal" } },
      { text: "Missing", weight: 1, link: { kind: "actor", id: "missing" } },
      { text: "Wrong kind", weight: 1, link: { kind: "actor", id: "item" } },
    ],
  };
  state.rollableTables.push(table, { ...table, id: "tbl_other", entries: [{ text: "Clue", weight: 1 }] });
  const legacy: ChatMessage = {
    ...stamps, id: "legacy", campaignId, userId, type: "system", visibility: "public", recipientUserIds: [],
    rollableTableId: table.id, body: "actor",
  };
  const deleted = { ...receipt, tableId: "tbl_deleted" };
  state.chat.push(
    legacy,
    { ...legacy, id: "mix", tableDraws: [receipt, { ...receipt, tableId: "tbl_other" }, deleted] },
    { ...legacy, id: "unique", tableDraws: [receipt, second] },
    { ...legacy, id: "private", visibility: "gm_only", rollableTableId: deleted.tableId, tableDraws: [deleted] },
  );
  return makeArchive(state, campaignId);
}

const validate = (archive: unknown) => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
const references = (archive: CampaignArchive, state = emptyState()) => archiveReferenceProtection(state, archive, {
  requireResolvedReferences: true, hasSystemRuntimeCapability: () => false,
  normalizedEncounterThreatSelections: () => ({ ok: true, value: [] }),
});
const links = (archive: CampaignArchive) => archive.data.rollableTables[0]!.entries.map((entry) => entry.link);

describe("rollable table archives", () => {
  it("retains the tables in mixed results without pulling the private targets of optional links into chat exports", () => {
    const source = fixture();
    const selected = archiveForExportScope(source, { ...options, scope: "selected_collections", collections: ["chat"] });
    if (!selected.ok) throw new Error(selected.error);
    expect(selected.archive.data).toMatchObject({ actors: [], items: [], journals: [] });
    expect(selected.archive.data.rollableTables.map(({ id }) => id)).toEqual(["tbl_first", "tbl_other"]);
    expect(links(selected.archive).every((link) => link === undefined)).toBe(true);
    expect(selected.archive.data.chat).toEqual(source.data.chat);
    expect(validate(selected.archive)).toMatchObject({ ok: true });
    expect(references(selected.archive)).toMatchObject({ ok: true });
    const partial = archiveForImportScope(source, "selected_collections", ["rollableTables", "journals"]);
    expect(links(partial)).toEqual([undefined, undefined, { kind: "journal", id: "journal" }, undefined, undefined]);
    expect(links(source).every(Boolean)).toBe(true);
    source.data.rollableTables[1]!.campaignId = "camp_other";
    const foreign = archiveForExportScope(source, { ...options, scope: "selected_collections", collections: ["chat"] });
    if (!foreign.ok) throw new Error(foreign.error);
    expect(foreign.archive.data.rollableTables.map(({ id }) => id)).toEqual(["tbl_first"]);
    expect(foreign.archive.data.chat).toEqual(source.data.chat);
  });

  it("drops absent, cross-campaign and wrong-kind shortcuts without modifying the table or its result text", () => {
    const source = fixture();
    source.data.actors[0]!.campaignId = "camp_other";
    const exported = archiveForExportScope(source, { ...options, scope: "campaign" });
    if (!exported.ok) throw new Error(exported.error);
    const expected = [undefined, { kind: "item", id: "item" }, { kind: "journal", id: "journal" }, undefined, undefined];
    expect(links(exported.archive)).toEqual(expected);
    expect(links(archiveForImportScope(source, "all", []))).toEqual(expected);
    expect(links(source).every(Boolean)).toBe(true);
  });

  it("copies real references, keeps ID-shaped prose and preserves deleted or superseded results without inventing tables", () => {
    const source = fixture();
    const copy = archiveWithRegeneratedIds(source, { userId, organizationId: "org_copy", independent: true });
    expect(validate(copy)).toMatchObject({ ok: true });
    expect(references(copy)).toMatchObject({ ok: true });
    const restored = emptyState();
    mergeArchive(restored, copy);
    expect(restored.rollableTables).toHaveLength(2);
    const first = restored.rollableTables[0]!;
    expect(first.id).not.toBe(receipt.tableId);
    expect(first.name).toBe("actor");
    expect(first.entries.map(({ text }) => text)).toEqual(["item", "actor", "journal", "Missing", "Wrong kind"]);
    expect(links(copy)).toEqual([
      { kind: "actor", id: restored.actors[0]!.id }, { kind: "item", id: restored.items[0]!.id },
      { kind: "journal", id: restored.journals[0]!.id }, undefined, undefined,
    ]);
    const [legacy, mix, unique, historical] = restored.chat;
    expect(legacy!.tableDraws).toBeUndefined();
    expect(legacy!.rollableTableId).toBe(first.id);
    expect(restored.chat.every(({ body }) => body === "actor")).toBe(true);
    const missingId = historical!.rollableTableId;
    expect(missingId).toMatch(/^tbl_/);
    expect(missingId).not.toBe("tbl_deleted");
    expect(restored.rollableTables.some(({ id }) => id === missingId)).toBe(false);
    expect(historical!.tableDraws).toEqual([{ ...receipt, tableId: missingId }]);
    expect(mix!.tableDraws).toEqual([first.id, restored.rollableTables[1]!.id, missingId].map((tableId) => ({ ...receipt, tableId })));
    expect(unique!.tableDraws).toEqual([receipt, second].map((draw) => ({ ...draw, tableId: first.id })));
    expect(source.data.chat[1]!.tableDraws![0]).toEqual(receipt);
  });

  it("rejects collisions with another campaign for both shortcuts and secondary tables", () => {
    const archive = archiveForImportScope(fixture(), "all", []);
    const state = emptyState();
    state.actors.push({ ...archive.data.actors[0]!, campaignId: "other" });
    expect(references(archive, state)).toMatchObject({ ok: false, error: expect.stringContaining("actors record actor in campaign other") });
    state.actors = [];
    state.rollableTables.push({ ...archive.data.rollableTables[1]!, campaignId: "other" });
    expect(references(archive, state)).toMatchObject({ ok: false, error: expect.stringContaining("rollableTables record tbl_other in campaign other") });
  });

  it("protects a secondary table on content rollback, even when no result used it as the primary table", () => {
    const { data } = fixture();
    const record = appliedContentImportRecord("rollableTables", "imported", data.rollableTables[1]!);
    expect(rollbackAppliedContentImportRecords(data, campaignId, [record])).toMatchObject({
      ok: false, conflicts: [{ reason: "dependent_reference", dependencies: [{ collection: "chat", id: "mix", field: "tableDraws.tableId" }] }],
    });
    expect(data.rollableTables).toHaveLength(2);
    data.chat = data.chat.filter(({ id }) => id !== "mix");
    expect(rollbackAppliedContentImportRecords(data, campaignId, [record])).toMatchObject({ ok: true, removed: [record] });
    expect(data.rollableTables.map(({ id }) => id)).toEqual([receipt.tableId]);
  });

  it("requires typed link identifiers without embedded target data", () => {
    const source = fixture();
    const entry = source.data.rollableTables[0]!.entries[0]!;
    for (const link of [null, { kind: "scene", id: "other" }, { kind: "journal", id: "" }, { kind: "item", id: "item", name: "Hidden" }]) {
      Object.assign(entry, { link });
      expect(validate(source)).toMatchObject({ ok: false, error: expect.stringContaining("entries") });
    }
  });

  it("rejects malformed, inconsistent or non-system receipts instead of trusting a future lookup", () => {
    const source = fixture();
    const valid = source.data.chat[2]!;
    const rejects = (fields: Record<string, unknown>) => {
      const input = { ...source, data: { ...source.data, chat: [{ ...valid, ...fields }] } };
      expect(validate(input), JSON.stringify(fields)).toMatchObject({ ok: false, error: expect.stringContaining("draw receipts") });
    };
    for (const field of [
      { tableId: "" }, { tableId: "different" }, { tableUpdatedAt: "invalid" }, { ticket: 0 }, { ticket: 1.5 },
      { ticketCount: 999_999 }, { ticketCount: 1_000_001 }, { entryIndex: -1 }, { entryIndex: 100 }, { entryIndex: 2.5 },
      { link: { kind: "actor", id: "actor" } }, { text: "Private" },
    ]) rejects({ tableDraws: [{ ...receipt, ...field }] });
    for (const tableDraws of [
      null, [], [receipt, null], [receipt, { ...second, entryIndex: receipt.entryIndex }],
      [receipt, { ...second, ticketCount: receipt.ticketCount }], [receipt, { ...second, tableUpdatedAt: stamps.updatedAt }],
      [receipt, second, { ...receipt, tableId: "other" }],
      [receipt, ...["b", "c", "d"].map((tableId) => ({ ...receipt, tableId }))],
      Array.from({ length: 7 }, (_, i) => ({ ...second, entryIndex: i, ticketCount: 7 - i })),
    ]) rejects({ tableDraws });
    for (const fields of [{ type: "plain" }, { visibility: "whisper" }, { recipientUserIds: ["user"] }, { rollId: "roll" }, { cardDeckId: "deck" }]) rejects(fields);
  });
});
