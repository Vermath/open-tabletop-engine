import { createHash } from "node:crypto";
import {
  libraryCopyLimits, type LibraryCopyDraft, type LibraryCopyKind, type LibraryCopyPreview, type LibraryItem,
} from "@open-tabletop/api-contracts";
import { isSceneDaylight, type ContentImportLicense, type EngineState, type Scene } from "@open-tabletop/core";
import { libraryKey, LibraryCopyError, type CopySource, type LibraryContext } from "./library-copy-catalog.js";
import { reviewEncounter } from "./library-copy-encounters.js";

export type PlannedCopy = { source: CopySource; item: LibraryItem; name: string; encounter?: ReturnType<typeof reviewEncounter> };
export type LibraryPlan = { destinationId: string; userId: string; entries: PlannedCopy[]; preview: LibraryCopyPreview };
const invalid = (message: string) => new LibraryCopyError(400, message);
const changed = () => new LibraryCopyError(409, "A campaign or selected record has changed. Reload the library and review your choices again.");
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();

function namesFor(state: EngineState, campaignId: string) {
  const names = new Set<string>();
  const key = (kind: LibraryCopyKind, name: string) => kind + ":" + clean(name).normalize("NFKC").toLowerCase();
  const add = (kind: LibraryCopyKind, rows: Array<{ campaignId: string; name?: string; title?: string; input?: { name: string } }>) => {
    for (const row of rows) if (row.campaignId === campaignId) names.add(key(kind, row.input?.name ?? row.title ?? row.name ?? ""));
  };
  add("scene", state.scenes);
  add("journal", state.journals);
  add("handout", state.handouts);
  add("encounter", state.encounters);
  add("table", state.rollableTables);
  add("deck", state.cardDecks);
  add("image", state.assets);
  return (kind: LibraryCopyKind, name: string, extension = "") => {
    const max = kind === "deck" ? 80 : kind === "table" ? 100 : 160;
    const base = clean(name);
    if (!base) throw invalid("Enter a name for each copy.");
    for (let number = 1; ; number++) {
      const suffix = (number === 1 ? "" : ` (${number})`) + extension;
      const candidate = base.slice(0, max - suffix.length).trimEnd() + suffix;
      const match = key(kind, candidate);
      if (names.has(match)) continue;
      names.add(match);
      return candidate;
    }
  };
}

/** Only reviewed map geometry crosses the campaign boundary. In particular, no
 * arbitrary metadata, vision memory, histories or actor ownership is retained. */
export function sceneTemplate(scene: Scene) {
  const { width, height, gridType, gridSize, visibilityMode, weather, daylight, gridOrigin } = scene;
  return {
    width, height, gridType, gridSize, visibilityMode,
    daylight: isSceneDaylight(daylight) ? daylight : undefined,
    gridOrigin: gridOrigin && { x: gridOrigin.x, y: gridOrigin.y },
    weather: weather && { kind: weather.kind, intensity: weather.intensity },
    metadata: {
      gridOverlayVisible: scene.metadata.gridOverlayVisible !== false && gridType !== "gridless",
      mapCalibrationComplete: scene.metadata.mapCalibrationComplete === true,
    },
    walls: scene.walls.map(({ x1, y1, x2, y2, kind, blocksVision, blocksVisionFrom, blocksMovement, open, locked, concealed }) =>
      ({ x1, y1, x2, y2, kind, blocksVision, blocksVisionFrom, blocksMovement, open, locked, concealed })),
    lights: scene.lights.map(({ x, y, radius, brightRadius, dimRadius, color, intensity, kind, magical, shadows, animation }) =>
      ({ x, y, radius, brightRadius, dimRadius, color, intensity, kind, magical, shadows, animation })),
  };
}

function licenseText(license: ContentImportLicense) {
  const lines = [license.name, license.usage, license.attribution].filter(Boolean);
  if (license.url && URL.canParse(license.url)) {
    const url = new URL(license.url);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) lines.push(license.url);
  }
  return lines.join(" · ");
}

/** Credit the work without disclosing a source campaign, user account, upload
 * filename, signed URL, batch notes or any unselected entity. */
function noticesFor(state: EngineState, sourceId: string) {
  const notices = new Map<string, Set<string>>();
  const add = (key: string, line: string) => {
    const prior = notices.get(key) ?? new Set();
    prior.add(line);
    notices.set(key, prior);
  };
  for (const batch of state.contentImports) {
    if (batch.campaignId !== sourceId || batch.status !== "applied") continue;
    const licenses = new Map(batch.entities.map((entity) => [entity.id, entity.provenance.license]));
    for (const record of batch.appliedRecords) {
      const kind = record.collection === "rollableTables" ? "table" : record.collection.slice(0, -1);
      const key = kind + ":" + record.id;
      add(key, licenseText(batch.source.license));
      const license = licenses.get(record.entityId);
      if (license) add(key, licenseText(license));
    }
  }
  return ({ item, source, name }: PlannedCopy) => {
    const key = libraryKey(item);
    if (source.kind === "scene") {
      const uvtt = source.row.metadata.universalVtt;
      if (uvtt && typeof uvtt === "object") {
        const { creator, software } = uvtt as Record<string, unknown>;
        if (typeof creator === "string" && creator.trim()) add(key, "Created by " + creator);
        if (typeof software === "string" && software.trim()) add(key, "Made with " + software);
      }
    }
    return [name + " · " + item.kind, ...notices.get(key) ?? []].join("\n");
  };
}

