import type { LibraryCopyKind, LibraryCopyReceipt } from "@open-tabletop/api-contracts";
import {
  createEvent, createId, createTimestamped, normalizeHandout, normalizeJournalEntry, type EngineState, type MapAsset, type Scene,
} from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import sharp from "sharp";
import { checksumForBuffer } from "./archive-operations.js";
import { beginImageImport, prepareUploadedAsset, type ImageImportDependencies } from "./asset-upload.js";
import { freshCardGame } from "./card-deck.js";
import { readCardDeckInput } from "./card-deck-validation.js";
import { libraryKey, LibraryCopyError, supportsLink } from "./library-copy-catalog.js";
import { sceneTemplate, type LibraryPlan } from "./library-copy-plan.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { validatedTable } from "./rollable-tables.js";

const prefixes = { scene: "scn", journal: "jnl", handout: "hnd", encounter: "enc", table: "tbl", deck: "deck" } as const;

/** Never inherit storage keys, embedded metadata, stale scan results, signed
 * URLs or a destination file's existing audience. Each file is independent. */
async function copyImage(
  upload: ReturnType<typeof beginImageImport>["upload"], campaignId: string, original: MapAsset, name: string, reservedBytes: number,
) {
  const bytes = await upload.storage.read(original);
  if (!bytes || bytes.length !== original.sizeBytes || bytes.length > upload.maxAssetBytes || checksumForBuffer(bytes) !== original.checksum) {
    throw new LibraryCopyError(409, "An image is missing or changed. Check the source library and review again.");
  }
  const mimeType = original.mimeType === "image/png" ? "image/png" : "image/webp";
  let body: Buffer;
  try {
    const decoded = sharp(bytes, { limitInputPixels: 40_000_000, animated: false, failOn: "warning" }).autoOrient();
    body = await (mimeType === "image/png" ? decoded.png() : decoded.webp({ lossless: true })).toBuffer();
  } catch {
    throw new LibraryCopyError(409, "An image no longer decodes. Replace it in the source library or deselect it.");
  }
  const { asset } = await prepareUploadedAsset({
    ...upload, campaignId, name, mimeType, body, requiredImageDimensions: original.image!, independent: true, reservedBytes,
  });
  return asset;
}

