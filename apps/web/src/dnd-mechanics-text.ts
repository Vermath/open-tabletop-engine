import type { DndCustomContentKind } from "@open-tabletop/api-contracts";
import { dndSpellBoostSummary } from "@open-tabletop/api-contracts/dnd-spell-effects";
import { ruleEventNames, ruleTargetNames, type GameRuleEvent, type RuleProgram, type RuleStep } from "@open-tabletop/api-contracts/table-rules";
import { intervalNames } from "./table-rule-program.js";

type Fields = Record<string, unknown>;
const object = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const words = (value: unknown) => typeof value === "string" ? value : "";
const list = (value: unknown) => Array.isArray(value) ? value.filter((row): row is string => typeof row === "string").join(", ") : "";
const rows = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const resource = (value: unknown) => words(value).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** Dice the way a person would say them. */
export const diceText = (value: unknown) => words(value).replace("+@spellcasting", " + spellcasting modifier");

const zoneTimes: Record<string, string> = { entry: "when a creature enters", start: "at the start of its turn", end: "at the end of its turn" };
const timings: Record<string, string> = { action: "Action", bonus: "Bonus action", reaction: "Reaction" };

/** What a spell or ability will do by itself, one short line per part. */
export function mechanicLines(data: Fields): string[] {
  const { areaEffect, zone, resourceCost, resourceGain, creature } = data;
  const area = object(areaEffect), lasting = object(zone), cost = object(resourceCost), gain = object(resourceGain), called = object(creature);
  const grown = rows(data.levelScaling).map((row) => diceText(row.formula) + " at level " + row.level).join(", ");
  return [
    areaEffect && area.sizeFt + "-foot " + area.shape + (data.affects === "allies" ? ", allies only" : data.affects === "enemies" ? ", enemies only" : ""),
    data.targetCount && "Up to " + data.targetCount + (data.targetCount === 1 ? " target" : " targets") + (data.targetsPerSlot ? ", " + data.targetsPerSlot + " more for each higher slot level" : ""),
    data.secondaryDamageFormula && "Also " + diceText(data.secondaryDamageFormula) + " " + data.secondaryDamageType + " damage",
    data.upcastFormula && "+" + diceText(data.upcastFormula) + " for each higher slot level",
    grown && "Grows to " + grown,
    data.temporaryHitPoints && "Gives temporary Hit Points",
    list(data.conditions) && "Target is " + list(data.conditions) + (data.conditionDuration ? " for " + data.conditionDuration : "") + (data.repeatSave ? ", with a new save each turn" : ""),
    list(data.conditionsEnded) && "Ends " + list(data.conditionsEnded),
    data.boost && dndSpellBoostSummary({ boost: object(data.boost) }),
    list(data.resistance) && "Resistance to " + list(data.resistance),
    list(data.immunity) && "Immunity to " + list(data.immunity),
    list(data.conditionImmunity) && "Can’t be " + list(data.conditionImmunity),
    list(data.vulnerability) && "Vulnerability to " + list(data.vulnerability),
    zone && ["Stays on the map" + (lasting.followsCaster ? " and follows its caster" : ""), lasting.difficultTerrain && "difficult terrain",
      Array.isArray(lasting.triggers) && lasting.triggers.length && "acts " + lasting.triggers.map((when) => zoneTimes[String(when)]).join(", ")].filter(Boolean).join(", "),
    resourceCost && "Costs " + cost.amount + " " + resource(cost.resource),
    resourceGain && "Gains " + gain.amount + " " + resource(gain.resource),
    creature && (called.kind === "transformation" ? "Turns you into " : "Calls ") + rows(called.forms).map((form) => form.name).join(" or "),
  ].filter((line): line is string => typeof line === "string" && !!line);
}

function stepText(step: RuleStep): string {
  const until = "until" in step ? { sourceStart: " until your next turn", targetStart: " until its turn starts", targetEnd: " until its turn ends",
    roundStart: " until the next round", combatEnd: " until combat ends" }[step.until] : "";
  switch (step.kind) {
    case "damage": return step.amount + " " + step.damageType + " damage";
    case "heal": return "heal " + step.amount;
    case "temporaryHp": return step.amount + " temporary Hit Points";
    case "resource": return (step.delta > 0 ? "gain " : "lose ") + Math.abs(step.delta) + " " + resource(step.resource);
    case "speed": return (step.delta > 0 ? "+" : "") + step.delta + " ft speed" + until;
    case "condition": return step.condition + until;
    case "resistance": return "resistance to " + step.damageType + until;
    case "advantage": case "disadvantage": return step.kind + " on " + (step.roll === "check" ? "ability check" : step.roll) + "s" + until;
  }
}

export function triggerText(raw: unknown): string {
  const { event, received, program } = object(raw) as { event?: GameRuleEvent; received?: boolean; program?: RuleProgram };
  if (!event || !program || !Array.isArray(program.steps)) return "";
  const who = program.target === "source" ? "you" : received ? "whoever caused it" : ruleTargetNames[program.target].toLowerCase();
  return (received ? "Happens to you · " : "") + ruleEventNames[event] + " → " + program.steps.map(stepText).join(", ") + " (" + who +
    (program.limit === "none" ? "" : ", " + intervalNames[program.limit].toLowerCase()) + ")";
}

/** Everything one feature, trait or benefit does by itself. */
export function featureLines(row: Fields): string[] {
  const ability = object(row.ability);
  const uses = row.ability ? [
    [timings[words(ability.timing)], words(ability.range), words(ability.duration), ability.concentration && "Concentration"].filter(Boolean).join(" · "),
    [ability.attackType && capital(words(ability.attackType)) + " attack", ability.saveAbility && capital(words(ability.saveAbility)) + " save" + (ability.saveSuccess === "half" ? " for half" : ""),
      ability.damageFormula && diceText(ability.damageFormula) + " " + ability.damageType, ability.healingFormula && diceText(ability.healingFormula) + (ability.temporaryHitPoints ? "" : " healing")].filter(Boolean).join(" · "),
    ...mechanicLines(ability),
  ] : [];
  const passive = mechanicLines(object(row.passive)).map((line) => "Always · " + line);
  return [...uses, ...passive, ...(Array.isArray(row.triggers) ? row.triggers : []).map(triggerText)].filter(Boolean);
}

export function poolLines(value: unknown): string[] {
  return rows(value).map((pool) => {
    const steps = rows(pool.maximum);
    return pool.name + " · up to " + steps.map((step) => step.max + (steps.length > 1 ? " at level " + step.level : "")).join(", ") +
      (pool.startsEmpty ? " · starts empty" : pool.recovery === "none" ? "" : " · back on a " + pool.recovery + " rest");
  });
}

const plurals: Record<string, string> = { class: "classes", subclass: "subclasses", species: "species" };
export function countText(counts: Partial<Record<DndCustomContentKind, number>>): string {
  return Object.entries(counts).filter(([, count]) => count).map(([kind, count]) =>
    count + " " + (count === 1 ? kind : plurals[kind] ?? kind + "s")).join(", ") || "Empty";
}
