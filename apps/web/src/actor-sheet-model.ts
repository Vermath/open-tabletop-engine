import type { Actor, Item, Token, VisionPoint } from "@open-tabletop/core";
import type { ActorActionOption, ActorCoreArmorClass, ActorSheetQuickRoll, RulesCompendiumEntry } from "./actor-sheet-data.js";
import type { Snapshot } from "./api.js";
import { dnd5eSrdClassLevel } from "./dnd-class-levels.js";
import { numericValue, recordValue, stringValue, titleCaseLabel } from "./sheet-format.js";

export interface ActorCoreStatisticRoll {
  rollId: string;
  formula: string;
  d20Mode?: "normal" | "advantage" | "disadvantage";
  advantageSources?: string[];
  disadvantageSources?: string[];
  automaticFailure?: boolean;
  conditionSources?: string[];
  conditionPenalty?: number;
}

export interface ActorCoreAbilityRow {
  key: string;
  label: string;
  score?: number;
  modifier?: number;
  check?: ActorCoreStatisticRoll;
  save?: ActorCoreStatisticRoll;
}

export interface ActorCoreDeathSave {
  rollId: string;
  formula: string;
  successes: number;
  failures: number;
  /** Terminal lifecycle already reached; when set, no further rolls are made. */
  state?: "stable" | "dead";
}

export interface ActorCoreStatistics {
  abilities: ActorCoreAbilityRow[];
  initiative?: ActorCoreStatisticRoll;
  armorClass?: ActorCoreArmorClass;
  speed?: number;
  passives: Array<{ id: string; label: string; value: number }>;
  skills: Array<ActorCoreStatisticRoll & { label: string }>;
  /** Present only for a character at 0 Hit Points. */
  deathSave?: ActorCoreDeathSave;
}

/**
 * Reads the flat numeric modifier out of a server-computed roll formula such
 * as "1d20+5", "2d20kh1-1", or "1d20+3+1d4". This is display-only parsing of
 * an authoritative formula; the client never constructs roll math itself.
 */
export function rollFormulaModifier(formula: string): number | undefined {
  if (!/\dd\d/i.test(formula)) return undefined;
  const terms = formula.replace(/\s+/g, "").match(/[+-]\d+(?=$|[+-])/g);
  if (!terms) return 0;
  return terms.reduce((sum, term) => sum + Number(term), 0);
}

export const passiveSkillIds = [
  { skillRollId: "skill-perception", id: "passive-perception", label: "Passive Perception" },
  { skillRollId: "skill-insight", id: "passive-insight", label: "Passive Insight" },
  { skillRollId: "skill-investigation", id: "passive-investigation", label: "Passive Investigation" }
];

export function actorCoreStatisticRoll(roll: ActorSheetQuickRoll): ActorCoreStatisticRoll {
  const metadata = recordValue(roll.metadata);
  const d20Mode = metadata.d20Mode === "normal" || metadata.d20Mode === "advantage" || metadata.d20Mode === "disadvantage" ? metadata.d20Mode : undefined;
  const sources = (key: "advantageSources" | "disadvantageSources" | "conditionSources") => Array.isArray(metadata[key])
    ? metadata[key].filter((source): source is string => typeof source === "string" && source.trim().length > 0)
    : [];
  const advantageSources = sources("advantageSources");
  const disadvantageSources = sources("disadvantageSources");
  const conditionSources = sources("conditionSources");
  return {
    rollId: roll.id,
    formula: roll.formula,
    ...(d20Mode ? { d20Mode } : {}),
    ...(advantageSources.length > 0 ? { advantageSources } : {}),
    ...(disadvantageSources.length > 0 ? { disadvantageSources } : {}),
    ...(metadata.automaticFailure === true ? { automaticFailure: true } : {}),
    ...(metadata.automaticFailure === true && conditionSources.length > 0 ? { conditionSources } : {}),
    ...(typeof metadata.conditionPenalty === "number" && Number.isSafeInteger(metadata.conditionPenalty) && metadata.conditionPenalty < 0
      ? { conditionPenalty: metadata.conditionPenalty } : {}),
  };
}

/**
 * Derives the session-sheet core statistics view model from an authoritative
 * `GET .../actors/:actorId/sheet` payload. Every formula and roll id comes
 * from the server quick-roll list, so proficiency, expertise, condition, and
 * item effects are already applied.
 */
