import { ruleStepLabel, type RuleBinding, type RuleRollReceipt, type StoredRuleUse } from "@open-tabletop/api-contracts/table-rules";
import { nowIso, type Actor, type Combat, type StoredTableRule } from "@open-tabletop/core";
import {
  applyDnd5eSrdCombatVitals, DND_5E_SRD_SYSTEM_ID, dnd5eSrdRuleReaction, resolveRuleSteps,
  type Dnd5eSrdDamageComponent,
} from "@open-tabletop/system-sdk";
import { actorItems } from "./campaign-record-access.js";
import { syncCombatDefeatedFromActorIds } from "./combat-actor-sync.js";
import { resolveDamageBatch } from "./dnd-damage-batch.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { gamePlan, ruleCombat, ruleResource } from "./table-rule-characters.js";
import { withRuleModifier } from "./table-rule-modifiers.js";

export interface RuleBatch {
  actors: Actor[];
  combat?: Combat;
  rolls: RuleRollReceipt[];
  changes: string[];
  uses: StoredRuleUse[];
}

function updateResource(actor: Actor, key: string, delta: number) {
  const resource = ruleResource(actor.data, key);
  if (!resource || !isRecord(actor.data.resources)) throw new Error("Choose an existing resource pool on " + actor.name + ".");
  const current = Math.min(resource.max, resource.current + delta);
  if (current < 0) throw new Error("Insufficient " + key + " on " + actor.name + ".");
  return {
    data: { ...actor.data, resources: { ...actor.data.resources, [key]: { ...resource, current } } },
    summary: actor.name + " · " + key + " " + resource.current + " → " + current,
  };
}

/** The bundled non-SRD adapters expose optional, explicit HP pools. Never infer a system's death or defense rules. */
function simpleVitals(actor: Actor, delta: number) {
  const hp = actor.data.hp;
  if (!isRecord(hp) || typeof hp.current !== "number" || typeof hp.max !== "number" ||
      !Number.isSafeInteger(hp.current) || !Number.isSafeInteger(hp.max) || hp.current < 0 || hp.max < hp.current) {
    throw new Error("This character has no compatible hit point pool.");
  }
  const current = Math.max(0, Math.min(hp.max, hp.current + delta));
  return { data: { ...actor.data, hp: { ...hp, current } }, summary: actor.name + " · HP " + hp.current + " → " + current };
}

