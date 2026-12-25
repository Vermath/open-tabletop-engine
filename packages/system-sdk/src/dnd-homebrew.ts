import type { Actor, CompendiumCatalogEntry as Entry, DndHomebrewInput, DndHomebrewPreview, Item } from "@open-tabletop/api-contracts";
import { homebrewFeatureActions } from "@open-tabletop/api-contracts/dnd-homebrew";
import { dnd5eSrdSkills, dnd5eSrdSkillProficienciesForClass, dnd5eSrdSaveProficienciesForClass, normalizeDnd5eSrdSkillId } from "./dnd-check-proficiencies.js";
import { dnd5eSrdActorClassLevels, dnd5eSrdCharacterLevel, dnd5eSrdClassLevel } from "./dnd-class-levels.js";
import {
  buildDndCustomContent, dataWithDndCustomAdvancementContent, DND_CUSTOM_CLASSES_DATA_KEY,
  DND_CUSTOM_SUBCLASSES_DATA_KEY, type DndCustomContentKind,
} from "./dnd-custom-content.js";
import { DND_CUSTOM_FEATS_DATA_KEY, dnd5eSrdCustomAdvancementFeats } from "./dnd-homebrew-feats.js";
import { homebrewAbilityItems, homebrewResourcePools } from "./dnd-homebrew-abilities.js";
import { dndHomebrewCastingAbility, dndHomebrewClassAbility, dndHomebrewEquipmentData } from "./dnd-homebrew-equipment.js";
import { defaultDnd5eSrdClassResources } from "./dnd-progression-resources.js";
import { dnd5eSrdSubclassFeatures } from "./dnd-rules-completion.js";
import { dnd5eSrdValidateStandardArrayAssignment } from "./dnd-standard-array.js";
import { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION } from "./dnd-static-content.js";
import {
  dnd5eSrdActionRolls, dnd5eSrdAdvancementSpellSlots, dnd5eSrdCanMulticlassInto, dnd5eSrdCharacterOrigins,
  dnd5eSrdCharacterTemplate, dnd5eSrdClassAdvancementProfile, dnd5eSrdSubclassOptionsForActor,
} from "./index.js";

type Fields = Record<string, unknown>;
type Creation = Extract<DndHomebrewInput["target"], { mode: "create" }>;
type Report = { changes: string[]; warnings: string[] };
export interface DndHomebrewPlan {
  data: Fields;
  items: Pick<Item, "name" | "type" | "data">[];
  preview: Omit<DndHomebrewPreview, "reviewHash">;
}

const skills = new Set(dnd5eSrdSkills().map((skill) => skill.id));
const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const labels = (value: unknown): string[] => Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const unique = (values: string[]) => [...new Set(values)];
const same = (a: unknown, b: string) => typeof a === "string" && a.trim().toLowerCase() === b.toLowerCase();
const modifier = (score: number) => Math.floor((score - 10) / 2);
const allowed = new Set(["class", "subclass", "species", "background", "feat", "spell", "item"]);

/** Rebuild from whitelisted builder fields, including when loading older campaign archives. */
export function reviewedDndHomebrew(entry: Entry): Entry {
  const source = entry.provenance;
  if (!allowed.has(entry.type) || entry.type !== entry.data.customContentKind || entry.data.builderSchemaVersion !== "1.0.0" ||
      source.sourceKind !== "user" || source.systemId !== DND_5E_SRD_SYSTEM_ID) throw new Error("Choose a campaign character builder entry.");
  const result = buildDndCustomContent({
    id: entry.id, kind: entry.type as DndCustomContentKind, name: entry.name, summary: entry.summary,
    sourceName: source.sourceName, sourceVersion: source.sourceVersion, contentVersion: source.contentVersion,
    license: source.license, data: entry.data,
  });
  if (!result.ok) throw new Error(entry.name + " needs another review. " + result.errors[0]?.message);
  return { ...result.entry, provenance: structuredClone(source) };
}

function only(entries: Entry[], kind: string) {
  const choices = entries.filter((entry) => entry.type === kind);
  if (choices.length > 1) throw new Error("Choose only one " + kind + " at a time.");
  return choices[0];
}

function selectedSkills(input: string[], options: string[], count: number): string[] {
  const ids = input.map(normalizeDnd5eSrdSkillId);
  const eligible = options.map(normalizeDnd5eSrdSkillId);
  if (ids.length !== count || unique(ids).length !== count || ids.some((id) => !eligible.includes(id) || !skills.has(id))) {
    throw new Error("Choose " + count + " different skills from this class’s list.");
  }
  return ids;
}

