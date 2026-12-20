import {
  foundryAbilities, foundryItemTypes, foundryLimits, foundrySkills,
  type FoundryActor, type FoundryItem, type RollableTableEntry
} from "@open-tabletop/core";
import { array, excludedRecord, fields, number, numeric, sourceId, type ArtResolver, type Fields, type ReviewNotes } from "./foundry-world-source.js";

function systemFields(record: Fields) {
  const legacy = fields(record.data);
  return fields(record.system ?? legacy.data ?? legacy);
}

function itemType(value: unknown, notes: ReviewNotes) {
  const type = foundryItemTypes.find((kind) => value === kind);
  if (type) return type;
  if (value === "backpack") return "container";
  notes.warn("An unknown item type was converted to loot.");
  return "loot";
}

function itemName(record: Fields, notes: ReviewNotes) {
  const name = notes.text(record.name, "Item name", 160);
  if (!name) throw new Error("An embedded item is missing its name.");
  return name;
}

export function convertFoundryItem(record: Fields, notes: ReviewNotes, embedded = false): Omit<FoundryItem, "name"> {
  const prefix = embedded ? "items." : "";
  notes.fields(record, prefix, ["name", "type", "system", "data"]);
  const data = systemFields(record);
  notes.fields(data, prefix + "system.", ["quantity", "equipped", "description", "weight", "price", "level", "preparation", "prepared",
    ...(embedded && record.type === "class" ? ["levels", "hitDice", "hitDiceUsed"] : [])]);
  const description = fields(data.description), price = fields(data.price), weight = fields(data.weight);
  const preparation = fields(data.preparation);
  notes.fields(description, prefix + "system.description.", ["value"]);
  notes.fields(weight, prefix + "system.weight.", ["value", "units"]);
  notes.fields(price, prefix + "system.price.", ["value", "denomination"]);
  notes.fields(preparation, prefix + "system.preparation.", ["prepared"]);
  const quantity = number(data.quantity, 1);
  if (!Number.isInteger(quantity) || quantity < 0) notes.warn("Invalid item quantities were replaced by one.");
  const result: Omit<FoundryItem, "name"> = {
    type: itemType(record.type, notes),
    quantity: Number.isInteger(quantity) && quantity >= 0 ? quantity : 1,
  };
  const text = notes.text(description.value ?? data.description, "Item description", foundryLimits.description);
  if (text) result.description = text;
  const unit = weight.units ?? "lb";
  const mass = weight.value ?? data.weight;
  if (numeric(mass) && ["lb", "lbs", "kg"].includes(String(unit))) result.weight = unit === "kg" ? Math.round(mass * 2204.6226) / 1000 : mass;
  else if (data.weight != null) notes.warn("Unsupported item weight omitted.");
  const rates: Record<string, number> = { pp: 10, gp: 1, ep: .5, sp: .1, cp: .01 };
  const denomination = String(price.denomination ?? "gp"), amount = price.value ?? data.price;
  if (numeric(amount) && Object.hasOwn(rates, denomination)) result.priceGp = amount * rates[denomination]!;
  else if (data.price != null) notes.warn("Unsupported item price omitted.");
  if (typeof data.equipped === "boolean") result.equipped = data.equipped;
  const prepared = preparation.prepared ?? data.prepared;
  if (typeof prepared === "boolean") result.prepared = prepared;
  if (numeric(data.level)) result.level = data.level;
  return result;
}

