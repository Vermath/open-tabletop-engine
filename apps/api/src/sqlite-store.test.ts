import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  emptyState,
  normalizeEngineState,
  seedState,
  type Campaign,
  type EngineState,
  type MapAsset,
  type User,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreStateRevision, SqliteStateStore } from "./sqlite-store.js";
import { hashStableJson, stableJson } from "./stable-json.js";

interface WriteAuditRow {
  sequence: number;
  event: "insert" | "update" | "delete";
  collection: string;
  id: string;
  data: string | null;
  oldData: string | null;
}

interface EngineRecordTestRow {
  collection: string;
  id: string;
  data: string;
}

describe("SqliteStateStore", () => {
  let directory: string;
  let store: SqliteStateStore;
  let alphaCampaign: Campaign;
  let betaCampaign: Campaign;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "otte-sqlite-store-"));
    store = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    alphaCampaign = campaign("camp_alpha", "Alpha");
    betaCampaign = campaign("camp_beta", "Beta");
    store.state = stateWithCampaigns([alphaCampaign, betaCampaign]);
    store.save();
    store.flush();
    installWriteAudit(store);
  });

  afterEach(() => {
    vi.useRealTimers();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it("checks live access on every health poll but bounds integrity scans and refreshes after errors", () => {
    vi.useFakeTimers();
    const prepare = vi.spyOn(store.db, "prepare");
    const checks = () => prepare.mock.calls.filter(([sql]) => sql === "pragma quick_check(1)").length;
    for (let i = 0; i < 100; i++) expect(store.readiness()).toEqual({ ok: true });
    expect(checks()).toBe(1);
    expect(prepare.mock.calls.filter(([sql]) => sql.endsWith("engine_records limit 1"))).toHaveLength(100);
    vi.advanceTimersByTime(60_001);
    expect(store.readiness().ok).toBe(true);
    expect(checks()).toBe(2);
    prepare.mockImplementationOnce(() => { throw new Error("database offline"); });
    expect(store.readiness()).toEqual({ ok: false, reason: "sqlite_unavailable" });
    expect(store.readiness().ok).toBe(true);
    expect(checks()).toBe(3);
    prepare.mockRestore();
  });

  it("does not rewrite engine records when save is unchanged", () => {
    store.save();
    store.flush();

    expect(writeAudit(store)).toEqual([]);
    expect(engineRecords(store)).toEqual([
      {
        collection: "campaigns",
        id: "camp_alpha",
        data: JSON.stringify(alphaCampaign),
      },
      {
        collection: "campaigns",
        id: "camp_beta",
        data: JSON.stringify(betaCampaign),
      },
    ]);
  });

  it("keeps iterating extra string fields by code point for restore confirmations", () => {
    const versioned = { ...store.state, formatVersion: "v1.2 😀e\u0301" };
    const asRows = { ...versioned, formatVersion: [...versioned.formatVersion] };
    const expected = restoreStateRevision(asRows);
    store.replace(versioned);

    expect(store.storageOperations().restoreStateRevision).toBe(expected);
    expect(store.backupStateRevision()).toBe(expected);
  });

  it("keeps the original locale sort and the order of tied rows in restore confirmations", () => {
    const first = campaign("camp_É", "Campaign");
    const second = campaign("camp_E\u0301", "Campaign");
    expect(stableJson(first).localeCompare(stableJson(second))).toBe(0);
    const revisions = new Set<string>();
    for (const group of [[first, second], [second, first]]) {
      const state = stateWithCampaigns([betaCampaign, ...group, alphaCampaign]);
      const before = structuredClone(state);
      const { auditLogs: _auditLogs, ...expected } = normalizeEngineState(structuredClone(state));
      expected.campaigns.sort((a, b) => stableJson(a).localeCompare(stableJson(b)));
      const revision = restoreStateRevision(state);
      expect(revision).toBe(`sha256:${hashStableJson(expected)}`);
      expect(state).toEqual(before);
      revisions.add(revision);
    }
    expect(revisions.size).toBe(2);
  });

  it("extends an accepted prefix only after a successful commit, including after a duplicate or SQL failure", () => {
    const third = campaign("camp_third", "Third");
    const fourth = campaign("camp_fourth", "Fourth");
    store.state.campaigns.push(third, { ...alphaCampaign });
    store.save();
    expect(() => store.flush()).toThrow(/Duplicate engine record key/);
    store.state.campaigns.pop();
    store.state.campaigns.push(fourth);
    store.db.exec(`create trigger fail_suffix before insert on engine_records
      when new.id = 'camp_fourth' begin select raise(abort, 'suffix rejected'); end`);
    expect(() => store.flush()).toThrow(/suffix rejected/);
    expect(writeAudit(store)).toEqual([]);
    store.db.exec("drop trigger fail_suffix");
    store.flush();
    third.name = "After retry";
    store.save();
    store.flush();
    expect(writeAudit(store).map(({ event, id }) => [event, id])).toEqual([
      ["insert", third.id], ["insert", fourth.id], ["update", third.id],
    ]);
    store.close();
    store = new SqliteStateStore(join(directory, "state.sqlite"), { seedDemo: false });
    expect(store.state.campaigns.map(({ name }) => name)).toEqual(["Alpha", "Beta", "After retry", "Fourth"]);
  });

  it("restores the last committed database state and discards a pending mutation", () => {
    store.state.campaigns[0]!.name = "Uncommitted Alpha";
    store.save();

    store.restoreDurableState();
    store.flush();

    expect(store.state.campaigns[0]!.name).toBe("Alpha");
    expect(writeAudit(store)).toEqual([]);
  });

  it("updates only the changed engine record", () => {
    const updatedAlpha = {
      ...alphaCampaign,
      name: "Alpha Revised",
      updatedAt: "2026-06-11T00:01:00.000Z",
    };
    store.state.campaigns = [updatedAlpha, betaCampaign];

    store.save();
    store.flush();

    expect(writeAudit(store)).toEqual([
      {
        sequence: 1,
        event: "update",
        collection: "campaigns",
        id: "camp_alpha",
        data: JSON.stringify(updatedAlpha),
        oldData: JSON.stringify(alphaCampaign),
      },
    ]);
    expect(engineRecords(store)).toEqual([
      {
        collection: "campaigns",
        id: "camp_alpha",
        data: JSON.stringify(updatedAlpha),
      },
      {
        collection: "campaigns",
        id: "camp_beta",
        data: JSON.stringify(betaCampaign),
      },
    ]);
  });

  it("serializes and writes only a directly mutated record without re-reading persisted data", () => {
    const trackedAlpha = store.state.campaigns[0]!;
    const trackedBeta = store.state.campaigns[1]!;
    const originalUpdatedAt = trackedAlpha.updatedAt;
    const stringify = vi.spyOn(JSON, "stringify");
    const prepare = vi.spyOn(store.db, "prepare");

    trackedAlpha.name = "Alpha Direct Mutation";
    store.save();
    store.flush();

    expect(
      stringify.mock.calls.filter(([value]) => value === trackedAlpha),
    ).toHaveLength(1);
    expect(
      stringify.mock.calls.filter(([value]) => value === trackedBeta),
    ).toHaveLength(0);
    expect(
      prepare.mock.calls
        .map(([sql]) => sql.replace(/\s+/g, " ").trim().toLowerCase())
        .filter(
          (sql) =>
            sql.startsWith("select") && sql.includes("from engine_records"),
        ),
    ).toEqual([]);
    stringify.mockRestore();
    prepare.mockRestore();

    const writes = writeAudit(store);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      event: "update",
      collection: "campaigns",
      id: "camp_alpha",
    });
    expect(JSON.parse(writes[0]!.data!)).toMatchObject({
      name: "Alpha Direct Mutation",
      updatedAt: originalUpdatedAt,
    });
    expect(JSON.parse(writes[0]!.oldData!)).toMatchObject({
      name: "Alpha",
      updatedAt: originalUpdatedAt,
    });

    const reopened = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    try {
      expect(
        reopened.state.campaigns.find(
          (campaign) => campaign.id === "camp_alpha",
        ),
      ).toMatchObject({
        name: "Alpha Direct Mutation",
        updatedAt: originalUpdatedAt,
      });
    } finally {
      reopened.close();
    }
  });

  it("tracks nested edits, array shape changes, and newly added fields without rewriting other records", () => {
    const asset = mapAsset();
    store.state.assets.push(asset);
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");

    const trackedAsset = store.state.assets[0]!;
    const trackedAlpha = store.state.campaigns[0]!;
    const trackedBeta = store.state.campaigns[1]!;
    const stringify = vi.spyOn(JSON, "stringify");

    trackedAsset.storage!.key = "camp_alpha/recovery-map-revised.png";
    trackedAsset.renditions![0]!.width = 256;
    trackedAsset.renditions!.push({
      ...trackedAsset.renditions![0]!,
      kind: "optimized",
      storage: {
        ...trackedAsset.renditions![0]!.storage,
        key: "camp_alpha/recovery-map-preview.webp",
      },
    });
    (
      trackedAsset as MapAsset & { persistenceMetadata?: { verified: boolean } }
    ).persistenceMetadata = { verified: true };
    store.save();
    store.flush();

    expect(
      stringify.mock.calls.filter(([value]) => value === trackedAsset),
    ).toHaveLength(1);
    expect(
      stringify.mock.calls.filter(
        ([value]) => value === trackedAlpha || value === trackedBeta,
      ),
    ).toHaveLength(0);
    stringify.mockRestore();
    expect(
      writeAudit(store).map(({ event, collection, id }) => ({
        event,
        collection,
        id,
      })),
    ).toEqual([{ event: "update", collection: "assets", id: asset.id }]);

    const reopened = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    try {
      const persisted = reopened.state.assets[0] as MapAsset & {
        persistenceMetadata?: { verified: boolean };
      };
      expect(persisted.storage?.key).toBe(
        "camp_alpha/recovery-map-revised.png",
      );
      expect(persisted.renditions).toHaveLength(2);
      expect(persisted.renditions?.[0]?.width).toBe(256);
      expect(persisted.persistenceMetadata).toEqual({ verified: true });
    } finally {
      reopened.close();
    }
  });

  it("tracks a shared child only for records that still reference it", () => {
    const first = mapAsset();
    const shared = first.storage!;
    const second = { ...mapAsset(), id: "asset_second", storage: shared };
    store.state.assets.push(first, second);
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");

    shared.key = "camp_alpha/shared.png";
    store.save();
    store.flush();
    expect(writeAudit(store).map((row) => row.id)).toEqual([first.id, second.id]);

    first.storage = { ...shared, key: "camp_alpha/separate.png" };
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");

    const stringify = vi.spyOn(JSON, "stringify");
    try {
      shared.key = "camp_alpha/second.png";
      store.save();
      store.flush();
      expect(stringify.mock.calls.filter(([value]) => value === first)).toHaveLength(0);
      expect(stringify.mock.calls.filter(([value]) => value === second)).toHaveLength(1);
    } finally {
      stringify.mockRestore();
    }
    expect(writeAudit(store).map((row) => row.id)).toEqual([second.id]);
    store.restoreDurableState();
    expect(store.state.assets.map((asset) => asset.storage?.key)).toEqual([
      "camp_alpha/separate.png",
      "camp_alpha/second.png",
    ]);
  });

  it("retries shared array edits for every owner after a later row aborts the transaction", () => {
    const first = mapAsset();
    const second = { ...first, id: "asset_second" };
    store.state.assets.push(first, second);
    store.save();
    store.flush();
    store.db.exec(`
      delete from write_audit;
      create trigger reject_second_asset
        before update on engine_records
        when new.collection = 'assets' and new.id = 'asset_second'
        begin
          select raise(abort, 'intentional second asset failure');
        end;
    `);
    const durable = engineRecords(store);
    first.renditions!.length = 0;
    expect(second.renditions).toEqual([]);
    store.save();
    expect(() => store.flush()).toThrow(/intentional second asset failure/i);
    expect(engineRecords(store)).toEqual(durable);
    expect(writeAudit(store)).toEqual([]);

    store.db.exec("drop trigger reject_second_asset");
    store.flush();
    expect(writeAudit(store).map((row) => row.id)).toEqual([first.id, second.id]);
    const stringify = vi.spyOn(JSON, "stringify");
    try {
      store.save();
      store.flush();
      expect(stringify.mock.calls.filter(([value]) => value === first || value === second)).toHaveLength(0);
    } finally {
      stringify.mockRestore();
    }
    store.restoreDurableState();
    expect(store.state.assets.map((asset) => asset.renditions)).toEqual([[], []]);
  });

  it("finds a deletion paired with a new key and an in-place property redefinition", () => {
    const details: Record<string, string> = { source: "old", variant: "day" };
    const first = { ...mapAsset(), details };
    const second = { ...first, id: "asset_second" };
    store.state.assets.push(first, second);
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");

    delete details.source;
    details.revision = "2";
    Object.defineProperty(details, "variant", {
      enumerable: true,
      configurable: true,
      writable: false,
      value: "night",
    });
    store.save();
    store.flush();

    expect(writeAudit(store).map((row) => row.id)).toEqual([first.id, second.id]);
    expect(Reflect.set(details, "variant", "modified")).toBe(false);
    store.restoreDurableState();
    for (const asset of store.state.assets) {
      expect(asset).toHaveProperty("details", { revision: "2", variant: "night" });
    }
  });

  it("keeps the accepted prefix intact through a failed shared edit, replacement and retry", () => {
    const stable = mapAsset();
    const first = { ...mapAsset(), id: "asset_first" };
    const second = { ...first, id: "asset_second" };
    const tail = { ...mapAsset(), id: "asset_tail" };
    store.state.assets.push(stable, first, second, tail);
    store.save();
    store.flush();
    const durable = engineRecords(store);
    store.db.exec(`
      delete from write_audit;
      create trigger reject_new_asset before insert on engine_records
        when new.id = 'asset_new'
        begin select raise(abort, 'reject new asset'); end;
    `);

    first.renditions![0]!.width = 256;
    store.state.assets[3] = { ...tail, id: "asset_new" };
    store.save();
    expect(() => store.flush()).toThrow("reject new asset");
    expect(engineRecords(store)).toEqual(durable);
    expect(writeAudit(store)).toEqual([]);

    // Retry must include both the first edit and a later edit to the same child.
    second.renditions![0]!.height = 192;
    store.db.exec("drop trigger reject_new_asset");
    store.flush();
    expect(writeAudit(store)).toMatchObject([
      { event: "delete", id: tail.id },
      { event: "update", id: first.id },
      { event: "update", id: second.id },
      { event: "insert", id: "asset_new" },
    ]);
    store.restoreDurableState();
    expect(store.state.assets.map(({ id }) => id)).toEqual([stable.id, first.id, second.id, "asset_new"]);
    for (const asset of store.state.assets.slice(1, 3)) {
      expect(asset.renditions?.[0]).toMatchObject({ width: 256, height: 192 });
    }
  });

  it("persists changed getter values without replacing the original property", () => {
    const asset = mapAsset();
    let name = asset.name;
    const get = () => name;
    Object.defineProperty(asset, "name", { enumerable: true, configurable: true, get });
    store.state.assets.push(asset);
    store.save();
    store.flush();
    name = "Revised map";
    store.save();
    store.flush();
    expect(Object.getOwnPropertyDescriptor(asset, "name")?.get).toBe(get);
    store.restoreDurableState();
    expect(store.state.assets[0]?.name).toBe("Revised map");
  });

  it("reads an alternating nested getter once per save and never caches a different value than JSON", () => {
    let reads = 0;
    const metadata = { get variant() { return ++reads % 2 ? "day" : "night"; } };
    const asset = { ...mapAsset(), metadata };
    store.state.assets.push(asset);
    for (const [index, variant] of ["day", "night", "day"].entries()) {
      store.save();
      store.flush();
      const row = engineRecords(store).find(({ id }) => id === asset.id)!;
      expect(JSON.parse(row.data)).toHaveProperty("metadata.variant", variant);
      expect(reads).toBe(index + 1);
    }
  });

  it("keeps fields plain and records sparse array length changes even with no new enumerable keys", () => {
    const asset = { ...mapAsset(), labels: ["original"] };
    store.state.assets.push(asset);
    store.save();
    store.flush();
    expect(Object.getOwnPropertyDescriptor(asset, "name")).toMatchObject({ value: asset.name, writable: true });
    expect(Object.getOwnPropertyDescriptor(asset.labels, "0")).toMatchObject({ value: "original", writable: true });
    asset.labels.length = 3;
    store.save();
    store.flush();
    store.restoreDurableState();
    expect(store.state.assets[0]).toHaveProperty("labels", ["original", null, null]);
    expect(Object.getOwnPropertyDescriptor(store.state.assets[0], "name")).toMatchObject({ value: asset.name, writable: true });
  });

  it("captures a changed non-enumerable index in a sparse JSON array", () => {
    const labels = new Array<string>(3);
    Object.defineProperty(labels, "1", { value: "first", writable: true });
    const asset = { ...mapAsset(), labels };
    store.state.assets.push(asset);
    store.save();
    store.flush();
    labels[1] = "second";
    store.save();
    store.flush();
    store.restoreDurableState();
    expect(store.state.assets[0]).toHaveProperty("labels", [null, "second", null]);
  });

  it("retries a shared edit if reading a later row interrupts change detection", () => {
    const first = mapAsset();
    let fail = false;
    const second = {
      ...first,
      id: "asset_second",
      get name() {
        if (fail) throw new Error("interrupted read");
        return "Shared asset";
      },
    };
    store.state.assets.push(first, second);
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");
    first.storage!.key = "camp_alpha/changed.png";
    store.save();
    fail = true;
    try {
      expect(() => store.flush()).toThrow("interrupted read");
      expect(writeAudit(store)).toEqual([]);
    } finally {
      fail = false;
    }
    store.flush();
    expect(writeAudit(store).map((row) => row.id)).toEqual([first.id, second.id]);
    store.restoreDurableState();
    for (const asset of store.state.assets) expect(asset.storage?.key).toBe("camp_alpha/changed.png");
  });

  it("detects cycles on new and tracked children and retries each owner after repair", () => {
    const metadata: { edition: number; self?: unknown } = { edition: 1 };
    const first = { ...mapAsset(), metadata };
    const second = { ...first, id: "asset_second" };
    store.state.assets.push(first, second);
    for (const event of ["insert", "update"]) {
      store.db.exec("delete from write_audit");
      metadata.self = metadata;
      store.save();
      expect(() => store.flush()).toThrow(/circular/i);
      expect(writeAudit(store)).toEqual([]);
      delete metadata.self;
      metadata.edition++;
      store.flush();
      expect(writeAudit(store)).toMatchObject([{ event, id: first.id }, { event, id: second.id }]);
    }
    store.restoreDurableState();
    expect(store.state.assets).toMatchObject([{ metadata: { edition: 3 } }, { metadata: { edition: 3 } }]);
  });

  it("persists changes outside enumerable keys when a child defines its own JSON output", () => {
    let revision = 1;
    const metadata = Object.defineProperty({}, "toJSON", { value: () => ({ revision }) });
    const asset = { ...mapAsset(), metadata };
    store.state.assets.push(asset);
    store.save();
    store.flush();
    revision = 2;
    store.save();
    store.flush();
    store.restoreDurableState();
    expect(store.state.assets[0]).toHaveProperty("metadata", { revision: 2 });
  });

  it("keeps the persisted index dirty across a rolled-back update and retries it", () => {
    store.db.exec(`
      create trigger reject_alpha_update
        before update on engine_records
        when new.collection = 'campaigns' and new.id = 'camp_alpha'
        begin
          select raise(abort, 'intentional update failure');
        end;
    `);
    store.state.campaigns[0]!.name = "Alpha Retried";
    store.save();

    expect(() => store.flush()).toThrow(/intentional update failure/i);
    expect(
      engineRecords(store).find((record) => record.id === "camp_alpha")?.data,
    ).toContain('"name":"Alpha"');

    store.db.exec("drop trigger reject_alpha_update");
    store.flush();

    expect(
      engineRecords(store).find((record) => record.id === "camp_alpha")?.data,
    ).toContain('"name":"Alpha Retried"');
  });

  it("refreshes a clean token's campaign index when its scene changes or is removed", () => {
    const { scenes, tokens } = seedState();
    const scene = { ...scenes[0]!, campaignId: alphaCampaign.id };
    const token = { ...tokens[0]!, sceneId: scene.id };
    store.state.scenes.push(scene);
    store.state.tokens.push(token);
    store.save();
    store.flush();
    const lookup = store.db.prepare("select campaign_id, data from engine_records where collection = 'tokens' and id = ?");
    const data = JSON.stringify(token);
    expect(lookup.get(token.id)).toEqual({ campaign_id: alphaCampaign.id, data });
    store.db.exec(`
      delete from write_audit;
      create trigger reject_reindex before update on engine_records
        when new.collection = 'tokens'
        begin select raise(abort, 'reindex aborted'); end;
    `);

    const stringify = vi.spyOn(JSON, "stringify");
    try {
      scene.campaignId = betaCampaign.id;
      store.save();
      expect(() => store.flush()).toThrow(/reindex aborted/);
      expect(writeAudit(store)).toEqual([]);
      expect(lookup.get(token.id)).toEqual({ campaign_id: alphaCampaign.id, data });

      store.db.exec("drop trigger reject_reindex");
      store.flush();
      expect(lookup.get(token.id)).toEqual({ campaign_id: betaCampaign.id, data });
      store.state.scenes = [];
      store.save();
      store.flush();
      expect(lookup.get(token.id)).toEqual({ campaign_id: null, data });
      expect(stringify.mock.calls.some(([value]) => value === token)).toBe(false);
    } finally {
      stringify.mockRestore();
    }
  });

  it("accepts a byte-identical replacement as the new source without updating SQL", () => {
    const replacement = { ...alphaCampaign };
    store.state.campaigns[0] = replacement;
    store.save();
    store.flush();
    const stringify = vi.spyOn(JSON, "stringify");
    try {
      alphaCampaign.name = "Detached";
      store.save();
      store.flush();
      expect(stringify.mock.calls.some(([value]) => value === replacement)).toBe(false);
    } finally {
      stringify.mockRestore();
    }
    expect(writeAudit(store)).toEqual([]);
    replacement.name = "Current";
    store.save();
    store.flush();
    expect(writeAudit(store)).toMatchObject([{ event: "update", id: replacement.id }]);
    store.restoreDurableState();
    expect(store.state.campaigns[0]?.name).toBe("Current");
  });

  it("rejects duplicate record IDs before writing and retries the outstanding edits", () => {
    store.state.campaigns[0]!.name = "Pending";
    store.state.campaigns.push({ ...alphaCampaign, name: "Duplicate" });
    store.save();
    expect(() => store.flush()).toThrow("Duplicate engine record key: campaigns/camp_alpha");
    expect(writeAudit(store)).toEqual([]);
    store.state.campaigns.pop();
    store.flush();
    expect(writeAudit(store)).toMatchObject([{ event: "update", id: alphaCampaign.id }]);
    store.restoreDurableState();
    expect(store.state.campaigns[0]?.name).toBe("Pending");
  });

  it("separates identical IDs in different collections and detects a removal plus an insertion of equal size", () => {
    store.state.assets.push({ ...mapAsset(), id: alphaCampaign.id }, { ...mapAsset(), id: betaCampaign.id });
    store.save();
    store.flush();
    store.restoreDurableState();
    // Persist any campaign defaults supplied on load before checking the delta.
    store.save();
    store.flush();
    store.db.exec("delete from write_audit");
    store.state.assets[1] = { ...mapAsset(), id: "asset_replacement" };
    store.state.campaigns[1]!.name = "Renamed";
    store.save();
    store.flush();
    expect(writeAudit(store)).toMatchObject([
      { event: "delete", collection: "assets", id: betaCampaign.id },
      { event: "update", collection: "campaigns", id: betaCampaign.id },
      { event: "insert", collection: "assets", id: "asset_replacement" },
    ]);
    store.restoreDurableState();
    expect(store.state.campaigns[1]).toMatchObject({ id: betaCampaign.id, name: "Renamed" });
    expect(store.state.assets.map((asset) => asset.id)).toEqual([alphaCampaign.id, "asset_replacement"]);
  });

  it("deletes removed engine records without rewriting survivors", () => {
    store.state.campaigns = [alphaCampaign];

    store.save();
    store.flush();

    expect(writeAudit(store)).toEqual([
      {
        sequence: 1,
        event: "delete",
        collection: "campaigns",
        id: "camp_beta",
        data: null,
        oldData: JSON.stringify(betaCampaign),
      },
    ]);
    expect(engineRecords(store)).toEqual([
      {
        collection: "campaigns",
        id: "camp_alpha",
        data: JSON.stringify(alphaCampaign),
      },
    ]);
  });

  it("coalesces writes and flushes after the debounce window", () => {
    vi.useFakeTimers();
    const updatedAlpha = {
      ...alphaCampaign,
      name: "Alpha Debounced",
      updatedAt: "2026-06-11T00:02:00.000Z",
    };
    store.state.campaigns = [updatedAlpha, betaCampaign];

    store.save();

    expect(writeAudit(store)).toEqual([]);
    vi.advanceTimersByTime(35);
    expect(writeAudit(store)).toEqual([
      {
        sequence: 1,
        event: "update",
        collection: "campaigns",
        id: "camp_alpha",
        data: JSON.stringify(updatedAlpha),
        oldData: JSON.stringify(alphaCampaign),
      },
    ]);
  });

  it("flush forces durability synchronously and survives reopen", () => {
    const updatedAlpha = {
      ...alphaCampaign,
      name: "Alpha Flushed",
      updatedAt: "2026-06-11T00:03:00.000Z",
    };
    store.state.campaigns = [updatedAlpha, betaCampaign];

    store.save();
    store.flush();

    const reopened = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    try {
      expect(reopened.state.campaigns).toEqual([
        { ...updatedAlpha, eventSequence: 0, aiPolicy: undefined },
        { ...betaCampaign, eventSequence: 0, aiPolicy: undefined },
      ]);
    } finally {
      reopened.close();
    }
  });

  it("close flushes a pending write before reopen", () => {
    const updatedAlpha = {
      ...alphaCampaign,
      name: "Alpha Closed",
      updatedAt: "2026-06-11T00:04:00.000Z",
    };
    store.state.campaigns = [updatedAlpha, betaCampaign];

    store.save();
    store.close();

    const reopened = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    try {
      expect(reopened.state.campaigns).toEqual([
        { ...updatedAlpha, eventSequence: 0, aiPolicy: undefined },
        { ...betaCampaign, eventSequence: 0, aiPolicy: undefined },
      ]);
    } finally {
      reopened.close();
    }
  });

  it("checksums a database spanning multiple chunks and reports a malformed latest manifest", () => {
    alphaCampaign.description = "Large record ".repeat(50_000);
    store.save();
    expect(store.backupStateRevision()).toBe(store.storageOperations().restoreStateRevision);
    const backup = store.createBackup();
    const file = join(store.backupArtifactDirectory(), backup.fileName);
    const bytes = readFileSync(file);
    expect(bytes.length).toBeGreaterThan(512 * 1024);
    expect(backup.recoveryPoint.manifest?.database.checksum)
      .toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(store.runRestoreDrill({ backupFileName: backup.fileName }).status).toBe("passed");
    copyFileSync(file, join(store.backupArtifactDirectory(), "zzz-unmanaged.sqlite"));
    writeFileSync(`${file}.recovery.json`, "{");
    expect(store.storageOperations().backups).toMatchObject({
      count: 2,
      latest: { fileName: backup.fileName, recoveryPoint: { manifestStatus: "invalid" } },
    });
  });

  it("prunes SQLite backups to the configured retention count", () => {
    store.close();
    store = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
      backupRetentionCount: 2,
    });
    store.state = stateWithCampaigns([alphaCampaign]);
    store.save();
    store.flush();

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-12T12:00:00.000Z"));
    const first = store.createBackup({ reason: "first" });
    const firstManifestPath = join(
      directory,
      "backups",
      `${first.fileName}.recovery.json`,
    );
    expect(existsSync(firstManifestPath)).toBe(true);
    const manualRestorePoint = "zzzz-manual-restore-point.sqlite";
    copyFileSync(
      join(directory, "backups", first.fileName),
      join(directory, "backups", manualRestorePoint),
    );
    vi.setSystemTime(new Date("2026-07-12T12:00:01.000Z"));
    store.createBackup({ reason: "second" });
    vi.setSystemTime(new Date("2026-07-12T12:00:02.000Z"));
    const third = store.createBackup({ reason: "third" });

    expect(third.prunedFileNames).toEqual([first.fileName]);
    expect(existsSync(firstManifestPath)).toBe(false);
    expect(
      readdirSync(join(directory, "backups"))
        .filter((fileName) => fileName.endsWith(".sqlite"))
        .sort(),
    ).toEqual([
      "opentabletop-2026-07-12T12-00-01-000Z.sqlite",
      "opentabletop-2026-07-12T12-00-02-000Z.sqlite",
      manualRestorePoint,
    ]);
    expect(store.storageOperations().backups).toEqual(
      expect.objectContaining({
        count: 3,
        retentionCount: 2,
        latest: expect.objectContaining({
          fileName: "opentabletop-2026-07-12T12-00-02-000Z.sqlite",
        }),
      }),
    );
    expect(
      store.runRestoreDrill({ backupFileName: manualRestorePoint }).status,
    ).toBe("passed");
  });

  it("records and strictly verifies an exact operator-created asset snapshot pair", () => {
    const asset = mapAsset();
    store.state.assets = [asset];
    store.save();
    store.flush();
    const assetSnapshot = {
      provider: "local" as const,
      snapshotId: "local-volume-snapshot-2026-07-13-001",
      createdAt: "2026-07-13T18:30:00.000Z",
    };

    const backup = store.createBackup({
      reason: "paired recovery point",
      assetProvider: "local",
      assetSnapshot,
      requireAssetSnapshot: true,
    });

    expect(backup.recoveryPoint).toMatchObject({
      manifestStatus: "present",
      paired: true,
      actionRequired: false,
      manifest: {
        database: {
          fileName: backup.fileName,
          checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
        assetInventory: {
          provider: "local",
          assetCount: 1,
          objectCount: 2,
          sizeBytes: 384,
          digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
        assetSnapshot,
      },
    });
    const manifestPath = join(
      directory,
      "backups",
      `${backup.fileName}.recovery.json`,
    );
    expect(JSON.parse(readFileSync(manifestPath, "utf8"))).toMatchObject({
      schemaVersion: 1,
      checksumAlgorithm: "sha256",
      manifestChecksum: expect.stringMatching(/^[a-f0-9]{64}$/),
    });

    expect(
      store.runRestoreDrill({
        backupFileName: backup.fileName,
        requireAssetSnapshot: true,
        expectedAssetSnapshot: assetSnapshot,
      }),
    ).toMatchObject({
      status: "passed",
      actionRequired: false,
      actionReasons: [],
    });
    expect(
      store.runRestoreDrill({
        backupFileName: backup.fileName,
        requireAssetSnapshot: true,
        expectedAssetSnapshot: {
          ...assetSnapshot,
          snapshotId: "wrong-snapshot",
        },
      }),
    ).toMatchObject({
      status: "failed",
      actionRequired: true,
      actionReasons: expect.arrayContaining([
        "asset_snapshot_identity_mismatch",
      ]),
    });
  });

  it("keeps database-only restore drills available but explicitly marks them unpaired", () => {
    const backup = store.createBackup({ assetProvider: "local" });

    expect(backup.recoveryPoint).toMatchObject({
      paired: false,
      actionRequired: true,
      actionReasons: ["asset_snapshot_unpaired"],
    });
    expect(
      store.runRestoreDrill({ backupFileName: backup.fileName }),
    ).toMatchObject({
      status: "passed",
      actionRequired: true,
      actionReasons: ["asset_snapshot_unpaired"],
    });
    expect(
      store.runRestoreDrill({
        backupFileName: backup.fileName,
        requireAssetSnapshot: true,
      }),
    ).toMatchObject({
      status: "failed",
      actionReasons: expect.arrayContaining(["asset_snapshot_required"]),
    });
  });

  it("rejects recovery manifest checksum and asset inventory mismatches before restore", () => {
    store.state.assets = [mapAsset()];
    store.save();
    store.flush();
    const backup = store.createBackup({ assetProvider: "local" });
    const manifestPath = join(
      directory,
      "backups",
      `${backup.fileName}.recovery.json`,
    );
    const envelope = JSON.parse(readFileSync(manifestPath, "utf8"));
    envelope.manifestChecksum = "0".repeat(64);
    writeFileSync(manifestPath, JSON.stringify(envelope));

    expect(
      store.runRestoreDrill({ backupFileName: backup.fileName }),
    ).toMatchObject({
      status: "failed",
      actionReasons: expect.arrayContaining(["recovery_manifest_invalid"]),
    });

    envelope.recoveryPoint.assetInventory.assetCount = 99;
    envelope.manifestChecksum = createHash("sha256")
      .update(JSON.stringify(envelope.recoveryPoint), "utf8")
      .digest("hex");
    writeFileSync(manifestPath, JSON.stringify(envelope));
    expect(
      store.runRestoreDrill({ backupFileName: backup.fileName }),
    ).toMatchObject({
      status: "failed",
      actionReasons: expect.arrayContaining(["asset_inventory_mismatch"]),
    });

    envelope.recoveryPoint.assetInventory.assetCount = 1;
    envelope.manifestChecksum = createHash("sha256")
      .update(JSON.stringify(envelope.recoveryPoint), "utf8")
      .digest("hex");
    writeFileSync(manifestPath, JSON.stringify(envelope));
    appendFileSync(
      join(directory, "backups", backup.fileName),
      Buffer.from("tampered"),
    );
    expect(
      store.runRestoreDrill({ backupFileName: backup.fileName }),
    ).toMatchObject({
      status: "failed",
      actionReasons: expect.arrayContaining([
        "database_backup_checksum_mismatch",
      ]),
    });
  });

  it("persists idempotency records using their composite request identity", () => {
    const record = {
      key: "create-scene",
      method: "POST",
      path: "/api/v1/campaigns/camp_alpha/scenes",
      userId: "usr_test",
      requestHash: "request-hash",
      authorizationHash: "authorization-hash",
      statusCode: 200,
      contentType: "application/json",
      responseBody: JSON.stringify({ id: "scn_alpha" }),
      createdAt: "2026-06-11T00:05:00.000Z",
      updatedAt: "2026-06-11T00:05:00.000Z",
    };
    store.state.idempotencyRecords = [record];

    store.save();
    store.flush();

    expect(engineRecords(store)).toContainEqual({
      collection: "idempotencyRecords",
      id: JSON.stringify([record.userId, record.method, record.key]),
      data: JSON.stringify(record),
    });
    store.close();

    const reopened = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: false,
    });
    expect(reopened.state.idempotencyRecords).toEqual([record]);
    reopened.close();
  });

  it("retains records from an unrecognized collection when saving known rows", () => {
    const database = join(directory, "state.sqlite");
    const payload = JSON.stringify({ id: "future-row", version: 2, nested: { kept: true } });
    store.replace(emptyState());
    store.db.prepare("insert into engine_records (collection, id, data) values (?, ?, ?)")
      .run("futureTools", "future-row", payload);
    store.close();

    store = new SqliteStateStore(database, { seedDemo: true });
    expect(store.state.campaigns).toEqual([]);
    expect(store.state).not.toHaveProperty("futureTools");
    store.state.campaigns.push(alphaCampaign);
    store.save();
    store.flush();
    expect(store.db.prepare("select data from engine_records where collection = ?").get("futureTools"))
      .toMatchObject({ data: payload });
  });

  it("does not replace existing non-campaign data with the demo seed", () => {
    const existingUser: User = {
      id: "usr_existing_without_campaign",
      displayName: "Existing User",
      email: "existing@example.test",
      createdAt: "2026-06-11T00:00:00.000Z",
      updatedAt: "2026-06-11T00:00:00.000Z",
    };
    const state = emptyState();
    state.users.push(existingUser);
    store.replace(state);
    store.close();

    store = new SqliteStateStore(join(directory, "state.sqlite"), {
      seedDemo: true,
    });

    expect(store.state.users).toEqual([existingUser]);
    expect(store.state.campaigns).toEqual([]);
  });
});

