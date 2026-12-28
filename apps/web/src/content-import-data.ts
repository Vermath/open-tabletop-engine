import type { CampaignArchiveReview } from "@open-tabletop/api-contracts";
import type { ContentImportEntityKind, ContentImportSource, MapAsset } from "@open-tabletop/core";
import { recordValue, stringValue } from "./sheet-format.js";


export const contentImportAdapterPresets: Array<{
  id: ContentImportAdapterPresetId;
  label: string;
  description: string;
  adapterId?: string;
  sourceType: ContentImportSource["sourceType"];
  sourceName: string;
  license: ContentImportSource["license"];
}> = [
  {
    id: "manual",
    label: "Manual",
    description: "Create exactly the entities entered below as private table content.",
    sourceType: "manual",
    sourceName: "Web manual content import",
    license: { name: "User-provided private table content", usage: "private_home_game" }
  },
  {
    id: "csv_items",
    label: "CSV item list",
    description: "Use the configured columns. For other separators, set delimiter=semicolon or delimiter=tab.",
    adapterId: "csv-item-list-v1",
    sourceType: "adapter",
    sourceName: "CSV Item List Adapter",
    license: { name: "User-provided reusable item list", usage: "user_provided" }
  },
  {
    id: "markdown_handout",
    label: "Markdown handout",
    description: "Turn Markdown notes into a handout with heading-derived title fallback.",
    adapterId: "markdown-handout-v1",
    sourceType: "adapter",
    sourceName: "Markdown Handout Adapter",
    license: { name: "User-provided Markdown notes", usage: "user_provided" }
  },
  {
    id: "srd_json",
    label: "Open SRD JSON",
    description: "Parse legally reusable SRD JSON entries into private import entities.",
    adapterId: "open-srd-json-v1",
    sourceType: "adapter",
    sourceName: "Open SRD JSON Adapter",
    license: { name: "Open SRD-compatible content", usage: "srd", attribution: "Source-provided SRD attribution required" }
  }
];


export type ContentImportDraftEntity = {
  kind: ContentImportEntityKind;
  name: string;
  body: string;
  data?: Record<string, unknown>;
};


export type ContentImportPreviewSource = Partial<Omit<ContentImportSource, "submittedByUserId" | "submittedAt">>;

export type ContentImportAdapterPresetId = "manual" | "csv_items" | "markdown_handout" | "srd_json";

export type CsvImportConfig = {
  columns: string[];
  delimiter: string;
  kind: ContentImportEntityKind;
  skipHeader: boolean;
};


export function campaignArchiveTargetId(value: unknown): string | undefined {
  const archive = recordValue(value);
  const campaigns = recordValue(archive.data).campaigns;
  const firstCampaign = Array.isArray(campaigns) ? recordValue(campaigns[0]) : {};
  return stringValue(firstCampaign.id) ?? stringValue(recordValue(archive.manifest).campaignId);
}


const archiveLabels: Record<string, string> = {
  chat: "chat messages", aiMemory: "AI memory entries", contentImports: "import batches",
  pluginStorage: "plugin storage entries", tableClocks: "progress clocks", worldRelations: "world connections",
  campaignSessions: "sessions", dndRulesMutations: "D&D rules changes",
};

/** User-facing nouns for both the detailed review and the compact outcome. */
export function archiveRecordLabel(collection: string, count?: number): string {
  const plural = Object.hasOwn(archiveLabels, collection) ? archiveLabels[collection]!
    : collection.replace(/[A-Z]/g, (letter) => " " + letter.toLowerCase()).replace(/^ai /, "AI ");
  if (count !== 1) return plural;
  if (plural === "compendia") return "compendium";
  return plural.replace(/ies$/, "y").replace(/ches$/, "ch").replace(/s$/, "");
}