function newCharacter(actor: Actor, target: Creation, custom: Entry | undefined, report: Report): Fields {
  const template = target.templateId && dnd5eSrdCharacterTemplate(target.templateId);
  if (!!custom === !!template || (target.templateId && !template)) throw new Error("Choose one campaign class or one starter class.");
  const scores = dnd5eSrdValidateStandardArrayAssignment(target.standardArrayAssignment);
  if (!scores.assignment) throw new Error(scores.issues[0]?.message ?? "Assign all six scores.");
  const base = template ? template.data : {};
  const className = custom?.name ?? String(base.class);
  const data = dataWithDndCustomAdvancementContent({}, custom ? [custom] : []);
  const hero = { ...actor, data };
  const profile = dnd5eSrdClassAdvancementProfile(hero, className);
  if (!profile || (custom && !profile.custom)) throw new Error("Choose a distinct name for the campaign class. " + className + " already has rules.");
  const choice = template && dnd5eSrdCharacterOrigins().classSkillChoices.find((entry) => entry.templateId === template.id);
  const classSkills = choice ? selectedSkills(target.classSkills, choice.skillIds, choice.count)
    : selectedSkills(target.classSkills, labels(custom?.data.skillProficiencies), Number(custom?.data.skillChoiceCount));
  const hp = Number(profile.hitDie.slice(1)) + modifier(scores.assignment.constitution);
  const classes = [{ className, level: 1 }];
  Object.assign(data, {
    ruleset: DND_5E_SRD_VERSION, level: 1, class: className, classes, proficiencyBonus: 2,
    attributes: scores.assignment, hp: { current: hp, max: hp }, hitDice: { size: profile.hitDie, current: 1, max: 1 },
    speed: 30, skillProficiencies: classSkills, saveProficiencies: labels(custom?.data.savingThrows ?? base.saveProficiencies),
    features: custom ? profile.features.filter((feature) => feature.level === 1).map((feature) => feature.name) : labels(base.features),
    currency: { gp: 0, sp: 0, cp: 0 }, conditions: [], feats: [],
    origin: { abilityScoreMethod: "standard-array", standardArrayAssignment: { ...scores.assignment }, classSkillProficiencies: classSkills },
  });
  data.spellSlots = custom ? dnd5eSrdAdvancementSpellSlots(hero, classes, className, 1) : structuredClone(fields(base.spellSlots));
  report.changes.push("Start as " + className + " 1 with " + profile.hitDie + " hit dice.");
  if (profile.spellcastingProgression === "pact" && custom) report.warnings.push("Track this custom class’s Pact Magic slots manually.");
  if (profile.featLevels.includes(1)) report.warnings.push("This class grants a feat at level 1. Include that feat here or grant it separately.");
  if (className === "Wizard") report.warnings.push("Choose missing first-level spells in Level Up before adding your two Wizard level 2 spells.");
  if (!custom) report.warnings.push("The starter class supplies saves, hit dice, features, resources and slots. Choose class specializations, gear and spells separately.");
  return data;
}

function applyClassOption(actor: Actor, entry: Entry, report: Report) {
  if (dnd5eSrdClassAdvancementProfile(actor, entry.name) || dnd5eSrdClassAdvancementProfile(actor, entry.id)) {
    throw new Error(entry.name + " is already available on this character. A grant cannot replace existing class rules.");
  }
  if (!list(entry.data.multiclassPrerequisites).length) throw new Error("Set multiclass prerequisites on " + entry.name + " before adding it as an option.");
  const key = DND_CUSTOM_CLASSES_DATA_KEY;
  actor.data[key] = [...list(actor.data[key]), entry];
  const eligibility = dnd5eSrdCanMulticlassInto(actor, entry.name);
  report.changes.push(entry.name + " becomes an option for multiclassing. No levels change now.");
  if (!eligibility.eligible) report.warnings.push(...eligibility.reasons);
}