function stateWithCampaigns(campaigns: Campaign[]): EngineState {
  const state = emptyState();
  state.campaigns = campaigns;
  return state;
}

function campaign(id: string, name: string): Campaign {
  const timestamp = "2026-06-11T00:00:00.000Z";
  return {
    id,
    organizationId: "org_test",
    ownerUserId: "usr_test",
    name,
    description: "",
    defaultSystemId: "generic-fantasy",
    visibility: "private",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function mapAsset(): MapAsset {
  const timestamp = "2026-07-13T18:00:00.000Z";
  return {
    id: "asset_recovery",
    campaignId: "camp_alpha",
    name: "Recovery Map",
    url: "/api/v1/assets/asset_recovery/blob",
    mimeType: "image/png",
    sizeBytes: 256,
    checksum: "a".repeat(64),
    storage: { provider: "local", key: "camp_alpha/asset_recovery.png" },
    renditions: [
      {
        kind: "thumbnail",
        mimeType: "image/webp",
        sizeBytes: 128,
        checksum: "b".repeat(64),
        width: 128,
        height: 128,
        storage: {
          provider: "local",
          key: "camp_alpha/asset_recovery-thumbnail.webp",
        },
        createdAt: timestamp,
      },
    ],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function installWriteAudit(store: SqliteStateStore): void {
  store.db.exec(`
    create table write_audit (
      sequence integer primary key autoincrement,
      event text not null,
      collection text not null,
      id text not null,
      data text,
      old_data text
    );

    create trigger audit_engine_record_insert
      after insert on engine_records
      begin
        insert into write_audit (event, collection, id, data, old_data)
        values ('insert', new.collection, new.id, new.data, null);
      end;

    create trigger audit_engine_record_update
      after update on engine_records
      begin
        insert into write_audit (event, collection, id, data, old_data)
        values ('update', new.collection, new.id, new.data, old.data);
      end;

    create trigger audit_engine_record_delete
      after delete on engine_records
      begin
        insert into write_audit (event, collection, id, data, old_data)
        values ('delete', old.collection, old.id, null, old.data);
      end;
  `);
}

function writeAudit(store: SqliteStateStore): WriteAuditRow[] {
  return store.db
    .prepare(
      "select sequence, event, collection, id, data, old_data as oldData from write_audit order by sequence",
    )
    .all() as WriteAuditRow[];
}

function engineRecords(store: SqliteStateStore): EngineRecordTestRow[] {
  return store.db
    .prepare(
      "select collection, id, data from engine_records order by collection, id",
    )
    .all() as EngineRecordTestRow[];
}