function makeCopies(before: EngineState, plan: LibraryPlan, assets: Map<string, MapAsset>, storedBytes: number) {
  const { destinationId: campaignId, userId, entries, preview } = plan;
  const original = before.campaigns.find((row) => row.id === campaignId)!;
  const at = nextRevisionTimestamp(original.updatedAt);
  const campaign = { ...original, updatedAt: at };
  const next: EngineState = {
    ...before, campaigns: before.campaigns.map((row) => row.id === campaignId ? campaign : row),
    assets: [...before.assets, ...assets.values()], scenes: [...before.scenes], journals: [...before.journals],
    handouts: [...before.handouts], cardDecks: [...before.cardDecks], rollableTables: [...before.rollableTables],
    encounters: [...before.encounters], auditLogs: [...before.auditLogs],
  };
  const ids = new Map(entries.map(({ item }) => {
    const key = libraryKey(item);
    return [key, item.kind === "image" ? assets.get(key)!.id : createId(prefixes[item.kind])];
  }));
  const target = (kind: LibraryCopyKind, id?: string) => id ? ids.get(libraryKey({ kind, id })) : undefined;
  const created: LibraryCopyReceipt["created"] = [];
  let sortOrder = before.scenes.reduce((max, scene) => scene.campaignId === campaignId ? Math.max(max, scene.sortOrder) : max, 0);
  const authorship = () => ({
    visibility: "gm_only" as const, createdBy: userId, updatedBy: userId, tags: ["library-copy"],
    visibleToUserIds: [], visibleToActorIds: [],
  });
  for (const { item, source, name, encounter } of entries) {
    const id = ids.get(libraryKey(item))!;
    const base = { id, campaignId, createdAt: at, updatedAt: at };
    created.push({ id, kind: item.kind, name });
    switch (source.kind) {
      case "image": break;
      case "encounter":
        if (!encounter) throw new LibraryCopyError(409, "The encounter plan changed. Review again.");
        next.encounters.push({ ...base, ...encounter.template, name });
        break;
      case "scene": {
        const { row } = source;
        const template = sceneTemplate(row);
        const { width, height } = template;
        next.scenes.push({
          ...base, ...template, name, active: false, sortOrder: ++sortOrder,
          backgroundAssetId: target("image", row.backgroundAssetId),
          walls: template.walls.map((wall) => ({ ...wall, id: createId("wall") })),
          lights: template.lights.map((light) => ({ ...light, id: createId("light") })),
          annotations: [],
          fog: [{
            id: createId("fog"), shape: "polygon", mode: "hide", hidden: false, x: 0, y: 0, radius: 0,
            points: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
          }],
          mapPins: (row.mapPins ?? []).flatMap(({ x, y, targetType, targetId, label }) => {
            const linked = target(targetType, targetId);
            return linked ? [{ id: createId("pin"), x, y, targetType, targetId: linked, label, audience: "gm" as const }] : [];
          }),
        } satisfies Scene);
        break;
      }
      case "journal": {
        const { row } = source;
        next.journals.push(normalizeJournalEntry({
          ...base, ...authorship(), title: name, body: row.body, kind: row.kind, parentId: target("journal", row.parentId),
          links: (row.links ?? []).flatMap(({ targetType, targetId, label }) => {
            if (!supportsLink(targetType)) return [];
            const linked = target(targetType, targetId);
            return linked ? [{ id: createId("link"), targetType, targetId: linked, label }] : [];
          }),
        }));
        break;
      }
      case "handout":
        next.handouts.push(normalizeHandout({
          ...base, ...authorship(), title: name, body: source.row.body, readByUserIds: [],
          assetIds: source.row.assetIds.flatMap((assetId) => target("image", assetId) ?? []),
        }));
        break;
      case "deck": {
        const input = readCardDeckInput({ ...source.row.input, name, allowPlayerDraw: false, visibility: "gm_only" });
        if (!input) throw new LibraryCopyError(409, "A card deck changed. Review again.");
        next.cardDecks.push({ ...base, input, game: freshCardGame(input.contents) });
        break;
      }
      case "table": {
        const input = validatedTable({ ...source.row, name, visibility: "gm_only" });
        if (!input) throw new LibraryCopyError(409, "A rollable table changed. Review again.");
        input.entries = input.entries.map(({ text, weight, link }) => {
          const journalId = link?.kind === "journal" && target("journal", link.id);
          return journalId ? { text, weight, link: { kind: "journal" as const, id: journalId } } : { text, weight };
        });
        next.rollableTables.push({ ...base, ...input });
        break;
      }
    }
  }
  const creditsJournalId = createId("jnl");
  next.journals.push(normalizeJournalEntry({
    ...authorship(), ...preview.credits, id: creditsJournalId, campaignId, createdAt: at, updatedAt: at,
    tags: ["library-credits"], links: created.flatMap(({ kind, id }) =>
      supportsLink(kind) ? [{ id: createId("link"), targetType: kind, targetId: id }] : []),
  }));
  next.auditLogs.push(createTimestamped("audit", {
    actorType: "user" as const, actorUserId: userId, action: "library.copied", campaignId, targetType: "campaign", targetId: campaignId,
    after: { records: created.length, files: assets.size, storedBytes },
  }));
  const receipt: LibraryCopyReceipt = { created, creditsJournalId, campaignUpdatedAt: at, storedBytes };
  return { next, campaign, receipt };
}

export async function commitLibraryCopy(
  dependencies: ImageImportDependencies, request: FastifyRequest, plan: LibraryPlan, verifyReview: () => void,
) {
  const { store, broadcast } = dependencies;
  const { stage, upload, rollback } = beginImageImport(dependencies, request);
  const assets = new Map<string, MapAsset>();
  let storedBytes = 0;
  try {
    const { before } = await stage(plan.destinationId, async () => {
      for (const { item, source, name } of plan.entries) {
        if (source.kind !== "image") continue;
        if (request.raw.aborted) throw new Error("Copy cancelled before staging an image.");
        const asset = await copyImage(upload, plan.destinationId, source.row, name, storedBytes);
        assets.set(libraryKey(item), asset);
        storedBytes += asset.sizeBytes + (asset.renditions ?? []).reduce((sum, rendition) => sum + rendition.sizeBytes, 0);
      }
    });
    if (request.raw.aborted) throw new Error("Copy cancelled before commit.");
    if (assets.size) verifyReview();
    const { next, campaign, receipt } = makeCopies(before, plan, assets, storedBytes);
    store.replace(next);
    // A single ordinary campaign update refreshes each seat through its own
    // authorized snapshot. Neither the source nor private content is broadcast.
    broadcast(createEvent({ type: "campaign.updated", campaignId: campaign.id, actorUserId: plan.userId, targetId: campaign.id, payload: campaign }));
    return receipt;
  } catch (error) {
    await rollback();
    throw error;
  }
}
