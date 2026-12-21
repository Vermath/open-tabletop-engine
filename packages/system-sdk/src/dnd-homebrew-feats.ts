import type { Actor } from "@open-tabletop/api-contracts";
import { DND_5E_SRD_ABILITIES } from "./dnd-standard-array.js";
import { DND_5E_SRD_SYSTEM_ID } from "./dnd-static-content.js";
import type { Dnd5eSrdFeat } from "./index.js";

export const DND_CUSTOM_FEATS_DATA_KEY = "dnd5eCustomFeats";

/** Only the pinned definition contributes an advancement choice. Never trust a stored ability budget. */
export function dnd5eSrdCustomAdvancementFeats(actor: Actor): Dnd5eSrdFeat[] {
  const entries = actor.data[DND_CUSTOM_FEATS_DATA_KEY];
  if (!Array.isArray(entries) || actor.systemId !== DND_5E_SRD_SYSTEM_ID) return [];
  const result: Dnd5eSrdFeat[] = [];
  for (const entry of entries) {
    if (entry?.type !== "feat" || typeof entry.id !== "string" || !entry.id.startsWith("campaign-item:") ||
        typeof entry.name !== "string" || !entry.name.trim() || typeof entry.summary !== "string" ||
        entry.provenance?.sourceKind !== "user" || entry.provenance?.systemId !== DND_5E_SRD_SYSTEM_ID ||
        entry.data?.customContentKind !== "feat" || entry.data.builderSchemaVersion !== "1.0.0" ||
        entry.data.category !== "general" || entry.data.grantedSkill || !Array.isArray(entry.data.prerequisites) ||
        entry.data.prerequisites.length || !Array.isArray(entry.data.benefits) || !entry.data.benefits.length) continue;
    const ability = entry.data.abilityIncrease;
    const minimumLevel = entry.data.minimumLevel ?? 4;
    if ((ability !== undefined && !DND_5E_SRD_ABILITIES.includes(ability)) ||
        !Number.isInteger(minimumLevel) || minimumLevel < 4 || minimumLevel > 20) continue;
    result.push({
      id: entry.id, name: entry.name, category: "general", summary: entry.summary,
      data: {
        prerequisite: { minimumLevel }, repeatable: entry.data.repeatable === true,
        abilityPoints: ability ? 1 : 0, ...(ability ? { abilityChoices: [ability] } : {}), maximumScore: 20,
      },
    });
  }
  return result;
}
