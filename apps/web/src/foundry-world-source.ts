import { foundryItemTypes, foundryLimits, type FoundryDraft, type MapAsset } from "@open-tabletop/core";

type Kind = FoundryDraft["kind"];
export type Fields = Record<string, unknown>;
export type WorldSource = { files: string[]; documents: Array<{ kind: Kind; record: Fields; origin: string }>; ignored: string[] };

const collections: Record<string, Kind> = {
  scene: "scene", scenes: "scene", actor: "actor", actors: "actor", item: "item", items: "item",
  journal: "journal", journals: "journal", journalentry: "journal", journalentries: "journal",
  table: "rollable_table", tables: "rollable_table", rolltable: "rollable_table", rolltables: "rollable_table",
};

const cleanKey = (key: string) => key.replace(/[^a-zA-Z0-9_$.\-]/g, "?").slice(0, 100);
const recognized = (key: string) => Object.hasOwn(collections, key) ? collections[key] : undefined;
const wrappers = new Set(["world", "adventure", "adventures", "documents", "data"]);
export const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const number = (value: unknown, fallback = 0) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const sourceId = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_:-]{1,160}$/.test(value) ? value : undefined;
export const excludedRecord = (record: Fields) => "command" in record || "macro" in record || "password" in record ||
  record.type === "script" || record.type === "chat" || record.documentName === "Macro" || record.documentName === "User";

function detect(record: Fields): Kind | undefined {
  const label = record.documentName ?? record.documentType ?? record.type;
  const explicit = typeof label === "string" && recognized(label.toLowerCase());
  if (explicit) return explicit;
  if (record.width !== undefined && record.height !== undefined && ("grid" in record || "walls" in record || "tokens" in record || "background" in record)) return "scene";
  if (Array.isArray(record.results)) return "rollable_table";
  if (Array.isArray(record.pages) || typeof record.content === "string") return "journal";
  if (record.type === "npc" || record.type === "character" || record.type === "vehicle" || record.type === "group") return "actor";
  if (record.type === "backpack" || foundryItemTypes.some((type) => record.type === type)) return "item";
}

function collect(source: WorldSource, value: unknown, origin: string, hint?: Kind, depth = 0) {
  if (depth > 4) throw new Error("Use a single world, Adventure or document collection without nested wrappers.");
  if (Array.isArray(value)) {
    value.forEach((item, index) => collect(source, item, origin + "[" + (index + 1) + "]", hint, depth + 1));
    return;
  }
  const record = fields(value);
  if (source.documents.length + source.ignored.length >= foundryLimits.documents) throw new Error("Choose up to 1,000 documents per review.");
  if (record.$$indexCreated || record.$$indexRemoved || record.$$deleted === true) return;
  if (excludedRecord(record)) {
    source.ignored.push(origin + " contains a macro or account record");
    return;
  }
  const kind = detect(record) ?? hint;
  const keys = Object.keys(record);
  // Some exporters wrap their collection or document in a named key even
  // when the filename already supplies its type, e.g. actors.json {actors: […]}.
  const nested = keys.some((key) => recognized(key.toLowerCase()) || wrappers.has(key.toLowerCase()));
  if (kind && (record.name || !nested || "system" in record)) {
    source.documents.push({ kind, record, origin });
    return;
  }
  if (!nested) {
    source.ignored.push(origin + " has no supported document type");
    return;
  }
  for (const key of keys) {
    const field = key.toLowerCase();
    const childKind = recognized(field);
    const location = origin + "." + cleanKey(key);
    if (childKind || wrappers.has(field)) {
      collect(source, record[key], location, childKind ?? (field === "data" ? kind : undefined), depth + 1);
    } else {
      if (source.documents.length + source.ignored.length >= foundryLimits.documents) throw new Error("Choose up to 1,000 documents per review.");
      source.ignored.push(location);
    }
  }
}

function parseFile(name: string, body: string): unknown {
  if (!body.trim() || body.includes("\u0000")) throw new Error(name + " must contain exported UTF-8 JSON text.");
  try { return JSON.parse(body); } catch { /* Try one document per line. */ }
  const documents: unknown[] = [];
  const revisions = new Map<string, Fields>();
  let index = 0;
  for (const raw of body.split(/\r?\n/)) {
    index++;
    if (!raw.trim()) continue;
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new Error(`${name} has invalid JSON at line ${index}. Choose an exported JSON document or one complete object per line.`); }
    const record = fields(value);
    if (record.$$indexCreated || record.$$indexRemoved) continue;
    // Legacy text collections can contain several revisions and deletion markers.
    if (typeof record._id === "string" && /\.db$/i.test(name)) {
      if (record.$$deleted === true) revisions.delete(record._id);
      else revisions.set(record._id, record);
    } else if (!record.$$deleted) documents.push(value);
    if (documents.length + revisions.size > foundryLimits.documents) throw new Error("Choose up to 1,000 documents per review.");
  }
  return [...documents, ...revisions.values()];
}