export function convertFoundryActor(record: Fields, name: string, notes: ReviewNotes, art: ArtResolver): FoundryActor {
  notes.fields(record, "", ["name", "type", "_id", "id", "img", "system", "data", "items"]);
  const data = systemFields(record);
  notes.fields(data, "system.", ["abilities", "attributes", "details", "skills", "currency", "spells"]);
  const attributes = fields(data.attributes), details = fields(data.details);
  notes.fields(attributes, "system.attributes.", ["hp", "ac", "prof", "movement"]);
  notes.fields(details, "system.details.", ["level", "race", "background", "biography"]);
  const hp = fields(attributes.hp), ac = fields(attributes.ac), movement = fields(attributes.movement);
  notes.fields(hp, "system.attributes.hp.", ["value", "max"]);
  notes.fields(ac, "system.attributes.ac.", ["value", "flat"]);
  notes.fields(movement, "system.attributes.movement.", ["walk"]);
  const max = Math.floor(number(hp.max, number(hp.value, 1)));
  const current = Math.floor(number(hp.value, max));
  if (!numeric(hp.value) || !numeric(hp.max) || current < 0 || current > max || max < 1) notes.warn("Check hit points. Missing or out-of-range values were normalized.");
  const sourceItems = array(record.items);
  if (sourceItems.length > foundryLimits.items) throw new Error("An actor may have up to 200 embedded items.");
  const children = sourceItems.map(fields).filter((item) => !excludedRecord(item));
  if (children.length !== sourceItems.length) notes.warn("Skipped a macro or account record in the actor’s items.");
  const actor: FoundryActor = {
    type: record.type === "character" ? "character" : "npc", sourceId: sourceId(record._id ?? record.id),
    imageAssetId: art(record.img, name + " portrait", notes),
    hp: { current: Math.max(0, Math.min(Math.max(1, max), current)), max: Math.max(1, max) },
    attributes: {}, items: children.map((item) => ({ name: itemName(item, notes), ...convertFoundryItem(item, notes, true) })),
  };
  if (!["character", "npc"].includes(String(record.type))) notes.warn("Unsupported actor type imported as an NPC.");
  const classes = children.filter((item) => item.type === "class").map((item) => ({ name: itemName(item, notes), data: systemFields(item) }));
  classes.sort((a, b) => number(b.data.levels) - number(a.data.levels));
  const main = classes[0];
  if (main) actor.class = notes.text(main.name, "Class", 120);
  if (classes.length > 1) notes.warn("The main class and die use the class with the most levels. Review multiclass resources.");
  const levels = classes.reduce((sum, item) => sum + number(item.data.levels), 0);
  const level = number(details.level, levels);
  if (Number.isInteger(level) && level >= 1 && level <= 20) actor.level = level;
  const hitDie = main?.data.hitDice;
  if (actor.level && typeof hitDie === "string" && /^(?:d6|d8|d10|d12)$/.test(hitDie)) {
    actor.hitDice = { current: Math.max(0, actor.level - Math.max(0, Math.floor(number(main?.data.hitDiceUsed)))), max: actor.level, size: hitDie };
  }
  if (actor.type === "character") {
    const defaults = [!actor.level && "level 1", !actor.class && "Adventurer", !actor.hitDice && "d8 hit die"].filter(Boolean);
    if (defaults.length) notes.warn("Review the defaults for missing fields (" + defaults.join(", ") + ") before play.");
  }
  const biography = fields(details.biography);
  notes.fields(biography, "system.details.biography.", ["value"]);
  const summary = notes.text(biography.value ?? details.biography, "Biography", foundryLimits.description);
  if (summary) actor.notes = summary;
  const species = actor.items.find((item) => item.type === "race")?.name ?? details.race;
  const background = actor.items.find((item) => item.type === "background")?.name ?? details.background;
  if (typeof species === "string" && species.trim()) actor.species = notes.text(species, "Species", 120);
  if (typeof background === "string" && background.trim()) actor.background = notes.text(background, "Background", 120);
  if (numeric(attributes.prof)) actor.proficiencyBonus = attributes.prof;
  const armorClass = ac.value ?? ac.flat;
  if (numeric(armorClass)) {
    actor.armorClass = armorClass;
    notes.warn("Check imported Armor Class against the equipped items and ability scores.");
  }
  if (numeric(movement.walk)) actor.speed = movement.walk;
  const abilities = fields(data.abilities), skills = fields(data.skills);
  notes.fields(abilities, "system.abilities.", Object.keys(foundryAbilities));
  notes.fields(skills, "system.skills.", Object.keys(foundrySkills));
  const saves: string[] = [], trained: string[] = [], expertise: string[] = [];
  for (const [alias, key] of Object.entries(foundryAbilities)) {
    const ability = fields(abilities[alias]);
    notes.fields(ability, "system.abilities[].", ["value", "proficient"]);
    const score = ability.value ?? abilities[alias];
    if (numeric(score)) actor.attributes[key] = score;
    if (ability.proficient === true || number(ability.proficient) > 0) saves.push(key);
  }
  if (Object.keys(actor.attributes).length < 6) notes.warn("Missing ability scores default to 10.");
  for (const [alias, key] of Object.entries(foundrySkills)) {
    const skill = fields(skills[alias]);
    notes.fields(skill, "system.skills[].", ["value"]);
    if (number(skill.value) >= 1) trained.push(key);
    if (number(skill.value) >= 2) expertise.push(key);
    if (skill.value === .5) notes.warn("Half proficiency needs manual review.");
  }
  if (saves.length) actor.saveProficiencies = saves;
  if (trained.length) actor.skillProficiencies = trained;
  if (expertise.length) actor.skillExpertise = expertise;
  const coins = fields(data.currency);
  const denominations = ["pp", "gp", "ep", "sp", "cp"] as const;
  notes.fields(coins, "system.currency.", [...denominations]);
  for (const unit of denominations) if (numeric(coins[unit])) (actor.currency ??= {})[unit] = coins[unit];
  const spells = fields(data.spells);
  notes.fields(spells, "system.spells.", Array.from({ length: 9 }, (_, index) => "spell" + (index + 1)));
  for (let i = 1; i <= 9; i++) {
    const slot = fields(spells["spell" + i]);
    notes.fields(slot, "system.spells[].", ["value", "max", "override"]);
    const max = number(slot.override, number(slot.max, number(slot.value)));
    if (max > 0) (actor.spellSlots ??= {})["level" + i] = { max, current: Math.max(0, Math.min(max, number(slot.value, max))) };
  }
  return actor;
}

