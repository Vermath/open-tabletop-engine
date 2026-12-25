import type { Actor, CompendiumCatalogEntry as Entry, Item } from "@open-tabletop/api-contracts";
import { homebrewFeatureActions } from "@open-tabletop/api-contracts/dnd-homebrew";
import { dnd5eSrdSkills, dnd5eSrdSkillProficienciesForClass, normalizeDnd5eSrdSkillId } from "./dnd-check-proficiencies.js";
import { dnd5eSrdCharacterLevel } from "./dnd-class-levels.js";
import { DND_5E_SRD_SPECIES } from "./dnd-character-options.js";
import { DND_CUSTOM_CLASSES_DATA_KEY } from "./dnd-custom-content.js";
import { DND_CUSTOM_FEATS_DATA_KEY } from "./dnd-homebrew-feats.js";
import { homebrewAbilityItems } from "./dnd-homebrew-abilities.js";
import { dndHomebrewCastingAbility, dndHomebrewClassAbility } from "./dnd-homebrew-equipment.js";
import { DND_5E_SRD_SYSTEM_ID } from "./dnd-static-content.js";

type Fields = Record<string, unknown>;
type Report = { changes: string[]; warnings: string[] };

export const skills = new Set(dnd5eSrdSkills().map((skill) => skill.id));
export const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
export const labels = (value: unknown): string[] => Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
export const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const unique = (values: string[]) => [...new Set(values)];
export const same = (a: unknown, b: string) => typeof a === "string" && a.trim().toLowerCase() === b.toLowerCase();
export const modifier = (score: number) => Math.floor((score - 10) / 2);

function increase(actor: Actor, ability: string) {
  const { data } = actor;
  const attributes = fields(data.attributes);
  const score = attributes[ability];
  if (typeof score !== "number" || !Number.isInteger(score) || score >= 20) throw new Error("The +1 to " + ability + " needs a score below 20.");
  data.attributes = { ...attributes, [ability]: score + 1 };
  if (ability !== "constitution" || modifier(score) === modifier(score + 1)) return;
  const hp = fields(data.hp);
  const delta = dnd5eSrdCharacterLevel(actor);
  if (typeof hp.current !== "number" || typeof hp.max !== "number") throw new Error("Review the character’s hit points first.");
  data.hp = { ...hp, current: hp.current > 0 ? hp.current + delta : hp.current, max: hp.max + delta };
}

function teachSkills(actor: Actor, names: string[]) {
  const ids = names.map(normalizeDnd5eSrdSkillId);
  const known = dnd5eSrdSkillProficienciesForClass(String(actor.data.class ?? ""), actor.data.skillProficiencies);
  for (const id of ids) {
    if (!skills.has(id)) throw new Error("Choose a recognized skill instead of " + id + ".");
    if (known.some((skill) => normalizeDnd5eSrdSkillId(skill) === id)) throw new Error("Already proficient in " + id + ". Choose a different skill.");
    known.push(id);
  }
  actor.data.skillProficiencies = known;
}