export function summarizeImport(result: CampaignImportResult): string {
  const collections = ["campaigns", "members", "scenes", "tokens", "actors", "journals", "handouts", "chat", "rolls", "combats", "contentImports"];
  const changed = [...new Set([...collections, ...Object.keys(result.counts)])]
    .map((collection) => [collection, result.counts[collection] ?? 0] as const).filter(([, count]) => count > 0);
  const summary = changed.slice(0, 5).map(([collection, count]) => `${count} ${archiveRecordLabel(collection, count)}`).join(", ");
  const suffix = result.assetFiles > 0 ? ` · ${result.assetFiles} ${archiveRecordLabel("assetFiles", result.assetFiles)}` : "";
  return (summary || (result.dryRun ? "No campaign records selected" : "No campaign records changed")) + suffix;
}


export function contentImportEntityData(kind: ContentImportEntityKind, body: string): Record<string, unknown> {
  const trimmedBody = body.trim();
  if (kind === "actor") {
    return {
      type: "npc",
      data: {
        notes: trimmedBody,
        hp: { current: 1, max: 1 }
      }
    };
  }
  if (kind === "item") {
    return {
      type: "loot",
      data: {
        notes: trimmedBody,
        quantity: 1
      }
    };
  }
  if (kind === "encounter") {
    return {
      summary: trimmedBody,
      tokenIds: [],
      difficulty: ""
    };
  }
  return {
    body: trimmedBody,
    visibility: "gm_only",
    tags: ["content-import"]
  };
}


export function contentImportPreviewSource(preset: (typeof contentImportAdapterPresets)[number], sourceName: string, sourceUrl: string, notes: string): ContentImportPreviewSource {
  return {
    sourceType: preset.sourceType,
    adapterId: preset.adapterId,
    sourceName: sourceName.trim() || preset.sourceName,
    sourceUrl: sourceUrl.trim() || undefined,
    notes: notes.trim() || preset.description,
    license: preset.license
  };
}


export function contentImportAdapterEntities(presetId: ContentImportAdapterPresetId, body: string, fallback: ContentImportDraftEntity, config: string): ContentImportDraftEntity[] {
  if (presetId === "manual") return fallback.name ? [fallback] : [];
  if (presetId === "markdown_handout") {
    const name = fallback.name || markdownTitle(body) || "Imported Markdown Handout";
    return body.trim() ? [{ kind: "handout", name, body }] : [];
  }
  if (presetId === "csv_items") return csvItemImportEntities(body, config);
  if (presetId === "srd_json") return srdJsonImportEntities(body, fallback.kind);
  return [];
}