/** Prepare every sheet, linked effect and combatant on copies. Throwing here cannot leave a partial cost or roll behind. */
export function prepareRuleBatch(store: StateStore, campaignId: string, rule: StoredTableRule, binding: RuleBinding): RuleBatch | undefined {
  const context = gamePlan(store, campaignId, rule, binding);
  if (!context) return;
  const { plan, world, game } = context;
  if (plan.status !== "ready") throw new Error(plan.reason);
  const now = nowIso();
  const changes: string[] = [];
  const rolls: RuleRollReceipt[] = [];
  const actors = new Map(store.state.actors.filter((row) => row.campaignId === campaignId).map((actor) => [actor.id, actor]));
  const changed = new Set<string>();
  const vitals = new Set<string>();
  const live = ruleCombat(store, campaignId);
  let combat = live && { ...live, combatants: structuredClone(live.combatants) };
  function read(actorId: string) {
    const actor = actors.get(actorId);
    if (!actor) throw new Error("This character is unavailable.");
    return actor;
  }
  function stage(actor: Actor, update: { data: Actor["data"]; summary?: string }) {
    actors.set(actor.id, { ...actor, data: update.data });
    changed.add(actor.id);
    if (update.summary) changes.push(update.summary.slice(0, 1000));
  }
  function roll(formula: string, actorId: string, purpose: string) {
    const { rolled } = rollFormulaWithFairness(formula);
    rolls.push({ label: (read(actorId).name + " · " + purpose).slice(0, 300), formula, total: rolled.total,
      faces: rolled.terms.flatMap((term) => term.results ?? []) });
    return rolled.total;
  }
  if (plan.cost) {
    const { cost, actorId } = plan.cost;
    const actor = read(actorId);
    if (cost.kind === "resource") stage(actor, updateResource(actor, cost.resource, -cost.amount));
    else {
      if (!combat || actor.systemId !== DND_5E_SRD_SYSTEM_ID) throw new Error("A reaction requires a supported turn.");
      const reaction = dnd5eSrdRuleReaction(actor, combat, now);
      if (reaction.blocked) throw new Error(reaction.blocked.reason);
      stage(actor, { data: reaction.data, summary: actor.name + " · Reaction spent" });
    }
  }
  const commands = resolveRuleSteps(game, binding, world, plan, roll);
  const components = new Map<string, Dnd5eSrdDamageComponent[]>();
  const finishHit = () => {
    if (!components.size) return;
    const result = resolveDamageBatch({
      state: { ...store.state, actors: [...actors.values()] }, campaignId, combat, now,
      hits: [...components].map(([actorId, entries]) => ({ actorId, components: entries })),
      rollSave: (actor, quickRoll, dc) => roll(quickRoll.formula, actor.id, "Concentration DC " + dc),
    });
    for (const actor of result.actors) stage(actor, { data: actor.data });
    if (result.combat) combat = result.combat;
    for (const outcome of result.outcomes) {
      const text = [
        read(outcome.actorId).name,
        ...outcome.components.map((part) => part.adjustedAmount + " " + part.damageType +
          (part.defense !== "normal" ? " (" + part.defense + ")" : "")),
        "HP " + outcome.hitPointsBefore + " → " + outcome.hitPointsAfter,
        outcome.absorbedByTemporaryHitPoints && outcome.absorbedByTemporaryHitPoints + " absorbed by temporary HP",
        outcome.lifecycle?.state !== "conscious" && outcome.lifecycle?.state,
        outcome.concentration && (outcome.concentration.passed ? "Concentration maintained" : "Concentration ended"),
      ];
      changes.push(text.filter(Boolean).join(" · ").slice(0, 1000));
    }
    components.clear();
  };
  for (const [index, command] of commands.entries()) {
    if (command.effect.kind !== "damage") finishHit();
    const actor = read(command.actorId);
    const dnd = actor.systemId === DND_5E_SRD_SYSTEM_ID;
    if ("amount" in command) {
      const { amount, effect } = command;
      if (effect.kind !== "temporaryHp" && amount) vitals.add(actor.id);
      if (effect.kind === "damage" && dnd) {
        const hit = components.get(actor.id) ?? [];
        hit.push({ damageType: effect.damageType.toLowerCase(), amount });
        components.set(actor.id, hit);
      } else if (dnd) {
        const result = applyDnd5eSrdCombatVitals(actor, { kind: effect.kind === "heal" ? "healing" : "temporaryHitPoints", amount });
        stage(actor, { data: result.data, summary: actor.name + " · " + (effect.kind === "heal" ? "HP " : "Temporary HP ") +
          result.before + " → " + result.after });
      } else {
        if (effect.kind === "temporaryHp") throw new Error("This system does not support temporary hit points.");
        stage(actor, simpleVitals(actor, effect.kind === "damage" ? -amount : amount));
      }
    } else if ("expiry" in command) {
      if (!combat) throw new Error("Duration needs an active combat.");
      const data = withRuleModifier({ actor, items: actorItems(store, actor), combat, modifier: command.effect, expiry: command.expiry,
        ruleId: rule.id, index: Math.floor(index / plan.recipients.length), now });
      stage(actor, { data, summary: actor.name + " · " + (data === actor.data ? "Already affected" : ruleStepLabel(command.effect)) });
    } else {
      stage(actor, updateResource(actor, command.effect.resource, command.effect.delta));
    }
  }
  finishHit();
  const updated = [...changed].map(read);
  if (combat && vitals.size) syncCombatDefeatedFromActorIds(combat, updated, [...vitals]);
  return { actors: updated, combat, rolls, changes, uses: plan.uses };
}