function reviewText(source: CopySource, selected: ReadonlyMap<string, string>) {
  switch (source.kind) {
    case "journal": {
      const labels = (source.row.links ?? []).flatMap((link) =>
        link.label && selected.has(link.targetType + ":" + link.targetId) ? ["Link · " + link.label] : []);
      return [source.row.body, ...labels].join("\n");
    }
    case "handout": return source.row.body;
    case "encounter": return "";
    case "deck": {
      const definition = source.row.input.contents;
      const faces = definition.kind === "standard" ? (definition.jokers ? "52 cards and two jokers" : "52 cards") :
        definition.cards.map((card) => [card.copies + " × " + card.name, card.symbol, card.text].filter(Boolean).join(" · ")).join("\n");
      return `Card back · ${source.row.input.back}\n${faces}`;
    }
    case "table": return source.row.entries.map(({ text, weight, link }) => {
      const result = weight + " × " + text;
      if (!link) return result;
      const journal = link.kind === "journal" && selected.get(libraryKey({ kind: "journal", id: link.id }));
      return result + (journal ? " · Journal · " + journal : " · Link omitted");
    }).join("\n");
    case "image": return "New image file with embedded metadata removed.";
    case "scene": {
      const { row } = source;
      const pins = (row.mapPins ?? []).flatMap((pin) =>
        selected.has(pin.targetType + ":" + pin.targetId) ? [`GM pin · ${pin.label} (${pin.x}, ${pin.y})`] : []);
      return [`${row.gridType} · ${row.gridSize} px · ${row.visibilityMode ?? "fog"}`, ...pins].join("\n");
    }
  }
}

export function prepareLibraryCopy(state: EngineState, context: LibraryContext, draft: LibraryCopyDraft): LibraryPlan {
  const { source, userId, catalog: { destination, items }, records } = context;
  if (!source || source.id !== draft.sourceCampaignId || source.updatedAt !== draft.expectedSourceUpdatedAt ||
      destination.updatedAt !== draft.expectedUpdatedAt) throw changed();
  const credit = clean(draft.credit);
  if (!credit || credit.length > libraryCopyLimits.credit) throw invalid("Add a source credit or an original work statement.");
  const byId = new Map(items.map((item) => [libraryKey(item), item]));
  const count = draft.selection.length;
  if (!count || count > libraryCopyLimits.records || new Set(draft.selection.map(libraryKey)).size !== count) throw invalid("Choose 1 to 40 different library items.");
  const uniqueName = namesFor(state, destination.id);
  let imageBytes = 0;
  const entries: PlannedCopy[] = draft.selection.map((choice) => {
    const key = libraryKey(choice);
    const item = byId.get(key);
    const record = records.get(key);
    if (!item || !record || choice.expectedUpdatedAt !== item.updatedAt) throw changed();
    let name = choice.name ?? item.name;
    let extension = "";
    if (record.kind === "image") {
      imageBytes += record.row.sizeBytes;
      name = name.replace(/\.(?:png|jpe?g|webp)$/i, "").replace(/[^\p{L}\p{N}._ -]/gu, "").replace(/^[. ]+|[. ]+$/g, "") || "Image";
      extension = record.row.mimeType === "image/png" ? ".png" : ".webp";
    }
    return {
      item, source: record, name: uniqueName(item.kind, name, extension),
      encounter: record.kind === "encounter" ? reviewEncounter(state, destination.id, record.row) : undefined,
    };
  });
  if (imageBytes > libraryCopyLimits.imageBytes) throw new LibraryCopyError(413, "Select at most 48 MiB of original images per copy.");
  const credits = {
    title: uniqueName("journal", "Library credits · " + entries[0]!.name),
    body: [credit, ...entries.map(noticesFor(state, source.id))].join("\n\n"),
  };
  if (credits.body.length > 100_000) throw new LibraryCopyError(413, "Choose fewer items so all license notices fit in the credits journal.");
  const selected = new Map(entries.map(({ item, name }) => [libraryKey(item), name]));
  const reviewed = entries.map(({ item, source, name, encounter }) => {
    const linked = item.dependencies.filter((target) => selected.has(libraryKey(target))).length;
    if (source.kind === "handout" && !source.row.body.trim() && !linked) throw invalid(`Select an image for “${name}” or remove this empty handout.`);
    return {
      id: item.id, kind: item.kind, name, linked, omitted: item.dependencies.length - linked,
      details: encounter?.template.summary ?? reviewText(source, selected), encounter: encounter?.preview,
    };
  });
  if (Buffer.byteLength(JSON.stringify(reviewed)) > 2 * 1024 * 1024) throw new LibraryCopyError(413, "Review fewer items at a time. The preview exceeds 2 MiB.");
  const identity = entries.map(({ item, source, encounter }) => [
    item,
    source.kind === "image" ? source.row.checksum : source.kind === "scene" ? sceneTemplate(source.row) : encounter,
  ]);
  const fingerprint = createHash("sha256").update(JSON.stringify([userId, source, destination, credits, identity, reviewed])).digest("hex");
  return { userId, destinationId: destination.id, entries, preview: { fingerprint, items: reviewed, credits, imageBytes } };
}
