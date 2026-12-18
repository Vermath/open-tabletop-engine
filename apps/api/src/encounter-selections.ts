import { isRecord } from "./route-input.js";
import { encounterThreatsForSystem } from "./system-catalog.js";

export function normalizedEncounterThreatSelections(value: unknown, systemId: string, availableIds?: ReadonlySet<string>): { ok: true; value: Array<{ id: string; count: number }> } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: [] };
  if (!Array.isArray(value) || value.length > 100) return { ok: false, error: "Encounter threats must be an array with at most 100 selections" };
  const catalogIds = availableIds ?? new Set(encounterThreatsForSystem(systemId).map((threat) => threat.id));
  const seen = new Set<string>();
  const threats: Array<{ id: string; count: number }> = [];
  for (const selection of value) {
    if (!isRecord(selection) || typeof selection.id !== "string" || selection.id.trim().length === 0 || selection.id.trim().length > 160) {
      return { ok: false, error: "Each encounter threat must include a valid id" };
    }
    const id = selection.id.trim();
    if (seen.has(id)) return { ok: false, error: "Encounter threat IDs must be unique" };
    if (!catalogIds.has(id)) return { ok: false, error: `Encounter threat ${id} does not exist in system ${systemId}` };
    const count = selection.count === undefined ? 1 : selection.count;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 99) {
      return { ok: false, error: "Encounter threat counts must be integers from 1 to 99" };
    }
    seen.add(id);
    threats.push({ id, count });
  }
  return { ok: true, value: threats };
}