export function convertFoundryJournal(record: Fields, notes: ReviewNotes) {
  notes.fields(record, "", ["name", "content", "pages"]);
  const sections: string[] = [];
  if (typeof record.content === "string") sections.push(notes.text(record.content, "Journal", foundryLimits.journal));
  const sourcePages = array(record.pages);
  if (sourcePages.length > foundryLimits.documents) throw new Error("Split the journal into groups of up to 1,000 pages.");
  const pages = sourcePages.map(fields).sort((a, b) => number(a.sort) - number(b.sort));
  for (const page of pages) {
    notes.fields(page, "pages.", ["name", "type", "text", "sort"]);
    if (page.type && page.type !== "text") { notes.warn("Non-text journal pages were skipped."); continue; }
    const data = fields(page.text);
    notes.fields(data, "pages.text.", ["content", "markdown", "format"]);
    const text = notes.text(data.content || data.markdown || page.text, "Journal page", foundryLimits.journal);
    if (!text) continue;
    const title = notes.text(page.name, "Journal heading", 160);
    sections.push(title ? title + "\n" + text : text);
  }
  const body = sections.filter(Boolean).join("\n\n");
  if (!body) throw new Error("This journal has no readable text pages.");
  if (body.length > foundryLimits.journal) throw new Error("Split the journal into entries of up to 60,000 characters.");
  return { body };
}

export function convertFoundryTable(record: Fields, notes: ReviewNotes) {
  notes.fields(record, "", ["name", "results"]);
  const entries: RollableTableEntry[] = [];
  const rows = array(record.results);
  if (rows.length > 100) throw new Error("Split the table into groups of up to 100 results.");
  for (const row of rows.map(fields)) {
    notes.fields(row, "results.", ["text", "name", "description", "weight", "range"]);
    const text = notes.text(row.text || row.name || row.description, "Table result", 500);
    if (!text) { notes.warn("Skipped a result without readable text."); continue; }
    const [lo, hi] = array(row.range);
    const width = numeric(hi) && numeric(lo) ? hi - lo + 1 : 1;
    const weight = number(row.weight, width);
    if (!Number.isInteger(weight) || weight < 1 || weight > 10_000) throw new Error("Table weights must be whole numbers from 1 to 10,000.");
    entries.push({ text, weight });
  }
  if (!entries.length) throw new Error("The table has no readable results.");
  return { category: "rumor" as const, entries };
}
