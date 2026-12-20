import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LibraryCatalog, LibraryCopyDraft, LibraryCopyPreview, LibraryCopyReceipt, PageClipResult } from "@open-tabletop/api-contracts";
import { createTimestamped, normalizeJournalEntry, type ContentImportSource } from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const destinationId = "camp_demo", sourceId = "camp_source";
const url = "/api/v1/campaigns/" + destinationId + "/library-copy";
const catalogPath = url + "?sourceCampaignId=" + sourceId;
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const finish of cleanup.splice(0)) await finish();
});

async function setup(store = new MemoryStateStore(), images = false) {
  const uploadDir = await mkdtemp(join(tmpdir(), "library-copy-"));
  const state = store.state;
  const campaign = state.campaigns[0]!;
  const now = campaign.updatedAt;
  const base = { createdAt: now, updatedAt: now, campaignId: sourceId };
  state.campaigns.push(
    { ...campaign, id: sourceId, name: "Source workroom", description: "Never copy the source introduction" },
    { ...campaign, id: "camp_closed", archivedAt: now, name: "Archived library" },
    { ...campaign, id: "camp_away", organizationId: "org_other", name: "Other workspace" },
    { ...campaign, id: "camp_nonmanager", name: "Invitation only" },
  );
  for (const campaignId of [sourceId, "camp_closed", "camp_away", "camp_nonmanager"]) {
    state.members.push(createTimestamped("mem", { campaignId, userId: gm, role: campaignId === "camp_nonmanager" ? "player" as const : "gm" as const }));
  }
  state.members.push(createTimestamped("mem", { campaignId: sourceId, userId: player, role: "player" as const }));
  state.scenes.push({
    ...state.scenes[0]!, ...base, id: "scn_old", active: true, worldId: undefined, permissions: { [player]: ["scene.update"] },
    metadata: { privateNote: "GM-only geometry note", universalVtt: { creator: "Coast Survey", sourceFileName: "private.pdf" } },
    mapPins: [
      { id: "pin_a", x: 25, y: 25, label: "Landing", targetType: "handout", targetId: "hnd_old", audience: "readers" },
      { id: "pin_b", x: 35, y: 35, label: "Unchosen plot", targetType: "journal", targetId: "jnl_hidden", audience: "gm" },
    ],
  });
  state.tokens.push({ ...state.tokens[0]!, id: "tok_old", sceneId: "scn_old", name: "Private passenger" });
  const journal = normalizeJournalEntry({
    ...base, id: "jnl_old", title: "Harbor log", body: "Selected journal body", visibility: "public",
    visibleToActorIds: ["legacy_char"], visibleToUserIds: [player], tags: ["secret tag"], createdBy: player, updatedBy: gm,
    links: [
      { id: "link_a", targetType: "handout", targetId: "hnd_old", label: "Read the clue" },
      { id: "link_b", targetType: "scene", targetId: "scn_old" },
      { id: "link_c", targetType: "actor", targetId: "act_hidden", label: "Unchosen actor" },
    ],
    canonStatus: "canonical", canonReviewNote: "Private review history",
  });
  state.journals.push(journal, { ...journal, id: "jnl_hidden", title: "Other room", body: "Another secret" });
  state.handouts.push({
    ...base, id: "hnd_old", title: "Landing clue", body: "Private tide chart", assetIds: [], visibility: "specific_players",
    visibleToUserIds: [player], visibleToActorIds: ["old_actor"], readByUserIds: [player], createdBy: player,
  });
  state.cardDecks.push({
    ...base, id: "deck_old",
    input: { name: "Compass cards", allowPlayerDraw: true, visibility: "public", back: "jade", contents: { kind: "standard", jokers: false } },
    game: { drawPile: [], hands: [{ userId: player, cards: [{ id: "sealed_card", position: 0 }] }], table: [], discard: [] },
  });
  state.rollableTables.push({
    ...base, id: "tbl_old", name: "Tide", category: "rumor", visibility: "public", entries: [{ text: "Ebb", weight: 2 }],
  });
  const provenance: ContentImportSource = {
    sourceType: "manual", submittedAt: now, submittedByUserId: player, sourceName: "private-filename.txt",
    license: { name: "CC BY 4.0", usage: "open", attribution: "R. Stone", url: "https://example.org/terms" },
    notes: "Do not share these private source notes",
  };
  state.contentImports.push({
    ...base, id: "batch_one", status: "applied", source: provenance, selectedEntityIds: ["e1"],
    entities: [{ id: "e1", name: journal.title, kind: "journal", data: {}, selectedByDefault: true, provenance, warnings: [] }],
    appliedRecords: [{ id: journal.id, collection: "journals", entityId: "e1" }],
  });
  store.save();
  store.flush();
  const app = await buildApp({ store, uploadDir });
  cleanup.push(async () => { await app.close(); await rm(uploadDir, { recursive: true, force: true }); });
  const get = (path: string, user = gm) => app.inject({ url: path, method: "GET", headers: { "x-user-id": user } });
  const post = (path: string, payload: object, key?: string, user = gm) => app.inject({
    url: path, method: "POST", payload, headers: { "x-user-id": user, ...(key ? { "idempotency-key": key } : {}) },
  });
  const source = () => store.state.campaigns.find((row) => row.id === sourceId)!;
  const destination = () => store.state.campaigns.find((row) => row.id === destinationId)!;
  const scene = () => store.state.scenes.find((row) => row.id === "scn_old")!;
  const clue = () => store.state.handouts.find((row) => row.id === "hnd_old")!;
  const files = async () => (await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  if (images) {
    const bytes = await sharp({ create: { width: 120, height: 90, channels: 3, background: "#9186dc" } }).png().toBuffer();
    const result = await post("/api/v1/campaigns/" + sourceId + "/page-clips", {
      destination: "scene", title: "Chart art", pngBase64: bytes.toString("base64"), width: 120, height: 90, expectedCampaignUpdatedAt: source().updatedAt,
    }, randomUUID());
    expect(result.statusCode, result.body.slice(0, 190)).toBe(201);
    const { asset } = result.json<PageClipResult>();
    scene().backgroundAssetId = asset.id;
    clue().assetIds = [asset.id];
    store.save();
    store.flush();
  }
  async function draft(selected: string[]): Promise<LibraryCopyDraft> {
    const result = await get(catalogPath);
    expect(result.statusCode, result.body.slice(0, 240)).toBe(200);
    const { items } = result.json<LibraryCatalog>();
    return {
      sourceCampaignId: sourceId, expectedSourceUpdatedAt: source().updatedAt, expectedUpdatedAt: destination().updatedAt,
      credit: "South Quay, original campaign material",
      selection: selected.map((id) => {
        const item = items.find((entry) => entry.id === id)!;
        return { id, kind: item.kind, expectedUpdatedAt: item.updatedAt };
      }),
    };
  }
  const preview = (input: object, user?: string) => post(url + "/preview", input, undefined, user);
  async function review(ids: string[]) {
    const input = await draft(ids);
    const response = await preview(input);
    expect(response.statusCode, response.body.slice(0, 240)).toBe(200);
    const plan = response.json<LibraryCopyPreview>();
    return { plan, approved: { ...input, fingerprint: plan.fingerprint, confirmRights: true } };
  }
  const copy = (input: object, key = randomUUID() as string, user?: string) => post(url, input, key, user);
  return { store, get, post, source, destination, scene, clue, draft, review, preview, copy, files };
}

describe("cross-campaign library copy", () => {
  it("lists only eligible libraries, omits record text, and rejects grant-only seats, other organizations and archives", async () => {
    const { store, get, draft, preview } = await setup();
    const result = await get(url);
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toContain("no-store");
    expect(result.json().sources.map((row: { id: string }) => row.id)).toEqual([sourceId]);
    expect(result.json().items).toEqual([]);
    const catalog = await get(catalogPath);
    for (const secret of ["Private tide chart", "Selected journal body", "sealed_card", "Private passenger", "act_hidden", "Private review history"]) {
      expect(catalog.body).not.toContain(secret);
    }
    const input = await draft(["jnl_old"]);
    for (const id of ["camp_closed", "camp_away", "camp_nonmanager", destinationId, "unknown"]) {
      expect((await get(url + "?sourceCampaignId=" + id)).statusCode).toBe(403);
      expect((await preview({ ...input, sourceCampaignId: id })).statusCode).toBe(403);
    }
    for (const campaignId of [sourceId, destinationId]) store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectId: player, subjectType: "user" as const, permissions: ["campaign.update" as const],
    }));
    expect((await get(catalogPath, player)).statusCode).toBe(403);
    expect((await preview(input, player)).statusCode).toBe(403);
  });

  it("reviews exact chosen content privately and commits selected links, independent artwork and reset definitions", async () => {
    const { store, get, source, scene, clue, destination, review, copy } = await setup(undefined, true);
    const original = structuredClone([source(), scene(), clue()]);
    const assetId = scene().backgroundAssetId!;
    const ledger = store.state.idempotencyRecords.length;
    const { plan, approved } = await review(["scn_old", "jnl_old", "hnd_old", "deck_old", "tbl_old", assetId]);
    expect(store.state.idempotencyRecords).toHaveLength(ledger);
    expect(plan.items[0]).toMatchObject({ name: "Vault Entry (2)", linked: 2, omitted: 1 });
    expect(plan.items[0]!.details).toContain("GM pin · Landing (25, 25)");
    expect(plan.items[0]!.details).not.toContain("Unchosen plot");
    expect(plan.items[3]!.details).toContain("Card back · ");
    expect(plan.items[1]).toMatchObject({ linked: 2, omitted: 0 });
    expect(plan.items[1]!.details).toContain("Selected journal body");
    for (const notice of ["South Quay", "R. Stone", "CC BY 4.0", "Coast Survey", "https://example.org/terms"]) expect(plan.credits.body).toContain(notice);
    const key = randomUUID();
    const first = await copy(approved, key);
    expect(first.statusCode, first.body.slice(0, 240)).toBe(201);
    const receipt = first.json<LibraryCopyReceipt>();
    expect(receipt.campaignUpdatedAt).toBe(destination().updatedAt);
    expect(receipt.created).toHaveLength(6);
    expect(receipt.storedBytes).toBeGreaterThan(plan.imageBytes);
    const state = store.state;
    const [mapId, noteId, clueId, deckId, tableId, imageId] = receipt.created.map((entry) => entry.id);
    const mapped = state.scenes.find((row) => row.id === mapId)!;
    const journal = state.journals.find((row) => row.id === noteId)!;
    const handout = state.handouts.find((row) => row.id === clueId)!;
    const deck = state.cardDecks.find((row) => row.id === deckId)!;
    const table = state.rollableTables.find((row) => row.id === tableId)!;
    const image = state.assets.find((row) => row.id === imageId)!;
    const credits = state.journals.find((row) => row.id === receipt.creditsJournalId)!;
    expect([source(), scene(), clue()]).toEqual(original);
    expect(mapped).toMatchObject({ active: false, campaignId: destinationId, backgroundAssetId: imageId, fog: [{ mode: "hide", hidden: false }] });
    expect(mapped.mapPins).toMatchObject([{ targetType: "handout", targetId: clueId, audience: "gm" }]);
    expect(mapped.walls[0]!.id).not.toBe(scene().walls[0]!.id);
    expect(mapped.permissions).toBeUndefined();
    expect(journal).toMatchObject({ visibility: "gm_only", visibleToUserIds: [], visibleToActorIds: [], revisions: [], revision: 1, canonStatus: "draft" });
    expect(journal.links?.map((link) => link.targetId)).toEqual([clueId, mapId]);
    expect(handout).toMatchObject({ visibility: "gm_only", readByUserIds: [], visibleToUserIds: [], visibleToActorIds: [], assetIds: [imageId] });
    expect(deck.input).toMatchObject({ visibility: "gm_only", allowPlayerDraw: false });
    expect(deck.game?.hands).toEqual([]);
    expect(deck.game?.drawPile).toHaveLength(52);
    expect(table.visibility).toBe("gm_only");
    expect(image.id).not.toBe(assetId);
    expect(credits).toMatchObject({ ...plan.credits, visibility: "gm_only" });
    expect((await get(image.url)).statusCode).toBe(200);
    expect((await get(image.url, player)).statusCode).toBe(404);
    const playerView = await get("/api/v1/campaigns/camp_demo/snapshot", player);
    expect(playerView.statusCode).toBe(200);
    for (const item of [...receipt.created, credits]) expect(playerView.body).not.toContain(item.id);
    const serialized = JSON.stringify([plan, mapped, journal, handout, deck, table, image, credits]);
    for (const hidden of ["Unchosen plot", "Another secret", "Unchosen actor", "Private passenger", "private-filename", "Private review history",
      "sealed_card", "secret tag", "private source notes", "GM-only geometry note", "private.pdf"]) expect(serialized).not.toContain(hidden);
    const audit = state.auditLogs.filter((entry) => entry.action === "library.copied");
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toMatch(/South Quay|Private tide|camp_source/);
    const replay = await copy(approved, key);
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(receipt);
    expect((await copy({ ...approved, credit: "Another source" }, key)).statusCode).toBe(409);
    expect((await copy(approved)).statusCode).toBe(409);
    expect(store.state.assets.filter((asset) => asset.campaignId === destinationId)).toHaveLength(1);
  });

  it("never traverses unchecked references or reuses source members, including a folder's children", async () => {
    const { store, review, copy, clue } = await setup(undefined, true);
    const folder = store.state.journals.find((row) => row.id === "jnl_hidden")!;
    folder.kind = "folder";
    store.state.journals.find((row) => row.id === "jnl_old")!.parentId = folder.id;
    const { plan, approved } = await review(["jnl_old", "scn_old"]);
    expect(plan.items[0]).toMatchObject({ linked: 1, omitted: 2 });
    const response = await copy(approved);
    expect(response.statusCode).toBe(201);
    const receipt = response.json<LibraryCopyReceipt>();
    const note = store.state.journals.find((row) => row.id === receipt.created[0]!.id)!;
    const map = store.state.scenes.find((row) => row.id === receipt.created[1]!.id)!;
    expect(note.parentId).toBeUndefined();
    expect(note.links).toMatchObject([{ targetId: map.id, targetType: "scene" }]);
    expect(map.mapPins).toEqual([]);
    expect(map.backgroundAssetId).toBeUndefined();
    expect(store.state.assets.some((asset) => asset.campaignId === destinationId)).toBe(false);
    expect(store.state.handouts.some((handout) => handout.campaignId === destinationId && handout.title === clue().title)).toBe(false);
    expect(store.state.tokens.some((token) => token.sceneId === map.id)).toBe(false);
  });

  it("checks selection, permission, explicit consent and exact content again on commit", async () => {
    const { store, source, draft, review, preview, copy, clue, scene, post } = await setup();
    const input = await draft(["hnd_old"]);
    expect((await preview({ ...input, selection: [...input.selection, ...input.selection] })).statusCode).toBe(400);
    expect((await preview({ ...input, credit: " " })).statusCode).toBe(400);
    const unknown = await preview({ ...input, selection: [{ ...input.selection[0], id: "unknown" }] });
    expect(unknown.statusCode, unknown.body.slice(0, 240)).toBe(409);
    const { approved } = await review(["hnd_old"]);
    expect((await copy({ ...approved, confirmRights: false })).statusCode).toBe(400);
    expect((await copy({ ...approved, includeAll: true })).statusCode).toBe(400);
    expect((await copy({ ...approved, credit: "Tampered attribution" })).statusCode).toBe(409);
    expect((await post(url, approved)).statusCode).toBe(400);
    clue().body = "Changed at the same revision";
    expect((await copy(approved)).statusCode).toBe(409);
    const map = (await review(["scn_old", "hnd_old"])).approved;
    scene().mapPins![0]!.x++;
    expect((await copy(map)).statusCode).toBe(409);
    const fresh = (await review(["hnd_old"])).approved;
    source().updatedAt = "2099-01-01T00:00:00.000Z";
    expect((await copy(fresh)).statusCode).toBe(409);
    store.state.members.find((row) => row.campaignId === sourceId && row.userId === gm)!.role = "player";
    expect((await copy(fresh)).statusCode).toBe(403);
    expect(store.state.auditLogs.some((row) => row.action === "library.copied")).toBe(false);
  });

  it("compensates all image writes and records after durable failure and permits an exact retry", async () => {
    class FailingStore extends MemoryStateStore {
      fail = true;
      override flush() {
        if (this.fail && this.state.auditLogs.some((row) => row.action === "library.copied")) {
          this.fail = false;
          throw new Error("Store unavailable");
        }
        super.flush();
      }
    }
    const { store, destination, scene, files, review, copy } = await setup(new FailingStore(), true);
    const { approved } = await review(["scn_old", scene().backgroundAssetId!]);
    const before = await files();
    const key = randomUUID();
    expect((await copy(approved, key)).statusCode).toBe(500);
    expect(await files()).toEqual(before);
    expect(store.state.auditLogs.some((row) => row.action === "library.copied")).toBe(false);
    expect(destination().updatedAt).toBe(approved.expectedUpdatedAt);
    expect((await copy(approved, key)).statusCode).toBe(201);
  });
});