export function actorCoreStatistics(sheet: { quickRolls?: ActorSheetQuickRoll[]; data?: Record<string, unknown>; defense?: unknown }, context?: { actorType?: string }): ActorCoreStatistics {
  const quickRolls = Array.isArray(sheet.quickRolls) ? sheet.quickRolls : [];
  const data = recordValue(sheet.data);
  const attributes = recordValue(data.attributes);
  const abilities = quickRolls
    .filter((roll) => roll.id.startsWith("ability-") || roll.id.startsWith("aptitude-"))
    .map((roll) => {
      const key = roll.id.slice(roll.id.indexOf("-") + 1);
      const save = quickRolls.find((candidate) => candidate.id === `save-${key}`);
      const score = numericValue(attributes[key], Number.NaN);
      const modifier = rollFormulaModifier(roll.formula);
      return {
        key,
        label: titleCaseLabel(key),
        ...(Number.isFinite(score) ? { score } : {}),
        ...(modifier !== undefined ? { modifier } : {}),
        check: actorCoreStatisticRoll(roll),
        ...(save ? { save: actorCoreStatisticRoll(save) } : {})
      };
    });
  const initiative = quickRolls.find((roll) => roll.id === "initiative");
  const armorClassValue = numericValue(data.armorClass, Number.NaN);
  const armorClassDetails = recordValue(data.armorClassDetails);
  const armorName = stringValue(armorClassDetails.armorName);
  const calculationOverride = armorClassDetails.calculationOverride === true;
  const overrideReason = stringValue(armorClassDetails.calculationOverrideReason);
  const baseValue = numericValue(armorClassDetails.calculationOverrideBaseValue, Number.NaN);
  const requiresReview = armorClassDetails.requiresReview === true;
  const legacyStoredValue = numericValue(armorClassDetails.legacyStoredValue, Number.NaN);
  const reviewReason = stringValue(armorClassDetails.reviewReason);
  const armorClassLabel = calculationOverride
    ? `${armorName ?? "Derived Armor Class"}; override${Number.isFinite(baseValue) ? ` ${baseValue} -> ${armorClassValue}` : ""}${overrideReason ? `: ${overrideReason}` : ""}`
    : requiresReview
      ? `${armorName ?? "Derived Armor Class"}; legacy AC${Number.isFinite(legacyStoredValue) ? ` ${legacyStoredValue}` : ""} requires review${reviewReason ? `: ${reviewReason}` : ""}`
      : armorName;
  const defense = recordValue(sheet.defense);
  const defenseParts = Array.isArray(defense.parts) ? defense.parts.map(recordValue).map((part) => `${stringValue(part.label)} ${numericValue(part.value, 0)}`) : [];
  const armorClass: ActorCoreArmorClass | undefined = typeof defense.value === "number"
    ? { value: defense.value, name: "Defense", label: defenseParts.join(" · ") }
    : Number.isFinite(armorClassValue)
    ? {
        value: armorClassValue,
        ...(armorClassLabel ? { label: armorClassLabel } : {}),
        ...(calculationOverride ? { calculationOverride: true } : {}),
        ...(overrideReason ? { overrideReason } : {}),
        ...(Number.isFinite(baseValue) ? { baseValue } : {}),
        ...(requiresReview ? { requiresReview: true } : {}),
        ...(Number.isFinite(legacyStoredValue) ? { legacyStoredValue } : {}),
        ...(reviewReason ? { reviewReason } : {}),
      }
    : undefined;
  const speed = numericValue(data.effectiveSpeed ?? data.speed, Number.NaN);
  const skills = quickRolls
    .filter((roll) => roll.id.startsWith("skill-"))
    .map((roll) => ({ ...actorCoreStatisticRoll(roll), label: roll.label.replace(/ Check$/i, "") }));
  const passives = passiveSkillIds.flatMap((passive) => {
    if (passive.id === "passive-perception" && typeof data.passivePerception === "number" && Number.isFinite(data.passivePerception)) {
      return [{ id: passive.id, label: passive.label, value: data.passivePerception }];
    }
    const skill = quickRolls.find((roll) => roll.id === passive.skillRollId);
    const modifier = skill ? rollFormulaModifier(skill.formula) : undefined;
    return skill && modifier !== undefined ? [{ id: passive.id, label: passive.label, value: 10 + modifier }] : [];
  });
  // The server "death-save" quick roll is exposed only while it can matter: a
  // character at 0 HP that is not already dead. Counters and the terminal
  // state come from the same authoritative sheet payload.
  const deathSaveRoll = quickRolls.find((roll) => roll.id === "death-save");
  const hpCurrent = numericValue(recordValue(data.hp).current, Number.NaN);
  const lifeState = typeof data.lifeState === "string" ? data.lifeState.trim().toLowerCase() : "";
  const deathSaves = recordValue(data.deathSaves);
  const boundedSaveCounter = (value: unknown): number => Math.max(0, Math.min(3, Math.floor(numericValue(value, 0))));
  const character = (context?.actorType ?? "character").trim().toLowerCase() === "character";
  const deathSave = deathSaveRoll && character && Number.isFinite(hpCurrent) && hpCurrent <= 0
    ? {
        rollId: deathSaveRoll.id,
        formula: deathSaveRoll.formula,
        successes: boundedSaveCounter(deathSaves.successes),
        failures: boundedSaveCounter(deathSaves.failures),
        ...(lifeState === "stable" ? { state: "stable" as const } : lifeState === "dead" ? { state: "dead" as const } : {})
      }
    : undefined;
  return {
    abilities,
    ...(initiative ? { initiative: actorCoreStatisticRoll(initiative) } : {}),
    ...(armorClass ? { armorClass } : {}),
    ...(Number.isFinite(speed) ? { speed } : {}),
    passives,
    skills,
    ...(deathSave ? { deathSave } : {})
  };
}

