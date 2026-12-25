import type { CompendiumProvenance, DndCustomContentKind, Timestamps } from "./domain-types.js";
import { dndCustomContentKinds } from "./domain-types.js";
import { arrayOf, schemaRef } from "./openapi-helpers.js";

/** One class, spell, monster or other option exactly as the builder saves it. */
export interface RulebookDraft {
  kind: DndCustomContentKind;
  name: string;
  summary: string;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  license: CompendiumProvenance["license"];
  data: Record<string, unknown>;
}

export interface RulebookEntry extends Timestamps {
  id: string;
  draft: RulebookDraft;
}

/** A book belongs to the person who saved it, not to one campaign. */
export interface StoredRulebook extends Timestamps {
  id: string;
  ownerUserId: string;
  systemId: string;
  name: string;
  description?: string;
}

export interface StoredRulebookEntry extends RulebookEntry {
  bookId: string;
}

/** On a campaign library entry that came from a book. Characters never carry it. */
export interface RulebookStamp {
  bookId: string;
  bookName: string;
  entryId: string;
  /** The book entry's revision when it was copied. */
  entryUpdatedAt: string;
  /** Changed in this campaign, so updating the book leaves it alone. */
  edited?: true;
}

export interface RulebookInfo {
  id: string;
  name: string;
  description?: string;
  /** False when somebody else owns the book, or it isn't on this server any more. */
  owned: boolean;
  /** The book was deleted from the server. Its entries here can go into another book. */
  deleted?: true;
  updatedAt?: string;
  counts: Partial<Record<DndCustomContentKind, number>>;
  /** Present while the book is on in this campaign. */
  campaign?: { entries: number; edited: number; added: number; changed: number; removed: number };
}

export interface RulebookList { campaignUpdatedAt: string; books: RulebookInfo[] }
export interface RulebookDetails extends RulebookInfo { entries: RulebookEntry[] }

export interface RulebookCreate {
  name: string;
  description?: string;
  /** Campaign library entries to put in the book. They stay in this campaign as part of it. */
  itemIds: string[];
  expectedUpdatedAt: string;
}
export interface RulebookPatch {
  expectedUpdatedAt: string;
  name?: string;
  description?: string;
  /** Add these campaign entries, or save this campaign's version of ones already in the book. */
  itemIds?: string[];
  removeEntryIds?: string[];
}
export interface RulebookCampaignReceipt {
  book?: RulebookInfo;
  campaignUpdatedAt: string;
  added: number;
  changed: number;
  removed: number;
  /** Left alone because this campaign changed them. */
  kept: number;
}

export const rulebookEntryLimit = 5_000;
const id = { type: "string", minLength: 1, maxLength: 200 };
const ids = (minItems: number) => ({ type: "array", items: id, minItems, maxItems: rulebookEntryLimit, uniqueItems: true });
const revision = { type: "string", format: "date-time" };
const count = { type: "integer", minimum: 0 };
const name = { type: "string", minLength: 1, maxLength: 160, pattern: "\\S" };
const description = { type: "string", maxLength: 2_000 };
const info = {
  id, name: { type: "string" }, description: { type: "string" }, owned: { type: "boolean" }, deleted: { type: "boolean" }, updatedAt: revision,
  counts: { type: "object", additionalProperties: false, properties: Object.fromEntries(dndCustomContentKinds.map((kind) => [kind, count])) },
  campaign: {
    type: "object", additionalProperties: false, required: ["entries", "edited", "added", "changed", "removed"],
    properties: { entries: count, edited: count, added: count, changed: count, removed: count },
  },
};
const infoRequired = ["id", "name", "owned", "counts"];

export const rulebookSchemas = {
  RulebookInfo: { type: "object", additionalProperties: false, required: infoRequired, properties: info },
  RulebookEntry: {
    type: "object", additionalProperties: false, required: ["id", "draft", "createdAt", "updatedAt"],
    properties: { id, draft: schemaRef("DndCustomContentDraft"), createdAt: revision, updatedAt: revision },
  },
  RulebookList: {
    type: "object", additionalProperties: false, required: ["campaignUpdatedAt", "books"],
    properties: { campaignUpdatedAt: revision, books: arrayOf(schemaRef("RulebookInfo")) },
  },
  RulebookDetails: {
    type: "object", additionalProperties: false, required: [...infoRequired, "entries"],
    properties: { ...info, entries: arrayOf(schemaRef("RulebookEntry")) },
  },
  RulebookCreate: {
    type: "object", additionalProperties: false, required: ["name", "itemIds", "expectedUpdatedAt"],
    properties: { name, description, itemIds: ids(1), expectedUpdatedAt: revision },
  },
  RulebookPatch: {
    type: "object", additionalProperties: false, required: ["expectedUpdatedAt"],
    properties: { expectedUpdatedAt: revision, name, description, itemIds: ids(1), removeEntryIds: ids(1) },
  },
  RulebookCampaignReceipt: {
    type: "object", additionalProperties: false, required: ["campaignUpdatedAt", "added", "changed", "removed", "kept"],
    properties: { book: schemaRef("RulebookInfo"), campaignUpdatedAt: revision, added: count, changed: count, removed: count, kept: count },
  },
};
