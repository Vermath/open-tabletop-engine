/** Turns saved D&D Beyond records into the kind of pages the book reader works from. Text only: it is never shown as HTML. */
import type { BookReadingPage, DndCustomContentKind } from "@open-tabletop/api-contracts";
import {
  dnd5eSrdCharacterOrigins, dnd5eSrdCompendium, dnd5eSrdEncounterThreats, dnd5eSrdGeneralFeats, DND_5E_SRD_SUBCLASS_OPTIONS,
} from "@open-tabletop/system-sdk";
import type { BeyondRecord } from "./beyond-client.js";
import { bookNameKey } from "./book-entries.js";
import { isRecord } from "./route-input.js";

type Fields = Record<string, unknown>;

const entities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", minus: "−", times: "×", frac12: "½", frac14: "¼", hellip: "…",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", eacute: "é", deg: "°",
};
export function plainText(html: unknown): string {
  if (typeof html !== "string") return "";
  return html
    .replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\[rollable\]([^;[\]]*)(?:;[\s\S]*?)?\[\/rollable\]/gi, "$1").replace(/\[\/?[a-z]+\]/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n## ").replace(/<li\b[^>]*>/gi, "\n- ").replace(/<br\b[^>]*>/gi, "\n").replace(/<\/t[dh]\s*>/gi, " | ")
    .replace(/<\/?(?:p|div|tr|table|ul|ol|h[1-6]|blockquote|section|aside)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z\d]+));/gi, (whole, decimal: string | undefined, hex: string | undefined, word: string | undefined) => {
      if (word) return entities[word.toLowerCase()] ?? whole;
      const code = decimal ? Number(decimal) : parseInt(hex!, 16);
      return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    })
    .replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const rows = (value: unknown): Fields[] => Array.isArray(value) ? value.filter(isRecord) : [];