function tokenLayer(token?: Pick<Token, "layer">): Token["layer"] {
  return token?.layer === "map" || token?.layer === "gm" || token?.layer === "player" ? token.layer : "player";
}

export function tokenPlayerOwnerIds(members: Snapshot["members"]): string[] {
  return members.filter((member) => member.role === "player").map((member) => member.userId).sort();
}

export function sameStringSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const normalizedLeft = [...left].sort();
  const normalizedRight = [...right].sort();
  return normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

export function tokenPermissionPresetLabel(token: Token, playerOwnerIds: string[]): string {
  if (tokenLayer(token) === "gm") return "GM layer";
  if (tokenLayer(token) === "map") return "Map layer";
  const tokenOwnerIds = token.ownerUserIds ?? [];
  if (token.hidden && token.locked && tokenOwnerIds.length === 0) return "Hidden GM hold";
  if (!token.hidden && token.locked && tokenOwnerIds.length === 0) return "GM locked";
  if (!token.hidden && !token.locked && tokenOwnerIds.length === 0) return "Target only";
  if (!token.hidden && !token.locked && sameStringSet(tokenOwnerIds, playerOwnerIds)) return "Party controlled";
  return "Custom";
}

export function isPointInsidePoints(point: VisionPoint, points: VisionPoint[]): boolean {
  if (points.length < 3) return false;
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const currentPoint = points[index]!;
    const previousPoint = points[previous]!;
    const crosses = currentPoint.y > point.y !== previousPoint.y > point.y;
    const xAtY = ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) / (previousPoint.y - currentPoint.y || 1) + currentPoint.x;
    if (crosses && point.x < xAtY) inside = !inside;
  }
  return inside;
}

export const quickActorConditionIds = ["prone", "poisoned", "stunned", "restrained", "frightened", "marked"];

export function actorResourceLabels(actor: Actor): string[] {
  return Object.entries(recordValue(actor.data.resources)).flatMap(([key, value]) => {
    if (typeof value === "number" && Number.isFinite(value)) return `${titleCaseLabel(key)} ${value}`;
    const pool = recordValue(value);
    const current = numericValue(pool.current, NaN);
    const max = numericValue(pool.max, NaN);
    if (!Number.isFinite(current) || !Number.isFinite(max)) return [];
    return `${titleCaseLabel(key)} ${current}/${max}`;
  });
}

export function actorResourceControls(actor: Actor): { key: string; label: string; current: number }[] {
  return Object.entries(recordValue(actor.data.resources)).flatMap(([key, value]) => {
    const pool = recordValue(value);
    const current = numericValue(pool.current, NaN);
    if (Number.isFinite(current)) return [{ key, label: titleCaseLabel(key), current }];
    if (typeof value === "number" && Number.isFinite(value)) return [{ key, label: titleCaseLabel(key), current: value }];
    return [];
  });
}

export function actorResourceUpdate(actor: Actor, key: string, current: number): Record<string, unknown> {
  const resources = { ...recordValue(actor.data.resources) };
  const nextCurrent = Number.isFinite(current) ? Math.max(0, Math.floor(current)) : 0;
  const existing = resources[key];
  const pool = recordValue(existing);
  resources[key] = Object.keys(pool).length > 0 ? { ...pool, current: nextCurrent } : nextCurrent;
  return resources;
}

