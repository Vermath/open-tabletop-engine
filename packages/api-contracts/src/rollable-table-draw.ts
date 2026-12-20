import type { RollableTable } from "./domain-types.js";

export const rollableTableLimits = { rows: 100, weight: 10_000, text: 500, unique: 6, linked: 2 } as const;
export function tableResultKey({ text }: { text: string }) {
  return text.trim().normalize("NFC");
}

export type LinkedTable = { tableId: string; expectedUpdatedAt: string };

/** The original single draw needs only an audience. Multi-result draws are
 * bound to the precise definitions reviewed by the seat. */
export type RollableTableDraw = { visibility: RollableTable["visibility"] } & (
  | { count?: never; linked?: never; expectedUpdatedAt?: never }
  | { count: number; expectedUpdatedAt: string; linked?: never }
  | { linked: LinkedTable[]; expectedUpdatedAt: string; count?: never }
);

const visibility = { type: "string", enum: ["public", "gm_only"] };
const expectedUpdatedAt = { type: "string", format: "date-time" };
const form = (properties: Record<string, unknown>) => ({
  type: "object", additionalProperties: false, required: Object.keys(properties), properties,
});

export const rollableTableDrawSchema = {
  oneOf: [
    form({ visibility }),
    form({ visibility, expectedUpdatedAt, count: {
      type: "integer", minimum: 2, maximum: rollableTableLimits.unique, description: "Distinct weighted results without replacement.",
    } }),
    form({ visibility, expectedUpdatedAt, linked: {
      type: "array", minItems: 1, maxItems: rollableTableLimits.linked,
      description: "Draw once from the primary table and once from each additional table, in order.",
      items: form({ tableId: { type: "string", minLength: 1, maxLength: 256 }, expectedUpdatedAt }),
    } }),
  ],
};