export async function readFoundryFiles(files: Array<Pick<File, "name" | "size" | "text">>, signal: AbortSignal): Promise<WorldSource> {
  signal.throwIfAborted();
  if (!files.length || files.length > foundryLimits.files || files.reduce((sum, file) => sum + file.size, 0) > foundryLimits.bytes) {
    throw new Error("Choose up to 30 files with a combined size of 8 MiB or less.");
  }
  const source: WorldSource = { files: [], documents: [], ignored: [] };
  let bytes = 0;
  for (const file of files) {
    if (!/\.(?:json|ndjson|jsonl|db)$/i.test(file.name)) throw new Error("Choose .json, .ndjson, .jsonl or a legacy text .db export.");
    const body = (await file.text()).replace(/^\uFEFF/, "");
    signal.throwIfAborted();
    bytes += new TextEncoder().encode(body).byteLength;
    if (bytes > foundryLimits.bytes) throw new Error("Keep the selected exports under 8 MiB combined.");
    const basename = file.name.replace(/\.[^.]+$/, "").toLowerCase();
    source.files.push(file.name);
    if (/^(?:macros?|users?|modules?|scripts?|chat|messages?)$/.test(basename)) {
      source.ignored.push(file.name);
      continue;
    }
    collect(source, parseFile(file.name, body), file.name, recognized(basename));
  }
  if (!source.documents.length) throw new Error("No supported documents found. Export scenes, actors, items, journals or roll tables. A package manifest by itself has no playable records.");
  return source;
}

const named: Record<string, string> = { amp: "&", apos: "'", quot: '"', nbsp: " ", lt: "‹", gt: "›" };

/** Read rich text as inert text. No document, image or URL is opened to extract it. */
export function plainText(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|template|svg|iframe|object|noscript)\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .replace(/<\/?(?:p|h[1-6]|br|hr|li|div|tr|blockquote|section)\b[^<>]*>/gi, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
      if (!code.startsWith("#")) return Object.hasOwn(named, code) ? named[code]! : whole;
      const point = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : "";
    })
    .replace(/@\w+\[[^\[\]]*\](?:\{([^{}]+)\})?/g, "$1")
    .replace(/!\[([^\[\]]*)\]\s*\([^()]*\)/g, "$1")
    .replace(/\[\[[^\[\]]*\]\]/g, "")
    .replace(/\b(?:javascript:|vbscript:|data:(?:[\w.+-]+\/|;|,))\S*/gi, "")
    .replace(/</g, "‹").replace(/>/g, "›")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export class ReviewNotes {
  readonly unsupported = new Set<string>();
  readonly warnings = new Set<string>();

  fields(record: Fields, prefix: string, keys: string[]) {
    for (const key of Object.keys(record)) if (!keys.includes(key)) this.unsupported.add(prefix + cleanKey(key));
  }

  warn(message: string) { this.warnings.add(message); }

  text(value: unknown, path: string, max: number) {
    const cleaned = plainText(value);
    if (cleaned.length > max) this.warn(`${path} shortened to ${max.toLocaleString("en-US")} characters.`);
    if (typeof value === "string" && /<img\b|<script\b|@\w+\[|\[\[|!\[/i.test(value)) this.warn(path + " converted to plain text. Embedded media, macros and rolls were omitted.");
    return cleaned.slice(0, max);
  }
}

export type MediaReference = { key: string; name: string; assetId?: string; uses: Set<string> };
export type WorldChoices = {
  subtractPadding: boolean; walls: boolean; lights: boolean; tokens: boolean; tiles: boolean;
  links: ReadonlyMap<string, string>;
};
export const defaultWorldChoices: WorldChoices = { subtractPadding: true, walls: true, lights: true, tokens: true, tiles: true, links: new Map() };

export function availableWorldArt(assets: MapAsset[], campaignId: string) {
  return assets.filter((asset) => asset.campaignId === campaignId && asset.storage && asset.security?.status === "clean" &&
    asset.mimeType.startsWith("image/") && (!asset.lifecycle || asset.lifecycle.status === "active") &&
    (!asset.lifecycle?.expiresAt || Date.parse(asset.lifecycle.expiresAt) > Date.now()));
}

export type ArtResolver = (value: unknown, use: string, notes: ReviewNotes) => string | undefined;
export function resolveWorldArt(assets: MapAsset[], overrides: WorldChoices["links"]) {
  const media = new Map<string, MediaReference>();
  const byName = new Map<string, MapAsset[]>();
  for (const asset of assets) {
    const key = asset.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), asset]);
  }
  const resolve: ArtResolver = (value, use, notes) => {
    if (typeof value !== "string" || !value.trim()) return;
    if (value.length > 2048 || /^(?:data|javascript|blob):/i.test(value)) {
      notes.warn("Inline or unsupported media was skipped.");
      return;
    }
    const key = value.split(/[?#]/)[0]!.replaceAll("\\", "/");
    let name = key.split("/").at(-1) || "Unnamed image";
    try { name = decodeURIComponent(name); } catch { /* Keep malformed filenames as text. */ }
    const matching = byName.get(name.trim().toLowerCase());
    const chosen = overrides.get(key) ?? (matching?.length === 1 ? matching[0]!.id : "");
    const assetId = assets.some((asset) => asset.id === chosen) ? chosen : undefined;
    const reference = media.get(key) ?? { key, name, assetId, uses: new Set<string>() };
    reference.uses.add(use);
    media.set(key, reference);
    if (!assetId) notes.warn(`Missing art “${name}”. Import will omit the image.`);
    return assetId;
  };
  return { resolve, media };
}