export function markdownTitle(body: string): string | undefined {
  return body.split(/\r?\n/).map((line) => line.trim()).find((line) => line.startsWith("# "))?.replace(/^#+\s*/, "").trim();
}


export function csvItemImportEntities(body: string, config: string): ContentImportDraftEntity[] {
  const csvConfig = parseCsvImportConfig(config);
  const nameIndex = Math.max(0, csvConfig.columns.indexOf("name"));
  const bodyIndex = csvConfig.columns.includes("body") ? csvConfig.columns.indexOf("body") : csvConfig.columns.includes("notes") ? csvConfig.columns.indexOf("notes") : undefined;
  return parseDelimitedRows(body, csvConfig.delimiter)
    .map((parts) => parts.map((part) => part.trim()))
    .filter((parts) => parts.some(Boolean))
    .filter((parts, index) => !(csvConfig.skipHeader && index === 0 && parts[nameIndex]?.toLowerCase() === "name"))
    .filter((parts) => Boolean(parts[nameIndex]))
    .map((parts) => ({
      kind: csvConfig.kind,
      name: parts[nameIndex]!,
      body: (bodyIndex === undefined ? undefined : parts[bodyIndex]) || parts.filter((part, index) => index !== nameIndex && Boolean(part)).join(", ") || "Imported item"
    }));
}


/**
 * Parses delimiter-separated rows without truncating quoted delimiters,
 * escaped quotes, or line breaks. Content imports accept user-authored CSV,
 * so a simple line/substring split is not safe for otherwise valid files.
 */
export function parseDelimitedRows(body: string, delimiter: string, strict = false): string[][] {
  const separator = delimiter || ",";
  const input = body.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  const finishField = () => {
    row.push(field);
    field = "";
  };
  const finishRow = () => {
    finishField();
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < input.length;) {
    const character = input[index]!;
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        index += 2;
        continue;
      }
      if (character === '"') {
        quoted = false;
        index += 1;
        if (strict && index < input.length && !input.startsWith(separator, index) && !/[\r\n]/.test(input[index]!)) {
          throw new Error(`Unexpected text after the closing quote in row ${rows.length + 1}.`);
        }
        continue;
      }
      if (character === "\r" && input[index + 1] === "\n") {
        field += "\n";
        index += 2;
        continue;
      }
      field += character === "\r" ? "\n" : character;
      index += 1;
      continue;
    }

    if (character === '"' && field.trim().length === 0) {
      field = "";
      quoted = true;
      index += 1;
      continue;
    }
    if (strict && character === '"') throw new Error(`Unexpected quote in row ${rows.length + 1}.`);
    if (input.startsWith(separator, index)) {
      finishField();
      index += separator.length;
      continue;
    }
    if (character === "\n" || character === "\r") {
      finishRow();
      index += character === "\r" && input[index + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += character;
    index += 1;
  }

  if (strict && quoted) throw new Error(`Missing closing quote in row ${rows.length + 1}.`);
  if (field.length > 0 || row.length > 0) finishRow();
  return rows;
}


export function parseCsvImportConfig(config: string): CsvImportConfig {
  const trimmed = config.trim();
  const fields: Record<string, string> = {};
  // Split only before the next key. In "delimiter=;;kind=item" the
  // first semicolon is data. Preserve a literal tab even at end of input.
  for (const part of config.split(/;(?=\s*[\w-]+\s*=)/).filter((item) => item.includes("="))) {
    const [key = "", ...value] = part.split("=");
    const normalizedKey = key.trim().toLowerCase();
    const raw = value.join("=");
    if (normalizedKey === "delimiter") {
      const separator = raw.trim();
      if (/^ *\t *$/.test(raw) || /^(?:tab|\\t)$/i.test(separator)) fields.delimiter = "\t";
      else if (/^(?:semicolon|;|";"|';')$/i.test(separator)) fields.delimiter = ";";
      else fields.delimiter = separator.replace(/;$/, "");
    } else if (normalizedKey) fields[normalizedKey] = raw.trim().replace(/;$/, "");
  }
  const delimiter = fields.delimiter || ",";
  const columnsInput = fields.columns || (trimmed.includes("=") ? "name,body" : trimmed) || "name,body";
  const columns = columnsInput.split(columnsInput.includes("|") ? "|" : ",").map((column) => column.trim().toLowerCase()).filter(Boolean);
  const requestedKind = fields.kind;
  const kind = requestedKind && ["actor", "item", "journal", "handout", "encounter"].includes(requestedKind) ? (requestedKind as ContentImportEntityKind) : "item";
  return {
    columns: columns.length > 0 ? columns : ["name", "body"],
    delimiter,
    kind,
    skipHeader: fields.skipheader !== "false"
  };
}


export function srdJsonImportEntities(body: string, fallbackKind: ContentImportEntityKind): ContentImportDraftEntity[] {
  try {
    const parsed = JSON.parse(body) as unknown;
    const entries = Array.isArray(parsed) ? parsed : recordValue(parsed).entries;
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry) => {
      const record = recordValue(entry);
      const name = stringValue(record.name);
      if (!name) return [];
      const kind = ["actor", "item", "journal", "handout", "encounter"].includes(String(record.kind)) ? (record.kind as ContentImportEntityKind) : fallbackKind;
      const summary = stringValue(record.summary) ?? stringValue(record.body) ?? stringValue(record.description) ?? "Imported SRD entry";
      return [{ kind, name, body: summary }];
    });
  } catch {
    return [];
  }
}



export interface FailedAssetUpload {
  file: File;
  sceneId?: string;
  setAsBackground: boolean;
  folder: string;
  tags: string;
  message: string;
}


