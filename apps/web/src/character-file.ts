import type { CharacterFile, CharacterImportDraft } from "@open-tabletop/api-contracts";
import { canTranslateCharacterFile, projectCharacterDraft } from "@open-tabletop/core";
import { parseCharacterImportJson } from "./character-import.js";

export const maxCharacterFileBytes = 2 * 1024 * 1024;
export interface CharacterFileSource {
  draft: CharacterImportDraft;
  format: string;
  warnings: string[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function fieldKey(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

function numeric(value: unknown, key: string): number {
  if (typeof value === "string" && /^[-+]?\d+(\.\d+)?$/.test(value.trim())) value = Number(value.trim());
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Enter a number for ${key}. Formulas cannot be imported.`);
  return value;
}

function readCsv(text: string): Record<string, string>[] {
  // One header and one character. Quoted fields may contain commas, quotes or newlines.
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  for (let index = 0; index <= text.length; index++) {
    const c = text[index] ?? "\n";
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[index + 1] === '"') { field += '"'; index++; }
      else { quoted = false; closed = true; }
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(field.trim());
      if (row.length > 128) throw new Error("Use up to 128 character columns.");
      closed = false;
      field = "";
      if (c !== ",") {
        if (row.some(Boolean)) rows.push(row);
        if (rows.length > 2) throw new Error("CSV needs one header and exactly one character row.");
        row = [];
      }
    } else if (c === '"' && !field.trim() && !closed) {
      field = "";
      quoted = true;
    } else if (c === '"' || (closed && c.trim())) {
      throw new Error("Check CSV quotes. Double a quote inside a quoted cell.");
    } else {
      field += c;
    }
  }
  if (quoted) throw new Error("Close the quoted CSV field.");
  const [headers, cells] = rows;
  if (!headers || !cells || headers.length !== cells.length || !headers.every((key) => fieldKey(key))) {
    throw new Error("CSV needs one header and one character row with the same number of columns.");
  }
  return headers.map((name, i) => ({ name, current: cells[i]! }));
}

const abilityNames = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const aliases: Record<string, string> = {
  charactername: "name", charname: "name", classname: "class", race: "species", baselevel: "level",
  hitpoints: "hp", hitpointsmax: "hpmax", maxhp: "hpmax", hpcurrent: "hp", currenthp: "hp",
  ac: "armorClass", armorclass: "armorClass", armourclass: "armorClass", pb: "proficiencyBonus", proficiencybonus: "proficiencyBonus",
  ...Object.fromEntries(abilityNames.map((name) => [name.slice(0, 3), name]))
};

export function characterCsvExample(systemId: string) {
  if (systemId === "stellar-frontiers") return "name,background,rank,strain,strain_max,combat,tech,pilot,science,charm\nKestrel,Courier,2,5,6,1,2,3,1,0";
  if (systemId === "mystic-noir") return "name,archetype,rank,composure,composure_max,investigation,resolve,influence,stealth,occult\nRowan,Archivist,2,6,7,2,2,1,1,3";
  return "name,class,level,hp,hp_max,str,dex,con,int,wis,cha" + (systemId === "dnd-5e-srd" ? ",ac\nFinch,Fighter,2,12,16,15,12,14,9,11,10,11" : "\nFinch,Mender,2,12,16,9,12,14,11,15,10");
}

function attributeSource(rows: unknown[], defaultName: unknown, systemId: string, format: string): CharacterFileSource {
  if (rows.length > 10_000) throw new Error("Use a file with up to 10,000 sheet attributes.");
  const [group, pool, level, scores, identity] = systemId === "stellar-frontiers"
    ? ["aptitudes", "strain", "rank", ["combat", "tech", "pilot", "science", "charm"], ["background"]] as const
    : systemId === "mystic-noir"
      ? ["skills", "composure", "rank", ["investigation", "resolve", "influence", "stealth", "occult"], ["archetype"]] as const
      : ["attributes", "hp", "level", abilityNames, systemId === "dnd-5e-srd" ? ["class", "species", "background"] : ["class"]] as const;
  const recognized = new Set<string>(["name", ...scores, ...identity, level, pool, pool + "max"]);
  if (systemId === "dnd-5e-srd") ["armorClass", "proficiencyBonus", "speed", "xp"].forEach((key) => recognized.add(key));
  const fields = new Map<string, string | number>();
  const supplied = new Set<string>();
  let skipped = 0;
  function add(key: string, value: unknown) {
    if (supplied.has(key)) throw new Error(`Duplicate ${key} field. Keep one value per attribute.`);
    supplied.add(key);
    if (value === "" || value == null) return;
    if (key === "name" || identity.some((item) => key === item)) {
      if (typeof value !== "string") throw new Error(`Enter text for ${key}.`);
      fields.set(key, value);
    } else {
      fields.set(key, numeric(value, key));
    }
  }
  for (const row of rows) {
    const attribute = record(row);
    const rawKey = fieldKey(attribute.name);
    const key = Object.hasOwn(aliases, rawKey) ? aliases[rawKey]! : rawKey;
    if (!recognized.has(key)) { skipped++; continue; }
    add(key, attribute.current ?? attribute.value);
    if (key === pool && attribute.max !== undefined && attribute.max !== "") add(pool + "max", attribute.max);
  }

  const name = fields.get("name") ?? defaultName;
  fields.delete("name");
  const data: Record<string, unknown> = {};
  for (const [key, value] of fields) {
    if (scores.some((score) => score === key)) data[group] = { ...record(data[group]), [key]: value };
    else if (key === pool || key === pool + "max") data[pool] = { ...record(data[pool]), [key === pool ? "current" : "max"]: value };
    else data[key] = value;
  }
  if (!Object.keys(data).length) throw new Error("No matching sheet fields. Check the active rules system or use the CSV example.");
  const result = projectCharacterDraft({ name, data }, systemId);
  return { draft: result.draft, format, warnings: [
    ...(skipped ? [`${skipped} unrecognized sheet field${skipped === 1 ? "" : "s"} left out. Only sheet values and identity fields can move from this format.`] : []),
    ...(result.omitted.length ? ["Some sheet values exceed the supported limits."] : [])
  ] };
}

export function parseCharacterFile(input: string, systemId: string): CharacterFileSource {
  if (new TextEncoder().encode(input).length > maxCharacterFileBytes) throw new Error("Character files must be 2 MB or smaller.");
  const text = input.trim();
  if (!text) throw new Error("Select a file or paste one character.");
  if (!text.startsWith("{") && !text.startsWith("[")) {
    if (!text.includes(",")) throw new Error("Choose a JSON or CSV export. Only local files and pasted data are supported.");
    return attributeSource(readCsv(text), undefined, systemId, "Spreadsheet CSV");
  }

  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("Invalid JSON. Check commas, quotes and brackets."); }
  const root = record(parsed);
  const actor = root.actor ? record(root.actor) : root;
  if (actor.type === "character" && (actor.system || record(actor.data).data) && (actor._id || actor.items)) {
    throw new Error("For a Foundry actor, ask your GM to open Prep → Assets → Content import → Import Foundry documents.");
  }
  const portable = root.format === "open-tabletop.character";
  if (root.format && !portable) throw new Error("Unsupported file format. Choose a portable character or a single sheet.");
  if (portable && (root.version !== 1 || typeof root.systemId !== "string" || root.actor || typeof root.name !== "string" ||
     !root.data || typeof root.data !== "object" || Array.isArray(root.data) ||
     !root.calculated || typeof root.calculated !== "object" || Array.isArray(root.calculated) ||
     !Array.isArray(root.items) || !Array.isArray(root.conditions))) {
    throw new Error("This file is incomplete or uses an unsupported version. Choose a version 1 character.");
  }
  const warnings: string[] = [];
  if (typeof actor.systemId === "string" && actor.systemId !== systemId) {
    if (!canTranslateCharacterFile(actor.systemId, systemId)) throw new Error(`This sheet uses ${actor.systemId.slice(0, 80)}. Choose a game with that system.`);
    warnings.push(`Converting from ${actor.systemId}. Check the new defaults and any catalog entries the destination skips.`);
  }
  if (!portable) {
    const attributes = actor.attribs ?? actor.attributes;
    if (Array.isArray(attributes)) {
      const source = attributeSource(attributes, actor.name, systemId, "Attribute list");
      return { ...source, warnings: [...warnings, ...source.warnings] };
    }
    if (Array.isArray(parsed)) return attributeSource(parsed, undefined, systemId, "Attribute list");
  }
  const review = parseCharacterImportJson(text);
  if (portable) {
    delete review.payload.data.format;
    delete review.payload.data.version;
    delete review.payload.data.calculated;
  }
  const result = projectCharacterDraft({ ...review.payload, calculated: root.calculated }, systemId);
  if (review.ignoredFields.some((field) => field !== "systemId")) warnings.push("Ownership, permissions and record identifiers stay at the source table.");
  const omitted = [...result.omitted, ...review.unsupportedFields];
  if (omitted.length) warnings.push(`Left out unsupported fields including ${omitted.slice(0, 5).map((key) => key.slice(0, 36)).join(", ")}${omitted.length > 5 ? "…" : ""}.`);
  if (!Object.keys(result.draft.data).length && !result.draft.items.length && !result.draft.conditions.length) {
    throw new Error("No supported character fields. Check the rules system or use the CSV example.");
  }
  return { draft: result.draft, format: portable ? "Portable character · v1" : "Character JSON", warnings };
}

export function downloadCharacterFile(file: CharacterFile) {
  const blob = new Blob([JSON.stringify(file, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = (file.name.replace(/[^\p{L}\p{N}_ -]+/gu, "").trim().slice(0, 64) || "character") + ".character.json";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
