import type { PartyRestChoice, PartyRestKind, PartyRestRecovery, StoredPartyRestParticipant } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { validateDnd5eSrdActor, type SystemRestResult } from "@open-tabletop/system-sdk";
import { dnd5eSrdServerRestHitDice, planRestHitDice } from "./actor-advancement.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { applySystemRest } from "./system-catalog.js";

const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const label = (key: string) => key.replace(/([a-z])(\d|[A-Z])/g, "$1 $2").replace(/[_-]+/g, " ")
  .replace(/^./, first => first.toUpperCase()).slice(0, 100);

/** Summarize the actual result. Never send actor JSON, custom notes or effect payloads. */
function summarize(actor: Actor, result: SystemRestResult): PartyRestRecovery {
  const { data, recovered } = result;
  const changes: PartyRestRecovery["changes"] = [];
  function pool(name: string, previous: unknown, next: unknown) {
    const before = number(record(previous).current);
    const after = number(record(next).current);
    if (before !== after) changes.push({ pool: name, before, after });
  }
  if (Array.isArray(data.hitDicePools) && Array.isArray(actor.data.hitDicePools)) {
    const previous = actor.data.hitDicePools.filter(isRecord);
    for (const entry of data.hitDicePools.filter(isRecord)) {
      pool(String(entry.className) + " Hit Dice", previous.find(p => p.className === entry.className), entry);
    }
  } else pool("Hit Dice", actor.data.hitDice, data.hitDice);

  for (const [kind, name] of Object.entries({ resources: "", spellSlots: "Spell slot · ", pactSlots: "Pact slot · " })) {
    const previous = record(actor.data[kind]);
    const next = record(data[kind]);
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) pool(name + label(key), previous[key], next[key]);
  }

  const spent = Array.isArray(recovered.hitDice) ? recovered.hitDice.filter(isRecord).map(die => ({
    className: String(die.className), size: String(die.size), roll: number(die.roll),
    modifier: number(die.modifier), healed: number(die.healed),
  })) : [];
  const effects: string[] = result.removedConditions.map(entry => "Removed " + entry.name);
  if (recovered.exhaustionReducedBy && !result.removedConditions.some(entry => entry.id === "exhaustion")) effects.push("Exhaustion reduced by 1");
  if (recovered.heroicInspiration) effects.push("Gained Heroic Inspiration");
  if (recovered.rageEnded) effects.push("Rage ended");
  if (Array.isArray(recovered.potionsEnded)) for (const name of new Set(recovered.potionsEnded)) effects.push(name + " ended");
  if (recovered.effectsEnded) effects.push("Other effects ended · " + number(recovered.effectsEnded));
  if (recovered.temporaryHitPointsCleared) effects.push("Temporary HP cleared · " + number(recovered.temporaryHitPointsCleared));
  if (recovered.hitPointMaximumRestored) effects.push("Maximum HP +" + number(recovered.hitPointMaximumRestored));
  for (const [key, amount] of Object.entries(record(recovered.abilityScoresRestored))) effects.push(label(key) + " +" + number(amount));
  if (Array.isArray(recovered.rechargedActions)) effects.push("Recharged actions · " + recovered.rechargedActions.length);

  const hp = { before: number(record(actor.data.hp).current), after: number(record(data.hp).current), max: number(record(data.hp).max) };
  return { hp, spent, changes, effects };
}

function rest(actor: Actor, kind: PartyRestKind, sorcerousRestoration: boolean, rolls?: StoredPartyRestParticipant["rolls"]) {
  const problem = validateDnd5eSrdActor(actor).issues.find(row => row.severity === "error");
  if (problem) throw new Error(problem.message);
  // applySystemRest enforces the same dead, defeated and zero HP restrictions as the individual sheet.
  const result = applySystemRest(actor, kind, { hitDice: rolls, sorcerousRestoration });
  if (sorcerousRestoration && !result.recovered.sorcerousRestoration) throw new Error("Sorcerous Restoration is unavailable.");
  return result;
}

export function checkRestChoices(actor: Actor, choice: PartyRestChoice) {
  planRestHitDice(actor, choice.hitDice);
  rest(actor, "short", !!choice.sorcerousRestoration);
}

export function prepareRecovery(actor: Actor, kind: PartyRestKind, choice?: PartyRestChoice) {
  const rolls = choice?.hitDice.length ? dnd5eSrdServerRestHitDice(actor, choice.hitDice) : undefined;
  const result = rest(actor, kind, !!choice?.sorcerousRestoration, rolls);
  const recovery = summarize(actor, result);
  if (JSON.stringify(recovery).length > 16_384) throw new Error("This recovery needs individual review on the character sheet.");
  return { rolls, recovery, resultHash: hashStableJson(result.data) };
}

/** Re-run with the server rolls, never with client results or newly generated rolls. */
export function confirmRecovery(actor: Actor, kind: PartyRestKind, row: StoredPartyRestParticipant) {
  const result = rest(actor, kind, !!row.choice?.sorcerousRestoration, row.rolls);
  if (hashStableJson(result.data) !== row.resultHash) throw new Error("Recovery changed. Cancel and review a new rest.");
  return result;
}