export function actorCombatResource(actor: Actor): { key: string; label: string } | undefined {
  for (const [key, value] of Object.entries(recordValue(actor.data.resources))) {
    const pool = recordValue(value);
    const current = numericValue(pool.current, NaN);
    const max = numericValue(pool.max, NaN);
    if (Number.isFinite(current) && Number.isFinite(max)) return { key, label: `${titleCaseLabel(key)} ${current}/${max}` };
    if (typeof value === "number" && Number.isFinite(value)) return { key, label: `${titleCaseLabel(key)} ${value}` };
  }
  return undefined;
}

export function actorCombatStateLabels(actor: Actor): string[] {
  const labels: string[] = [];
  const deathSaves = recordValue(actor.data.deathSaves);
  const successes = numericValue(deathSaves.successes, NaN);
  const failures = numericValue(deathSaves.failures, NaN);
  if (Number.isFinite(successes) || Number.isFinite(failures)) {
    labels.push(`Death saves ${Number.isFinite(successes) ? successes : 0}/3 successes, ${Number.isFinite(failures) ? failures : 0}/3 failures`);
  }
  const combatState = recordValue(actor.data.combatState);
  if (combatState.deathSaveOutcome === "stable") labels.push("Stable");
  if (combatState.deathSaveOutcome === "dead") labels.push("Dead");
  const readiness = typeof combatState.readiness === "string" && combatState.readiness !== "normal" ? combatState.readiness : undefined;
  if (readiness) labels.push(titleCaseLabel(readiness));
  if (combatState.defeated === true) labels.push("Defeated");
  if (combatState.resourceUsed === true) labels.push(`${typeof combatState.resourceLabel === "string" ? combatState.resourceLabel : "Resource"} used${combatState.resourceSpent === true ? " and depleted" : ""}`);
  return labels;
}

export function isPurchasableCompendiumEntry(actor: Actor, entry: RulesCompendiumEntry): boolean {
  return actor.systemId === "dnd-5e-srd" && entry.type !== "condition" && Number.isFinite(numericValue(entry.data.costGp, NaN));
}

export function actorActionSupportsEffect(action: ActorActionOption | undefined): boolean {
  if (!action) return false;
  if (action.rollId.startsWith("homebrew-")) return action.rollId.endsWith("-damage") || action.rollId.endsWith("-healing");
  if (action.rollId === "feature-stunning-strike") return true;
  if (action.rollId.endsWith("-attack")) return false;
  const effectText = `${action.rollId} ${action.label} ${action.description}`.toLowerCase();
  return action.rollId.endsWith("-healing") || action.rollId.endsWith("-damage") || /\b(healing|damage|condition|effect)\b/.test(effectText);
}

/** One stored spell may combine an early choice and a future lineage grant.
 * Use the private sheet's level-specific view only for the exact item it read. */
export function actorSheetItems(actor: Actor | undefined, items: Item[], spells?: Item[]): Item[] {
  if (!actor || actor.systemId !== "dnd-5e-srd" || !spells?.length) return items;
  const merged = new Map(spells.filter((item) => item.type === "spell" && item.actorId === actor.id &&
    item.campaignId === actor.campaignId && item.systemId === actor.systemId &&
    (item.data.classSpell === true || item.data.originFeatSpell === true) && item.data.speciesSpell === true).map((item) => [item.id, item]));
  if (!merged.size) return items;
  return items.map((item) => {
    const view = merged.get(item.id);
    return view && item.updatedAt === view.updatedAt && item.actorId === view.actorId && item.type === "spell" &&
      item.campaignId === view.campaignId && item.systemId === view.systemId ? view : item;
  });
}

export function dnd5eSrdArcaneRecoverySelection(actor: Actor): Record<string, number> | undefined {
  if (actor.systemId !== "dnd-5e-srd" || dnd5eSrdClassLevel(actor, "Wizard") < 1) return undefined;
  const arcaneRecovery = recordValue(recordValue(actor.data.resources).arcaneRecovery);
  if (numericValue(arcaneRecovery.current, 0) <= 0) return undefined;
  const slots = recordValue(actor.data.spellSlots);
  let remaining = Math.ceil(Math.max(1, dnd5eSrdClassLevel(actor, "Wizard")) / 2);
  const selection: Record<string, number> = {};
  for (let slotLevel = 1; slotLevel <= 5 && remaining > 0; slotLevel += 1) {
    const key = `level${slotLevel}`;
    const slot = recordValue(slots[key]);
    const expended = Math.max(0, numericValue(slot.max, 0) - numericValue(slot.current, 0));
    const recoverable = Math.min(expended, Math.floor(remaining / slotLevel));
    if (recoverable > 0) {
      selection[key] = recoverable;
      remaining -= recoverable * slotLevel;
    }
  }
  return Object.keys(selection).length > 0 ? selection : undefined;
}