const word = (value: unknown) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
const line = (label: string, value: unknown) => word(value) ? `${label}: ${word(value)}` : undefined;
const signed = (value: number) => (value < 0 ? "−" : "+") + Math.abs(value);
const abilities = ["", "Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];
const ability = (id: unknown) => abilities[Number(id)] ?? "";
const dice = (value: unknown) => isRecord(value) ? word(value.diceString) || word(value.fixedValue) : "";
const wordy = (value: string) => value.replace(/-/g, " ");

export type BeyondNames = Record<string, unknown>;
type NameLookup = (list: string, id: unknown) => Fields | undefined;

function nameLookup(names: BeyondNames, multiple: boolean): NameLookup {
  if (!multiple) return (list, id) => {
    const entries = names[list];
    return Array.isArray(entries) ? entries.find((row): row is Fields => isRecord(row) && row.id === id) : undefined;
  };

  // Index only lists this book uses. Keep the first match, just as Array.find does.
  const lists = new Map<string, Map<unknown, Fields>>();
  return (list, id) => {
    if (Number.isNaN(id)) return undefined;
    let entries = lists.get(list);
    if (!entries) {
      entries = new Map();
      const source = names[list];
      if (Array.isArray(source)) for (const row of source) {
        if (!isRecord(row)) continue;
        const key = row.id;
        if (!entries.has(key)) entries.set(key, row);
      }
      lists.set(list, entries);
    }
    return entries.get(id);
  };
}

const times: Record<number, string> = { 1: "Action", 3: "Bonus Action", 4: "Reaction", 6: "minute", 7: "hour", 8: "Special" };
function castingTime(value: unknown): string {
  if (!isRecord(value)) return "";
  const unit = times[Number(value.activationType)] ?? "", amount = Number(value.activationTime) || 1;
  return unit === "minute" || unit === "hour" ? `${amount} ${unit}${amount === 1 ? "" : "s"}` : unit;
}

function spellLines({ data, classes }: BeyondRecord): unknown[] {
  const range = isRecord(data.range) ? data.range : {}, duration = isRecord(data.duration) ? data.duration : {}, level = Number(data.level);
  const parts = (Array.isArray(data.components) ? data.components : []).map((id) => ["", "V", "S", "M"][Number(id)]).filter(Boolean).join(", ");
  const higher = isRecord(data.atHigherLevels) ? rows(data.atHigherLevels.higherLevelDefinitions) : [];
  const growth = (row: Fields) => [row.level && `level ${word(row.level)}`, dice(row.dice), word(row.value), word(row.details)].filter(Boolean).join(" ");
  return [
    (level ? `Level ${level} ${word(data.school)} spell` : `${word(data.school)} cantrip`) + (data.ritual ? " (ritual)" : ""),
    classes?.length && "Classes: " + classes.join(", "),
    line("Casting time", castingTime(data.activation)), line("When", plainText(data.castingTimeDescription)),
    line("Range", [Number(range.rangeValue) ? `${word(range.rangeValue)} feet` : word(range.origin), Number(range.aoeValue) && `${word(range.aoeValue)}-foot ${word(range.aoeType)}`].filter(Boolean).join(", ")),
    line("Components", parts + (word(data.componentsDescription) && ` (${plainText(data.componentsDescription)})`)),
    line("Duration", [data.concentration && "Concentration, up to", Number(duration.durationInterval) ? `${word(duration.durationInterval)} ${word(duration.durationUnit).toLowerCase()}(s)` : word(duration.durationType)].filter(Boolean).join(" ")),
    data.requiresSavingThrow && line("Saving throw", ability(data.saveDcAbilityId)), data.requiresAttackRoll && "It needs a spell attack roll.",
    ...rows(data.modifiers).flatMap((row) => {
      const amount = dice(row.die) || dice(row.dice) || word(row.fixedValue);
      const steps = isRecord(row.atHigherLevels) ? rows(row.atHigherLevels.higherLevelDefinitions).map(growth).filter(Boolean) : [];
      return amount ? [`${wordy(word(row.friendlyTypeName) || word(row.type))}: ${amount} ${wordy(word(row.friendlySubtypeName) || word(row.subType))}` + (steps.length ? `. Growth: ${steps.join("; ")}` : "")] : [];
    }),
    "", plainText(data.description), higher.length && line("At higher levels", higher.map(growth).filter(Boolean).join("; ")),
  ];
}

function itemLines({ data }: BeyondRecord): unknown[] {
  return [
    [word(data.filterType), word(data.type), word(data.subType)].filter((entry, index, all) => entry && all.indexOf(entry) === index).join(", "),
    data.magic && line("Rarity", data.rarity), data.canAttune && "Requires attunement " + plainText(data.attunementDescription),
    line("Cost in gp", data.cost), line("Weight in lb", data.weight), line("Armor class", data.armorClass), line("Strength needed", data.strengthRequirement),
    data.stealthCheck === 2 && "Disadvantage on Stealth", dice(data.damage) && `Damage: ${dice(data.damage)} ${word(data.damageType)}`,
    Number(data.range) > 5 && `Range: ${word(data.range)}/${word(data.longRange)} feet`,
    ...rows(data.properties).map((row) => `Property ${word(row.name)}` + (word(row.notes) && ` (${word(row.notes)})`)),
    ...rows(data.grantedModifiers).map((row) => [wordy(word(row.friendlyTypeName) || word(row.type)), dice(row.dice) || word(row.fixedValue) || word(row.value), wordy(word(row.friendlySubtypeName) || word(row.subType)), word(row.restriction) && `(${word(row.restriction)})`].filter(Boolean).join(" ")),
    "", plainText(data.description),
  ];
}

function monsterLines({ data }: BeyondRecord, named: NameLookup): unknown[] {
  const nameIn = (list: string, id: unknown) => word(named(list, id)?.name);
  const rating = named("challengeRatings", data.challengeRatingId), proficiency = Number(rating?.proficiencyBonus) || 2;
  const scores = new Map(rows(data.stats).map((row) => [Number(row.statId), Number(row.value) || 10]));
  const modifier = (id: number) => Math.floor(((scores.get(id) ?? 10) - 10) / 2);
  const adjusted = (type: number) => (Array.isArray(data.damageAdjustments) ? data.damageAdjustments : []).flatMap((id) => {
    const row = named("damageAdjustments", id);
    return row?.type === type ? [word(row.name)] : [];
  }).join(", ");
  const list = (values: unknown, words: (row: Fields) => string) => rows(values).map(words).filter(Boolean).join(", ");
  const health = isRecord(data.hitPointDice) ? word(data.hitPointDice.diceString) : "";
  const kinds = (Array.isArray(data.subTypes) ? data.subTypes : []).map((id) => nameIn("monsterSubTypes", id)).filter(Boolean).join(", ");
  const section = (heading: string, value: unknown) => {
    const text = plainText(value);
    return text && `\n## ${heading}\n${text}`;
  };
  return [
    `${nameIn("creatureSizes", data.sizeId)} ${nameIn("monsterTypes", data.typeId)}${kinds && ` (${kinds})`}, ${nameIn("alignments", data.alignmentId) || "any alignment"}`,
    line("Armor class", word(data.armorClass) + (word(data.armorClassDescription) && " " + plainText(data.armorClassDescription))), line("Hit points", word(data.averageHitPoints) + (health && ` (${health})`)),
    line("Speed", list(data.movements, (row) => `${nameIn("movements", row.movementId)} ${word(row.speed)} ft. ${word(row.notes)}`.trim())),
    [1, 2, 3, 4, 5, 6].map((id) => `${abilities[id]} ${scores.get(id) ?? 10} (${signed(modifier(id))})`).join(", "),
    line("Saving throws", list(data.savingThrows, (row) => `${ability(row.statId)} ${signed(modifier(Number(row.statId)) + proficiency + (Number(row.bonusModifier) || 0))}`)),
    line("Skills", plainText(data.skillsHtml) || list(data.skills, (row) => nameIn("abilitySkills", row.skillId))),
    line("Resistances", adjusted(1)), line("Immunities", adjusted(2)), line("Vulnerabilities", adjusted(3)),
    line("Condition immunities", (Array.isArray(data.conditionImmunities) ? data.conditionImmunities : []).map((id) => nameIn("conditions", id)).filter(Boolean).join(", ")),
    line("Senses", [list(data.senses, (row) => `${nameIn("senses", row.senseId)} ${word(row.notes)}`.trim()), Number(data.passivePerception) && `passive Perception ${word(data.passivePerception)}`].filter(Boolean).join(", ")),
    line("Languages", word(data.languageDescription) || list(data.languages, (row) => `${nameIn("languages", row.languageId)} ${word(row.notes)}`.trim())),
    line("Challenge rating", rating && `${word(rating.value)} (proficiency bonus ${signed(proficiency)})`), line("Initiative", typeof data.initiativeBonus === "number" ? signed(data.initiativeBonus) : ""),
    section("Traits", data.specialTraitsDescription), section("Actions", data.actionsDescription), section("Bonus actions", data.bonusActionsDescription), section("Reactions", data.reactionsDescription),
    section("Legendary actions", data.legendaryActionsDescription), section("Mythic actions", data.mythicActionsDescription), section("Lair", data.lairDescription),
  ];
}

const requirements = (value: unknown) => rows(value).map((row) => plainText(row.description)).filter(Boolean).join("; ");
const numbers = (value: unknown) => Array.isArray(value) && value.some((entry) => Number(entry) > 0) ? value.map((entry) => word(entry) || "–").join(", ") : "";

function classLines({ data, parent }: BeyondRecord): unknown[] {
  const rules = isRecord(data.spellRules) ? data.spellRules : {};
  const slots = Array.isArray(rules.levelSpellSlots) ? rules.levelSpellSlots : [];
  const features = rows(data.classFeatures).filter((row) => plainText(row.description)).sort((a, b) => Number(a.requiredLevel) - Number(b.requiredLevel));
  return [
    parent && `Subclass of ${parent}`, !parent && Number(data.hitDice) && `Hit die: d${word(data.hitDice)}`,
    line("Primary abilities", Array.isArray(data.primaryAbilities) ? data.primaryAbilities.map(ability).filter(Boolean).join(", ") : ""), line("Multiclass prerequisites", requirements(data.prerequisites)),
    line("Spellcasting ability", ability(data.spellCastingAbilityId)),
    ...(slots.some((row) => numbers(row)) ? ["Spell slots by class level (slots of spell level 1, 2, 3 and so on):", ...slots.flatMap((row, level) => level && numbers(row) ? [`- Level ${level}: ${numbers(row)}`] : [])] : []),
    line("Cantrips known by class level, starting at level 0", numbers(rules.levelCantripsKnownMaxes)), line("Prepared spells by class level, starting at level 0", numbers(rules.levelPreparedSpellMaxes)),
    line("Spells known by class level, starting at level 0", numbers(rules.levelSpellKnownMaxes)),
    "", plainText(data.description), plainText(data.equipmentDescription) && "Starting equipment: " + plainText(data.equipmentDescription),
    ...features.map((row) => `\n## Level ${word(row.requiredLevel)}: ${word(row.name)}\n${plainText(row.description)}`),
  ];
}

function speciesLines({ data }: BeyondRecord): unknown[] {
  const speed = isRecord(data.weightSpeeds) && isRecord(data.weightSpeeds.normal) ? data.weightSpeeds.normal : {};
  return [
    line("Size", data.size), line("Speed", Object.entries(speed).filter(([, feet]) => Number(feet) > 0).map(([way, feet]) => `${way} ${word(feet)} ft.`).join(", ")), "", plainText(data.description),
    ...rows(data.racialTraits).map((row) => isRecord(row.definition) ? row.definition : row).filter((row) => plainText(row.description))
      .map((row) => `\n## ${word(row.name)}${Number(row.requiredLevel) > 1 ? ` (level ${word(row.requiredLevel)})` : ""}\n${plainText(row.description)}`),
  ];
}

function backgroundLines({ data }: BeyondRecord): unknown[] {
  return [
    plainText(data.shortDescription) || plainText(data.description), line("Skill proficiencies", plainText(data.skillProficienciesDescription)), line("Tool proficiencies", plainText(data.toolProficienciesDescription)),
    line("Languages", plainText(data.languagesDescription)), line("Equipment", plainText(data.equipmentDescription)), line("Feat", rows(data.grantedFeats).map((row) => word(row.name)).filter(Boolean).join(", ")),
    plainText(data.featureDescription) && `\n## ${word(data.featureName) || "Feature"}\n${plainText(data.featureDescription)}`,
  ];
}

const featLines = ({ data }: BeyondRecord): unknown[] => [
  line("Category", rows(data.categories).map((row) => word(row.tagName)).filter(Boolean).join(", ")), line("Prerequisites", requirements(data.prerequisites)), data.isRepeatable && "It can be taken more than once.",
  "", plainText(data.description),
];

const writers: Partial<Record<DndCustomContentKind, (record: BeyondRecord, named: NameLookup) => unknown[]>> = {
  spell: spellLines, item: itemLines, monster: monsterLines, class: classLines, subclass: classLines, species: speciesLines, background: backgroundLines, feat: featLines,
};

export function beyondText(record: BeyondRecord, names: BeyondNames): string {
  return renderText(record, nameLookup(names, false));
}

function renderText(record: BeyondRecord, named: NameLookup): string {
  const lines = writers[record.kind]?.(record, named) ?? [plainText(record.data.description)];
  return `# ${record.name}\n` + lines.filter((entry) => typeof entry === "string").join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const pageSize = 6_000;
const longestPiece = 18_000;

function pieces(text: string): string[] {
  const parts: string[] = [];
  while (text.length > longestPiece) {
    const at = Math.max(text.lastIndexOf("\n## ", longestPiece), text.lastIndexOf("\n\n", longestPiece));
    const end = at > longestPiece / 3 ? at : longestPiece;
    parts.push(text.slice(0, end));
    text = text.slice(end).trimStart();
  }
  return [...parts, text];
}

export interface BeyondEntry { kind: DndCustomContentKind; name: string; pages: number[]; parent?: string }

/** Puts short entries of one kind on a page together, the way a book would, so each AI request carries little it doesn't need. */
export function beyondPages(records: readonly BeyondRecord[], names: BeyondNames): { pages: BookReadingPage[]; entries: BeyondEntry[] } {
  const pages: BookReadingPage[] = [], entries = new Map<string, BeyondEntry>();
  const named = nameLookup(names, records.length > 1);
  let open: { page: BookReadingPage; kind: DndCustomContentKind } | undefined;
  for (const record of records) {
    const text = renderText(record, named), { kind, name, parent } = record;
    let own: BookReadingPage[];
    if (open?.kind === kind && open.page.text.length + text.length < pageSize) {
      open.page.text += "\n\n" + text;
      own = [open.page];
    } else {
      own = pieces(text).map((part, index) => ({ page: pages.length + index + 1, text: part }));
      pages.push(...own);
      open = own.length === 1 ? { page: own[0]!, kind } : undefined;
    }
    // Two versions of one thing become one entry, as they do when a book describes something twice.
    const key = kind + ":" + bookNameKey(name), known = entries.get(key) ?? { kind, name, ...(parent && { parent }), pages: [] };
    known.pages = [...new Set([...known.pages, ...own.map(({ page }) => page)])];
    entries.set(key, known);
  }
  return { pages, entries: [...entries.values()] };
}

let included: ReadonlySet<string> | undefined;
const includedKey = (kind: DndCustomContentKind, name: string) => kind + ":" + bookNameKey(name);

/** Has the app something of this kind and name already? A copy usually holds the free rules too, and building those again costs AI use for nothing. */
export function alreadyIncluded({ kind, name }: Pick<BeyondRecord, "kind" | "name">): boolean {
  if (!included) {
    const { backgrounds, species, classSkillChoices } = dnd5eSrdCharacterOrigins();
    const names: Array<[DndCustomContentKind, ReadonlyArray<{ name: string }>]> = [
      ["monster", dnd5eSrdEncounterThreats()], ["class", classSkillChoices.map(({ className }) => ({ name: className }))], ["subclass", DND_5E_SRD_SUBCLASS_OPTIONS],
      ["species", species], ["background", backgrounds], ["feat", dnd5eSrdGeneralFeats()],
    ];
    included = new Set([
      ...dnd5eSrdCompendium().flatMap((entry) => entry.type === "spell" || entry.type === "item" ? [includedKey(entry.type, entry.name)] : []),
      ...names.flatMap(([of, rows]) => rows.map((row) => includedKey(of, row.name))),
    ]);
  }
  return included.has(includedKey(kind, name));
}
