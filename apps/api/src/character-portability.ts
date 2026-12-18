import { cloneRecord, hashStableJson } from "./stable-json.js";
import type { CharacterExport, CharacterFile, CharacterImportDraft, CharacterImportPreview } from "@open-tabletop/api-contracts";
import { createTimestamped, projectCharacterDraft, type Actor, type Item } from "@open-tabletop/core";
import type { CharacterImportInput, CharacterImportResult, CharacterTemplate } from "@open-tabletop/system-sdk";
import { characterImportForSystem, compendiumEntryForSystem, systemSheet } from "./system-catalog.js";

export function createTemplateItems(campaignId: string, actor: Actor, template: Pick<CharacterTemplate, "systemId" | "items">): Item[] {
  return template.items.flatMap((templateItem) => {
    const entry = compendiumEntryForSystem(template.systemId, templateItem.entryId);
    if (!entry || entry.type === "condition") return [];
    const data = {
      ...cloneRecord(entry.data),
      ...(templateItem.data ? cloneRecord(templateItem.data) : {}),
      compendiumId: entry.id,
      quantity: templateItem.quantity ?? 1,
    };
    return [createTimestamped("itm", {
      campaignId, systemId: template.systemId, actorId: actor.id, type: entry.type, name: entry.name, data,
    }) satisfies Item];
  });
}

/** Only catalog identifiers leave the campaign, never custom descriptions, grants or asset URLs. */
export function exportCharacter(
  actor: Actor, items: Item[], sheetData: Record<string, unknown>,
): CharacterExport {
  const warnings: string[] = [];
  const systemId = actor.systemId;
  const entries = items.flatMap((item) => {
    const id = item.data.compendiumId;
    if (item.systemId !== systemId || item.actorId !== actor.id || item.campaignId !== actor.campaignId ||
        typeof id !== "string" || compendiumEntryForSystem(systemId, id)?.type !== item.type) return [];
    return [{ entryId: id, quantity: item.data.quantity ?? 1, equipped: item.data.equipped }];
  });
  const { draft, omitted } = projectCharacterDraft({
    name: actor.name, data: actor.data, items: entries, calculated: sheetData
  }, systemId);
  draft.conditions = draft.conditions.filter((id) => compendiumEntryForSystem(systemId, id)?.type === "condition");
  const skipped = items.length - draft.items.length;
  if (skipped) warnings.push(`${skipped} item${skipped === 1 ? "" : "s"} left out. Only supported catalog entries can move between games.`);
  if (Array.isArray(actor.data.conditions) && actor.data.conditions.length !== draft.conditions.length) {
    warnings.push("Conditions outside the destination catalog are left out.");
  }
  if (items.some((item) => item.data.attuned || item.data.uses || item.data.charges)) {
    warnings.push("Attunement, charges and remaining item uses must be set again at the new table.");
  }
  if (omitted.includes("condition levels")) warnings.push("Check stacked conditions again after importing. Only the condition names are carried across.");
  if (omitted.length) warnings.push("Some system or campaign fields are outside this format. Keep the original sheet for reference.");
  return { file: { format: "open-tabletop.character", version: 1, systemId, ...draft }, warnings };
}

const displayNames: Record<string, string> = {
  armorClass: "Armor Class", proficiencyBonus: "Proficiency bonus", effectiveSpeed: "Speed",
  hp: "Hit points", hitDice: "Hit dice", spellSlots: "Spell slots", xp: "Experience points"
};

function label(key: string): string {
  return displayNames[key] ?? (key.charAt(0).toUpperCase() + key.slice(1).replace(/[A-Z]/g, (letter) => " " + letter.toLowerCase()));
}

function displayFields(draft: CharacterImportDraft): Map<string, string> {
  const values = new Map<string, string>();
  function visit(key: string, value: unknown) {
    if (Array.isArray(value)) {
      values.set(key, value.join(", ") || "None");
    } else if (value && typeof value === "object") {
      for (const [child, entry] of Object.entries(value)) visit(key + " · " + label(child), entry);
    } else if (value !== undefined) {
      values.set(key, String(value));
    }
  }
  for (const [key, value] of Object.entries({ ...draft.data, ...draft.calculated })) visit(label(key), value);
  visit("Items", draft.items.map(({ entryId, quantity, equipped }) => `${entryId} ×${quantity}${equipped ? " (equipped)" : ""}`));
  visit("Conditions", draft.conditions);
  return values;
}

function compareFields(source: CharacterImportDraft, result: CharacterFile): CharacterImportPreview["fields"] {
  const before = displayFields(source);
  const after = displayFields(result);
  return Array.from(new Set([...before.keys(), ...after.keys()]), (label) => ({
    label, source: before.get(label), result: after.get(label)
  }));
}

/** Build the exact actor and inventory used by commit. A rehearsal touches no campaign records. */
export function prepareCharacterImport(
  campaignId: string, systemId: string, ownerUserId: string | undefined, input: CharacterImportInput, reviewed: boolean,
): { error: string } | { actor: Actor; items: Item[]; imported: CharacterImportResult; preview?: CharacterImportPreview } {
  let source: CharacterImportDraft | undefined;
  let omitted: string[] = [];
  if (reviewed) {
    try {
      const result = projectCharacterDraft(input, systemId);
      source = result.draft;
      omitted = result.omitted;
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Invalid character data." };
    }
  }
  const imported = characterImportForSystem(systemId, source ?? input);
  if (source?.data.feats) imported.data.feats = source.data.feats;
  if (typeof source?.data.xp === "number") imported.data.xp = Math.max(0, Math.floor(source.data.xp));
  const actor = createTimestamped("act", {
    campaignId, systemId: imported.systemId, ownerUserId, type: imported.actorType,
    name: imported.name, data: structuredClone(imported.data), permissions: {}
  }) satisfies Actor;
  const items = createTemplateItems(campaignId, actor, imported);
  if (!source) return { actor, items, imported };

  // Unsupported ids and condition references can disappear during normalization.
  // Match by catalog id and occurrence instead of letting their positions drift.
  const pending = [...source.items];
  for (const item of items) {
    const index = pending.findIndex((row) => row.entryId === item.data.compendiumId);
    if (index === -1) continue;
    const [row] = pending.splice(index, 1);
    if (row?.equipped !== undefined && item.type !== "spell") item.data.equipped = row.equipped;
  }

  let file: CharacterFile;
  try {
    const sheet = systemSheet(actor, items);
    file = exportCharacter(actor, items, sheet.data).file;
  } catch {
    return { error: "The resulting character exceeds the portable format limits. Reduce the number of entries and review again." };
  }
  const warnings = [...imported.warnings];
  if (omitted.length) warnings.push("Some unrecognized fields were left out of the character.");
  const fields = compareFields(source, file);
  const reviewHash = hashStableJson({ campaignId, source, file, warnings });
  const preview: CharacterImportPreview = { file, warnings, fields, reviewHash };
  return { actor, items, imported, preview };
}