function applySubclass(actor: Actor, entry: Entry, report: Report) {
  const parent = String(entry.data.parentClass);
  const profile = dnd5eSrdClassAdvancementProfile(actor, parent);
  if (!profile || (!dnd5eSrdClassLevel(actor, parent) && !profile.custom)) {
    throw new Error(entry.name + " needs its parent class " + parent + " on this character.");
  }
  if (profile.subclassSelectionLevel !== entry.data.selectionLevel) {
    throw new Error("Set the selection level for " + entry.name + " to " + profile.subclassSelectionLevel + " to match " + profile.name + ".");
  }
  const data = actor.data;
  const previous = fields(data.subclasses);
  if (Object.keys(previous).some((name) => same(name, profile.name)) || (same(data.class, profile.name) && data.subclass)) {
    throw new Error(profile.name + " already has a subclass. A grant cannot replace it.");
  }
  if (dnd5eSrdSubclassOptionsForActor(actor, profile.name).some((option) => same(option.name, entry.name) || option.id === entry.id)) {
    throw new Error(entry.name + " is already available to " + profile.name + ".");
  }
  const key = DND_CUSTOM_SUBCLASSES_DATA_KEY;
  data[key] = [...list(data[key]), entry];
  const option = dnd5eSrdSubclassOptionsForActor(actor, profile.name).find((choice) => choice.id === entry.id);
  if (!option) throw new Error("Review this subclass and its parent class.");
  const level = dnd5eSrdClassLevel(actor, profile.name);
  if (level >= option.selectionLevel) {
    data.subclasses = { ...previous, [profile.name]: entry.id };
    if (same(data.class, profile.name)) data.subclass = entry.name;
    data.features = unique([...labels(data.features), ...dnd5eSrdSubclassFeatures(option, level)]);
    report.changes.push("Select " + entry.name + " for " + profile.name + " now.");
  } else {
    report.changes.push("Unlock " + entry.name + " as a choice at " + profile.name + " level " + option.selectionLevel + ".");
  }
  if (entry.data.spellcastingProgression !== "none") report.warnings.push("Track the extra spell progression from " + entry.name + " manually.");
}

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
    if (dnd5eSrdCharacterOrigins().species.some((species) => same(species.name, entry.name))) throw new Error("Use a distinct species name to avoid built-in traits.");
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

function offerFeat(actor: Actor, entry: Entry, report: Report) {
  if (labels(actor.data.feats).some((feat) => same(feat, entry.name) || feat === entry.id) ||
      [...list(actor.data[DND_CUSTOM_FEATS_DATA_KEY]), ...list(actor.data.dnd5eHomebrew)]
        .some((feat) => fields(feat).id === entry.id || same(fields(feat).name, entry.name))) {
    throw new Error(entry.name + " is already an advancement option.");
  }
  actor.data[DND_CUSTOM_FEATS_DATA_KEY] = [...list(actor.data[DND_CUSTOM_FEATS_DATA_KEY]), entry];
  if (!dnd5eSrdCustomAdvancementFeats(actor).some((option) => option.id === entry.id)) {
    throw new Error("Choose a General feat with minimum level 4 or higher and no custom prerequisites or skill grant. Other feats need a direct GM grant.");
  }
  report.changes.push(entry.name + " becomes a General feat option at advancement. It grants no benefits yet.");
}

