// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
export interface CharacterImportDraft {
  name: string;
  data: Record<string, unknown>;
  items: {
    entryId: string;
    quantity: number;
    equipped?: boolean;
    /** Positions in this file's item list. No table IDs travel with a character. */
    parentIndex?: number;
    ammunitionIndex?: number;
    spellcastingClass?: string;
    prepared?: boolean;
  }[];
  conditions: string[];
  /** Comparison only. Never used to change a rule or grant a GM override. */
  calculated: { armorClass?: number; proficiencyBonus?: number; effectiveSpeed?: number };
}

export interface CharacterFile extends CharacterImportDraft {
  format: "open-tabletop.character";
  version: 1;
  systemId: string;
}

export interface CharacterExport {
  file: CharacterFile;
  warnings: string[];
}

export interface CharacterImportPreview extends CharacterExport {
  reviewHash: string;
  fields: { label: string; source?: string; result?: string }[];
}

const text = { type: "string" } as const;
const transfer = {
  name: { ...text, minLength: 1, maxLength: 120 },
  data: { type: "object", additionalProperties: true },
  items: {
    type: "array", maxItems: 256, items: {
      type: "object", additionalProperties: false, required: ["entryId", "quantity"],
      properties: {
        entryId: text, quantity: { type: "integer", minimum: 1, maximum: 9999 }, equipped: { type: "boolean" },
        parentIndex: { type: "integer", minimum: 0, maximum: 255 }, ammunitionIndex: { type: "integer", minimum: 0, maximum: 255 },
        spellcastingClass: text, prepared: { type: "boolean" }
      }
    }
  },
  conditions: { type: "array", maxItems: 64, items: text },
  calculated: {
    type: "object", additionalProperties: false,
    properties: { armorClass: { type: "number" }, proficiencyBonus: { type: "number" }, effectiveSpeed: { type: "number" } }
  }
} as const;
const exported = {
  file: { $ref: "#/components/schemas/CharacterFile" },
  warnings: { type: "array", items: text }
} as const;
export const characterPortabilitySchemas = {
  CharacterImportDraft: {
    type: "object", additionalProperties: false, required: Object.keys(transfer), properties: transfer
  },
  CharacterFile: {
    type: "object", additionalProperties: false, required: ["format", "version", "systemId", ...Object.keys(transfer)],
    properties: { format: { type: "string", enum: ["open-tabletop.character"] }, version: { type: "integer", enum: [1] }, systemId: text, ...transfer }
  },
  CharacterExport: {
    type: "object", additionalProperties: false, required: ["file", "warnings"], properties: exported
  },
  CharacterImportPreview: {
    type: "object", additionalProperties: false, required: ["file", "warnings", "reviewHash", "fields"],
    properties: {
      ...exported, reviewHash: text,
      fields: {
        type: "array", items: {
          type: "object", additionalProperties: false, required: ["label"],
          properties: { label: text, source: text, result: text }
        }
      }
    }
  }
} as const;