export function applyDndHomebrewOrigin(actor: Actor, entry: Entry, size: string | undefined, report: Report) {
  const { data } = actor;
  const rules = entry.data;
  if (entry.type === "species") {
    if (data.species || fields(data.origin).speciesId) throw new Error("This character already has a species. Start a new hero to use another.");
    if (DND_5E_SRD_SPECIES.some((species) => same(species.name, entry.name))) throw new Error("Use a distinct species name to avoid built-in traits.");
    const sizes = labels(rules.sizeOptions);
    const chosen = size ?? (sizes.length === 1 ? sizes[0] : undefined);
    if (!chosen || !sizes.includes(chosen)) throw new Error("Choose a size offered by " + entry.name + ".");
    data.species = entry.name;
    data.creatureType = rules.creatureType;
    data.size = chosen;
    data.speed = fields(rules.speed).walk;
    data.movement = structuredClone(rules.speed);
    data.languages = unique([...labels(data.languages), ...labels(rules.languages)]);
    report.changes.push(entry.name + " · " + chosen + " · walk " + data.speed + " ft.");
  } else if (entry.type === "background") {
    if (data.background || fields(data.origin).backgroundId) throw new Error("This character already has a background. Start a new hero to use another.");
    data.background = entry.name;
    for (const ability of labels(rules.abilityScoreOptions)) increase(actor, ability);
    teachSkills(actor, labels(rules.skillProficiencies));
    if (rules.toolProficiency) data.toolProficiencies = unique([...labels(data.toolProficiencies), String(rules.toolProficiency)]);
    if (typeof rules.startingGp === "number") {
      const currency = fields(data.currency);
      data.currency = { ...currency, gp: Number(currency.gp ?? 0) + rules.startingGp };
    }
    report.changes.push(entry.name + " · +1 each to " + labels(rules.abilityScoreOptions).join(", ") + " · " + Number(rules.startingGp ?? 0) + " GP.");
    if (labels(rules.startingEquipment).length) report.warnings.push("Add these starting items separately — " + labels(rules.startingEquipment).join(", ") + ".");
  } else {
    const feats = labels(data.feats);
    const minLevel = Number(rules.minimumLevel ?? (rules.category === "general" ? 4 : rules.category === "epic-boon" ? 19 : 1));
    if (dnd5eSrdCharacterLevel(actor) < minLevel) throw new Error(entry.name + " requires character level " + minLevel + ".");
    if (!rules.repeatable && (feats.some((feat) => same(feat, entry.name) || feat === entry.id) ||
        list(data.dnd5eHomebrew).some((feat) => fields(feat).id === entry.id))) {
      throw new Error(entry.name + " is already on this character.");
    }
    if (list(data[DND_CUSTOM_FEATS_DATA_KEY]).some((choice) => fields(choice).id === entry.id || same(fields(choice).name, entry.name))) {
      throw new Error(entry.name + " is already offered. Select it during advancement instead.");
    }
    if (rules.abilityIncrease) increase(actor, String(rules.abilityIncrease));
    if (rules.grantedSkill) teachSkills(actor, [String(rules.grantedSkill)]);
    data.feats = [...feats, entry.name];
    const benefits = [rules.abilityIncrease && "+1 " + rules.abilityIncrease, rules.grantedSkill && "proficiency in " + rules.grantedSkill].filter(Boolean);
    report.changes.push("Grant " + entry.name + (benefits.length ? " · " + benefits.join(", ") : "") + ".");
    if (labels(rules.prerequisites).length) report.warnings.push("Check prerequisites for " + entry.name + " — " + labels(rules.prerequisites).join(", ") + ".");
  }
  data.dnd5eHomebrew = [...list(data.dnd5eHomebrew), entry];
}

/** Abilities the character has earned but doesn't hold yet. The host adds them
 * when content is granted and at each new level. */
export function missingHomebrewAbilities(actor: Actor, owned: readonly Item[]) {
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID || actor.type !== "character") return [];
  const held = new Set(owned.filter((item) => item.actorId === actor.id).map((item) => item.data.homebrewAbility));
  return homebrewAbilityItems(actor, (className) => {
    const name = className ?? String(actor.data.class ?? "");
    const custom = list(actor.data[DND_CUSTOM_CLASSES_DATA_KEY]).map(fields).find((entry) => same(entry.name, name));
    // A warrior without spells still sets its save DCs with its main ability.
    return (custom && (dndHomebrewCastingAbility(actor, name) ?? labels(fields(custom.data).primaryAbilities)[0])) ??
      dndHomebrewClassAbility(actor, className);
  }).filter((item) => !held.has(item.data.homebrewAbility));
}

/** Use the same identity, timing and formula for the action menu and actual resolution. */
export function dndHomebrewFeatureRolls(actor: Actor) {
  return homebrewFeatureActions(actor).map(({ id, label, source, sourceId, formula, timing, effect, damageType }) => ({
    id, label, formula, metadata: {
      action: timing === "bonus" ? "Bonus Action" : timing === "reaction" ? "Reaction" : "Action",
      ...(timing !== "action" ? { activation: timing === "bonus" ? "bonus-action" : "reaction" } : {}),
      ...(effect !== "roll" ? { effectKind: effect } : {}), ...(damageType ? { damageType } : {}),
      homebrewSource: source, homebrewEntryId: sourceId,
    },
  }));
}
