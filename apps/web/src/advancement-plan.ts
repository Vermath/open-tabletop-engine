import { dnd5eFightingStyles, dnd5eFightingStyleChoices } from "@open-tabletop/api-contracts/dnd-gear";
import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import {
  progressionBoost, progressionResourceMaximum, reviewAdvancementSkills, unmetClassRequirements,
  type AdvancementTrainingSelection, type CharacterProgression, type ProgressionClass, type ProgressionFeat,
} from "@open-tabletop/api-contracts/character-progression";
import { abilityAllocationStatus } from "./advancement-ability.js";
import { titleCaseLabel } from "./sheet-format.js";

/** A device draft contains only decisions. Scores, XP, names and derived
 * information always come from the latest authorized sheet. */
export interface PlannedStep extends Omit<AdvancementTrainingSelection, "multiclassToolId"> {
  classId: string;
  subclassId?: string;
  featId?: string;
  abilityChoices?: Record<string, number>;
}

export interface AdvancementPlan {
  basis: { classId: string; level: number; subclassId?: string }[];
  steps: Record<string, PlannedStep>;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function id(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 256;
}
function skillId(value: unknown) {
  return typeof value === "string" && value.length <= 20 && /^[a-z]+(-[a-z]+)*$/.test(value);
}
function skillSelections(value: unknown, maximum: number) {
  return value === undefined || (Array.isArray(value) && value.length > 0 && value.length <= maximum &&
    new Set(value).size === value.length && value.every(skillId));
}
function validChoice(value: unknown): value is PlannedStep {
  if (!record(value) || !id(value.classId) || (value.subclassId !== undefined && !id(value.subclassId)) ||
      (value.fightingStyle !== undefined && !dnd5eFightingStyles.some(({ id }) => id === value.fightingStyle)) ||
      (value.featId !== undefined && !id(value.featId))) return false;
  if ((value.multiclassSkillId !== undefined && !skillId(value.multiclassSkillId)) ||
      !skillSelections(value.skillExpertiseChoices, 2) || !skillSelections(value.bonusSkillChoices, 3)) return false;
  const points = value.abilityChoices;
  return Object.keys(value).every((key) => [
    "classId", "subclassId", "featId", "fightingStyle", "abilityChoices", "multiclassSkillId", "skillExpertiseChoices", "bonusSkillChoices",
  ].includes(key)) &&
    (points === undefined || (record(points) && Object.entries(points)
      .every(([ability, amount]) => dnd5eAbilities.some((name) => name === ability) && (amount === 1 || amount === 2))));
}

export function isAdvancementPlan(value: unknown): value is AdvancementPlan {
  if (!record(value) || !Array.isArray(value.basis) || !record(value.steps) ||
      Object.keys(value).length !== 2 || !value.basis.length || value.basis.length > 20) return false;
  let total = 0;
  for (const current of value.basis) {
    if (!record(current) || !id(current.classId) || (current.subclassId !== undefined && !id(current.subclassId)) ||
      Object.keys(current).some((key) => !["classId", "level", "subclassId"].includes(key)) ||
      typeof current.level !== "number" || !Number.isInteger(current.level) || current.level < 1) return false;
    total += current.level;
  }
  return total <= 20 && Object.entries(value.steps).every(([level, step]) =>
    /^[1-9]$|^1[0-9]$|^20$/.test(level) && Number(level) > total && validChoice(step));
}

export function currentBuild(model: CharacterProgression): AdvancementPlan | undefined {
  const basis: AdvancementPlan["basis"] = [];
  for (const { className, level, subclassId } of model.currentClasses) {
    const profile = model.classes.find(({ name }) => name.toLowerCase() === className.toLowerCase());
    if (!profile || basis.some((entry) => entry.classId === profile.id)) return;
    basis.push({ classId: profile.id, level, ...(subclassId ? { subclassId } : {}) });
  }
  return basis.length ? { basis, steps: {} } : undefined;
}

/** Compare levels and subclasses, not revision timestamps. An HP edit or
 * XP award should immediately update projections without retiring a plan. */
export function sameBuild(left: AdvancementPlan, right: AdvancementPlan) {
  return left.basis.length === right.basis.length && left.basis.every((entry, index) => {
    const other = right.basis[index]!;
    return entry.classId === other.classId && entry.level === other.level && entry.subclassId === other.subclassId;
  });
}

export function remainingPlan(current: AdvancementPlan, saved: AdvancementPlan): AdvancementPlan {
  const level = current.basis.reduce((sum, entry) => sum + entry.level, 0);
  const entries = Object.entries(saved.steps);
  const steps = Object.fromEntries(entries.filter(([key]) => Number(key) > level));
  // A sparse plan means "continue this class". Preserve that intent even
  // when the last explicit choice is the level that was just committed.
  const prior = entries.filter(([key]) => Number(key) <= level).at(-1)?.[1];
  if (level < 20 && !steps[level + 1] && prior && current.basis.some((entry) => entry.classId === prior.classId)) {
    steps[level + 1] = { classId: prior.classId };
  }
  return { basis: current.basis, steps };
}

type Scores = Record<string, number>;
type HeldClass = { profile: ProgressionClass; level: number; subclassId?: string };

function entryProblems(path: HeldClass[], profile: ProgressionClass, scores: Scores): string[] {
  if (path.some((held) => held.profile.id === profile.id)) return [];
  return [...path.map((held) => held.profile), profile].flatMap((required) => {
    if (!required.multiclassPrerequisites.length) return [`${required.name} has no multiclass requirements defined. Ask the GM to review the class.`];
    const unmet = unmetClassRequirements(required, scores);
    if (!unmet.length) return [];
    const needs = unmet.map(({ ability, minimum }) => `${titleCaseLabel(ability)} ${minimum} (now ${scores[ability] ?? 10})`);
    return [`${required.name} needs ${needs.join(required.multiclassPrerequisiteMode === "any" ? " or " : " and ")}.`];
  });
}

function featProblem(feat: ProgressionFeat, level: number, scores: Scores, features: Set<string>, taken: Set<string>) {
  if (feat.minimumLevel > level) return `Requires character level ${feat.minimumLevel}`;
  if (taken.has(feat.id) && !feat.repeatable) return "Already selected";
  if (feat.requiresFeature && !features.has(feat.requiresFeature)) return `Requires ${feat.requiresFeature}`;
  if (feat.prerequisite) {
    const { anyAbility, minimumScore } = feat.prerequisite;
    if (!anyAbility.some((ability) => (scores[ability] ?? 10) >= minimumScore)) return `Requires ${anyAbility.map(titleCaseLabel).join(" or ")} ${minimumScore}`;
  }
  if (feat.abilityPoints && feat.abilityChoices.reduce((available, ability) => available + Math.max(0, feat.maximumScore - (scores[ability] ?? 10)), 0) < feat.abilityPoints) {
    return "Allowed ability scores have reached their maximum";
  }
}

const modifier = (score = 10) => Math.floor((score - 10) / 2);

function summarize(model: CharacterProgression, path: HeldClass[], level: number, scores: Scores, features: Set<string>) {
  const { proficiencyBonus, xp, resources } = model.levels[level - 1]!;
  let attacks = 1;
  let caster = 0;
  const pools = Object.entries(resources ?? {}).map(([key, max]) => ({ key, max, source: "Origin" }));
  const casters = path.flatMap(({ profile, level }) => {
    const row = profile.levels[level - 1]!;
    attacks = Math.max(attacks, row.attacks ?? 1);
    caster += row.casterLevel ?? 0;
    for (const pool of row.resources ?? []) {
      if (pool.requiresFeature && !features.has(pool.requiresFeature)) continue;
      pools.push({ key: pool.key, max: progressionResourceMaximum(pool, scores), source: profile.name });
    }
    if (!row.spells) return [];
    const attack = proficiencyBonus + modifier(scores[row.spells.ability]);
    return [{ name: profile.name, level, attack, dc: 8 + attack, ...row.spells, pact: row.pact }];
  });
  return { xp, proficiencyBonus, attacks, casters, pools, caster, slots: model.spellSlots[caster - 1] ?? [] };
}

function learnedFeatures({ profile, level, subclassId }: HeldClass) {
  const subclass = profile.subclasses.find((option) => option.id === subclassId);
  return [
    ...profile.levels.slice(0, level).flatMap((row) => row.features),
    ...(subclass?.features.filter((grant) => grant.level <= level).flatMap((grant) => grant.names) ?? []),
  ];
}

/** Same factual schedules as the server, no randomness or simulated mutations.
 * An unfinished level excludes unchosen benefits from all subsequent estimates. */
export function forecast(model: CharacterProgression, plan: AdvancementPlan) {
  const profiles = new Map(model.classes.map((profile) => [profile.id, profile]));
  const path: HeldClass[] = plan.basis.map((entry) => ({ ...entry, profile: profiles.get(entry.classId)! }));
  const start = path.reduce((sum, entry) => sum + entry.level, 0);
  let previous = [...path].sort((left, right) => right.level - left.level)[0]!.profile;
  let scores = model.attributes;
  let hp = model.hitPointMaximum;
  const features = new Set([...model.prerequisitesMet, ...path.flatMap(learnedFeatures)]);
  const learnedStyles = [...(model.learnedFightingStyles ?? [])];
  let skillPool = model.skillPool;
  const taken = new Set(model.feats.filter((feat) => feat.alreadySelected).map((feat) => feat.id));
  let firstIncomplete: number | undefined;
  return Array.from({ length: 20 - start }, (_, index) => {
    const level = start + index + 1;
    const choice = plan.steps[level];
    const profile = profiles.get(choice?.classId ?? previous.id) ?? previous;
    const problems = entryProblems(path, profile, scores);
    if (choice && profile.id !== choice.classId) problems.unshift("The planned class is unavailable. Choose a different class.");
    const entry = path.find((held) => held.profile.id === profile.id);
    const classLevel = (entry?.level ?? 0) + 1;
    const milestone = profile.levels[classLevel - 1]!;
    const needsSubclass = !entry?.subclassId && classLevel >= profile.subclassSelectionLevel;
    const subclasses = profile.subclasses.filter((option) => option.selectionLevel <= classLevel);
    const subclass = subclasses.find((option) => option.id === (entry?.subclassId ?? choice?.subclassId));
    if (needsSubclass && !subclass) problems.push(subclasses.length ? "Choose a subclass." : "Ask the GM to attach a subclass.");
    if (choice?.subclassId && !needsSubclass) problems.push("Remove the subclass choice for this level.");
    const next: HeldClass = { profile, level: classLevel, subclassId: subclass?.id };
    if (entry) Object.assign(entry, next);
    else path.push(next);
    const gained = learnedFeatures(next).filter((feature) => !features.has(feature));
    const entryTraining = !entry && profile.training ? {
      ...profile.training,
      skillChoices: profile.training.skillChoices.filter((id) => !skillPool || skillPool.untrained.includes(id)),
    } : undefined;
    const skillId = choice?.multiclassSkillId;
    const entrySkill = skillId && entryTraining?.skillChoices.includes(skillId) ? skillId : undefined;
    if (skillId && !entrySkill) problems.push("This new skill is no longer available. Choose another skill or clear this level.");
    const skills = skillPool && reviewAdvancementSkills(skillPool, profile.name, classLevel, subclass?.id,
      { ...choice, multiclassSkillId: entrySkill });
    if (skills) {
      skillPool = skills.next;
      if (skills.issue) problems.push(skills.issue.message);
      else if (skills.grant && choice?.[skills.grant.field]) {
        gained.push(skills.grant.title + ": " + choice[skills.grant.field]!.map(titleCaseLabel).join(", "));
      }
    }
    const styleChoices = dnd5eFightingStyleChoices(profile.name, classLevel, subclass?.id, learnedStyles);
    const style = styleChoices?.find(({ id }) => id === choice?.fightingStyle);
    if (choice?.fightingStyle && !style) problems.push("This Fighting Style is already learned or unavailable. Choose another or clear this level.");
    if (style) {
      learnedStyles.push(style.id);
      gained.push("Fighting Style: " + style.name);
    }
    gained.forEach((feature) => features.add(feature));
    const before = scores;
    scores = { ...scores };
    const growth = milestone.abilityBoost;
    if (growth) for (const ability of growth.abilities) scores[ability] = progressionBoost(scores[ability] ?? 10, growth.points, growth.maximum);
    const feats = milestone.feat ? model.feats.map((feat) => ({ feat, problem: featProblem(feat, level, before, features, taken) })) : [];
    const selected = feats.find(({ feat }) => feat.id === choice?.featId);
    const feat = selected?.feat;
    if (milestone.feat && !feat) problems.push("Choose a feat or Ability Score Improvement.");
    if (!milestone.feat && choice?.featId) problems.push("Remove the feat choice for this level.");
    const allocation = feat && abilityAllocationStatus(before, feat, choice?.abilityChoices ?? {});
    let featHitPoints = 0;
    if (selected?.problem) problems.push(selected.problem);
    else if (allocation?.error) problems.push(allocation.error);
    else if (feat) {
      taken.add(feat.id);
      featHitPoints = feat.hitPointBonus ?? 0;
      for (const [ability, amount] of Object.entries(choice?.abilityChoices ?? {})) scores[ability] = (scores[ability] ?? 10) + amount;
    }
    const bonus = subclass?.hitPoints;
    const subclassGain = bonus ? (classLevel === subclass.selectionLevel ? bonus.atSelection : bonus.perClassLevel) : 0;
    const hpGain = Math.max(1, profile.fixedHitPoints + modifier(before.constitution)) + model.bonusHitPointsPerLevel
      + subclassGain + featHitPoints + level * (modifier(scores.constitution) - modifier(before.constitution));
    hp += hpGain;
    previous = profile;
    if (problems.length) firstIncomplete ??= level;
    return {
      level, classLevel, profile, milestone, needsSubclass, subclasses, subclass, styleChoices, feats, feat, allocation, scores,
      before, gained, hp, hpGain, problems, firstIncomplete, entryTraining, entrySkill, skillGrant: skills?.grant,
      classes: path.map((held) => ({ name: held.profile.name, level: held.level, hitDie: held.profile.hitDie })),
      ...summarize(model, path, level, scores, features),
    };
  });
}

export type ProjectedLevel = ReturnType<typeof forecast>[number];