function equipment(actor: Actor, entry: Entry, owned: Item[], report: Report) {
  if (owned.some((item) => item.actorId === actor.id && item.data.compendiumId === entry.id)) {
    throw new Error(entry.name + " is already on this sheet. Change quantity in inventory or review the existing copy.");
  }
  const data = dndHomebrewEquipmentData(entry, actor);
  if (entry.type === "spell") {
    const allowedClasses = labels(data.classes);
    if (allowedClasses.length && !dnd5eSrdActorClassLevels(actor).some((level) => allowedClasses.some((name) => same(name, level.className)))) {
      throw new Error(entry.name + " is available to " + allowedClasses.join(", ") + ".");
    }
    const level = Number(data.level);
    const cost = fields(data.resourceCost);
    // Points pay for this one at its own level, so it never needs a slot.
    if (level && !cost.resource && !Object.entries(fields(actor.data.spellSlots)).some(([key, slot]) =>
      /^level\d+$/.test(key) && Number(key.slice(5)) >= level && Number(fields(slot).max) > 0)) {
      throw new Error(entry.name + " needs a level " + level + " spell slot or higher.");
    }
    report.changes.push(entry.name + " · " + data.spellcastingAbility + " · always prepared" + (cost.resource ? " · costs " + cost.amount + " " + String(cost.resource).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() + "." : level ? " · uses a spell slot." : " · cantrip."));
  } else {
    report.changes.push("Add " + (data.quantity ?? 1) + " × " + entry.name + " to inventory.");
    if (data.requiresAttunement) report.warnings.push("Attune " + entry.name + " after granting it to activate its actions.");
  }
  return { type: entry.type, name: entry.name, data: { ...data, compendiumId: entry.id, compendiumProvenance: entry.provenance } };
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

/** Pure plan. Only a caller with authority over both the campaign and the target may commit it. */
export function planDndHomebrew(
  actor: Actor, owned: Item[], input: Pick<DndHomebrewInput, "target" | "size" | "featsForAdvancement">, selections: Entry[],
): DndHomebrewPlan {
  const { target } = input;
  if (actor.type !== "character" || actor.systemId !== DND_5E_SRD_SYSTEM_ID ||
      (target.mode === "grant" && target.actorId !== actor.id)) throw new Error("Choose a D&D character.");
  if (!selections.length || selections.length > 24 || new Set(selections.map((entry) => entry.id)).size !== selections.length) {
    throw new Error("Choose 1 to 24 different campaign entries.");
  }
  const entries = selections.map(reviewedDndHomebrew);
  const custom = only(entries, "class");
  const species = only(entries, "species");
  const background = only(entries, "background");
  if (!species && input.size) throw new Error("Size requires a species.");
  const report: Report = { changes: [], warnings: [] };
  const hero = { ...actor, data: target.mode === "create" ? newCharacter(actor, target, custom, report) : structuredClone(actor.data) };
  const { data } = hero;
  if (target.mode === "grant" && custom) applyClassOption(hero, custom, report);
  for (const entry of entries.filter((item) => item.type === "subclass")) applySubclass(hero, entry, report);
  if (custom && !dnd5eSrdSubclassOptionsForActor(hero, custom.name).length) {
    const unlock = Number(custom.data.subclassSelectionLevel);
    if (target.mode === "create" && unlock === 1) throw new Error(custom.name + " needs a subclass at level 1. Include one in this review.");
    report.warnings.push("Add a " + custom.name + " subclass before advancing to class level " + unlock + ".");
  }
  if (species) applyDndHomebrewOrigin(hero, species, input.size, report);
  if (background) {
    applyDndHomebrewOrigin(hero, background, undefined, report);
    if (!entries.some((choice) => choice.type === "feat" && choice.data.category === "origin" && same(choice.name, String(background.data.originFeat)))) {
      report.warnings.push("Grant the background feat separately — " + background.data.originFeat + ".");
    }
  }
  const feats = entries.filter((item) => item.type === "feat");
  if (input.featsForAdvancement && !feats.some((feat) => feat.data.category === "general")) throw new Error("Choose a General feat to offer at advancement.");
  for (const entry of feats) {
    if (input.featsForAdvancement && entry.data.category === "general") offerFeat(hero, entry, report);
    else applyDndHomebrewOrigin(hero, entry, undefined, report);
  }
  const className = String(data.class ?? "Unassigned");
  if (target.mode === "create") {
    // Starter pools assume the preset ability scores. Use the final scores
    // after background and feat increases, without refilling existing heroes.
    const pools = defaultDnd5eSrdClassResources(className, 1, data);
    data.resources = pools;
    if (pools.bardicInspiration) report.changes.push("Bardic Inspiration · " + pools.bardicInspiration.max + " per Long Rest.");
  }
  // A new pool starts full, or empty if it builds up. Pools already on the sheet keep their points.
  const pools = homebrewResourcePools(data);
  const added = Object.entries(pools).filter(([key]) => !(key in fields(data.resources)));
  if (added.length) {
    data.resources = { ...fields(data.resources), ...Object.fromEntries(added) };
    report.changes.push(...added.map(([, pool]) => pool.label + " · " + (pool.startsEmpty ? "builds up to " + pool.max : pool.max) + "."));
  }
  const abilities = missingHomebrewAbilities(hero, owned);
  if (abilities.length) report.changes.push("Abilities: " + abilities.map((item) => item.name).join(", ") + ".");
  const items = [...abilities, ...entries.filter((entry) => entry.type === "item" || entry.type === "spell").map((entry) => equipment(hero, entry, owned, report))];
  const previewItems = items.map((item, index) => ({
    ...item, id: "preview-" + index, actorId: actor.id, systemId: actor.systemId, campaignId: actor.campaignId,
    createdAt: actor.createdAt, updatedAt: actor.updatedAt,
  }));
  const rolls = [
    ...dndHomebrewFeatureRolls(hero).filter(({ metadata }) => entries.some((entry) => entry.id === metadata.homebrewEntryId)),
    ...dnd5eSrdActionRolls(hero, [...owned, ...previewItems])
      .filter((roll) => previewItems.some((item) => roll.id.startsWith(item.type + "-" + item.id + "-"))),
  ].map(({ label, formula }) => ({ label, formula }));
  return {
    data, items,
    preview: {
      name: target.mode === "create" ? target.name.trim() : actor.name, className,
      level: dnd5eSrdCharacterLevel(hero), maxHp: Number(fields(data.hp).max ?? 0), hitDie: String(fields(data.hitDice).size ?? "—"),
      skills: dnd5eSrdSkillProficienciesForClass(className, data.skillProficiencies),
      saves: dnd5eSrdSaveProficienciesForClass(className, data.saveProficiencies),
      features: labels(data.features), rolls, ...report,
    },
  };
}
