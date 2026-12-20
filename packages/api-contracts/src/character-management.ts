// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
export interface CharacterAdvancementEntry {
  id: string;
  recordedAt: string;
  title: string;
  choices: string[];
  changes: { label: string; before: string; after: string }[];
  addedSpells: string[];
  updatedSpells: string[];
  undoneAt?: string;
  /** Imported summaries cannot authorize new commands. */
  fromArchive?: boolean;
}

export interface UndoCharacterAdvancement {
  entryId: string;
  expectedUpdatedAt: string;
}

export interface CharacterAdvancementHistory {
  actorId: string;
  entries: CharacterAdvancementEntry[];
  olderCount: number;
  undo?: UndoCharacterAdvancement;
  undoUnavailable?: string;
}

/** Private database row. Only a projected history can leave the host. */
export interface StoredCharacterHistory {
  id: string;
  campaignId: string;
  actorId: string;
  systemId: string;
  createdAt: string;
  updatedAt: string;
  entries: CharacterAdvancementEntry[];
  olderCount: number;
  checkpoint?: {
    entryId: string;
    afterRevision: string;
    afterHash: string;
    data: Record<string, unknown>;
    spells: { id: string; name: string; data: Record<string, unknown> }[];
    createdSpellIds: string[];
  };
}

export interface CharacterDuplicatePreview {
  actorId: string;
  expectedUpdatedAt: string;
  reviewHash: string;
  sourceName: string;
  itemCount: number;
  warnings: string[];
}

export interface DuplicateCharacter {
  expectedUpdatedAt: string;
  reviewHash: string;
  name: string;
}

/** Refresh the live sheet after a write. Never replay a private sheet in this receipt. */
export interface CharacterChangeReceipt {
  actorId: string;
  updatedAt: string;
  itemCount: number;
}

const text = { type: "string" } as const;
const count = { type: "integer", minimum: 0 } as const;
const labels = { type: "array", items: text } as const;
const undo = {
  type: "object", additionalProperties: false, required: ["entryId", "expectedUpdatedAt"],
  properties: { entryId: text, expectedUpdatedAt: text },
} as const;

export const characterManagementSchemas = {
  CharacterAdvancementHistory: {
    type: "object", additionalProperties: false, required: ["actorId", "entries", "olderCount"],
    properties: {
      actorId: text, olderCount: count, undo, undoUnavailable: text,
      entries: {
        type: "array", maxItems: 32, items: {
          type: "object", additionalProperties: false,
          required: ["id", "recordedAt", "title", "choices", "changes", "addedSpells", "updatedSpells"],
          properties: {
            id: text, recordedAt: text, title: text, choices: labels, addedSpells: labels, updatedSpells: labels,
            undoneAt: text, fromArchive: { type: "boolean" },
            changes: {
              type: "array", items: {
                type: "object", additionalProperties: false, required: ["label", "before", "after"],
                properties: { label: text, before: text, after: text },
              },
            },
          },
        },
      },
    },
  },
  UndoCharacterAdvancement: undo,
  CharacterDuplicatePreview: {
    type: "object", additionalProperties: false,
    required: ["actorId", "expectedUpdatedAt", "reviewHash", "sourceName", "itemCount", "warnings"],
    properties: { actorId: text, expectedUpdatedAt: text, reviewHash: text, sourceName: text, itemCount: count, warnings: labels },
  },
  DuplicateCharacter: {
    type: "object", additionalProperties: false, required: ["expectedUpdatedAt", "reviewHash", "name"],
    properties: { expectedUpdatedAt: text, reviewHash: text, name: { ...text, minLength: 1, maxLength: 120 } },
  },
  CharacterChangeReceipt: {
    type: "object", additionalProperties: false, required: ["actorId", "updatedAt", "itemCount"],
    properties: { actorId: text, updatedAt: text, itemCount: count },
  },
} as const;