export type CampaignImportResult = {
  review?: CampaignArchiveReview;
  importedCampaignIds: string[];
  counts: Record<string, number>;
  conflicts: Array<{ collection: string; id: string }>;
  skippedConflicts?: Array<{ collection: string; id: string }>;
  assetFiles: number;
  dryRun?: boolean;
  importScope?: ArchiveImportScope;
  importCollections?: ArchiveImportCollection[];
  importWarnings?: string[];
  operation?: ArchiveImportOperationSummary;
};


export type ArchiveImportRollbackConflict = {
  collection: string;
  id: string;
  reason: "record_changed" | "asset_bytes_changed" | "reference_conflict";
};


export type ArchiveImportOperationSummary = {
  id: string;
  campaignIds: string[];
  status: "applied" | "partially_rolled_back" | "rolled_back";
  mode: "upsert" | "reject_conflicts" | "skip_conflicts";
  scope: ArchiveImportScope;
  collections: string[];
  createdAt: string;
  updatedAt: string;
  recordCount: number;
  assetFileCount: number;
  remainingRecordCount: number;
  remainingAssetFileCount: number;
  lastRollbackAt?: string;
  lastRollbackConflicts: ArchiveImportRollbackConflict[];
};


export type ArchiveImportRollbackPreview = ArchiveImportOperationSummary & {
  impact: {
    restoreRecords: number;
    deleteRecords: number;
    restoreAssetFiles: number;
    deleteAssetFiles: number;
  };
  conflicts: ArchiveImportRollbackConflict[];
};


export type ArchiveImportRollbackResult = {
  operation: ArchiveImportOperationSummary;
  rolledBackRecords: number;
  rolledBackAssetFiles: number;
  conflicts: ArchiveImportRollbackConflict[];
  campaignUpdatedAt?: string;
};


export type AssetLifecycleStatus = NonNullable<MapAsset["lifecycle"]>["status"];


export function normalizeAssetFolderPath(value?: string): string {
  return (value ?? "")
    .split(/[\\/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");
}


export function assetFolderParts(folder: string): string[] {
  return normalizeAssetFolderPath(folder).split("/").filter(Boolean);
}


export function assetFolderPathOptions(value?: string): string[] {
  const parts = assetFolderParts(value ?? "");
  return parts.map((_part, index) => parts.slice(0, index + 1).join("/"));
}


export function assetMatchesFolderFilter(asset: MapAsset, folderFilter: string): boolean {
  if (folderFilter === "all") return true;
  const folder = normalizeAssetFolderPath(asset.folder);
  return folder === folderFilter || folder.startsWith(`${folderFilter}/`);
}


export function assetFolderBreadcrumbsFor(folderFilter: string): Array<{ path: string; label: string }> {
  if (folderFilter === "all") return [];
  const parts = assetFolderParts(folderFilter);
  return parts.map((part, index) => ({
    path: parts.slice(0, index + 1).join("/"),
    label: part
  }));
}


export function childAssetFolderOptions(folderOptions: string[], currentFolder: string, assets: MapAsset[]): Array<{ path: string; label: string; count: number }> {
  const currentParts = currentFolder === "all" ? [] : assetFolderParts(currentFolder);
  const childPaths = new Map<string, string>();
  for (const folder of folderOptions) {
    const parts = assetFolderParts(folder);
    const isInCurrentFolder = currentParts.every((part, index) => parts[index] === part);
    if (!isInCurrentFolder || parts.length <= currentParts.length) continue;
    const childPath = parts.slice(0, currentParts.length + 1).join("/");
    childPaths.set(childPath, parts[currentParts.length] ?? childPath);
  }
  return [...childPaths.entries()]
    .map(([path, label]) => ({
      path,
      label,
      count: assets.filter((asset) => assetMatchesFolderFilter(asset, path)).length
    }))
    .sort((left, right) => left.path.localeCompare(right.path));
}


export type ArchiveImportScope = "all" | "assets_only" | "selected_collections";

export type ArchiveImportCollection = (typeof import("./archive-export-estimate.js").archiveImportCollectionOptions)[number]["id"];
