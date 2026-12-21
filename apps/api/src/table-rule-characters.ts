import {
  dndTableRuleProblem, ruleEventNames, ruleStepLabel, ruleTargetNames, ruleTestLabel,
  type RuleBinding, type RuleProgram, type RuleRevisionPoint,
} from "@open-tabletop/api-contracts/table-rules";
import { tokenCenter, type Actor, type CampaignMember, type StoredTableRule, type TableRuleDraft } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, dnd5eSrdActorDamageDefenses, dnd5eSrdRuleReaction, planRuleProgram, type RuleFacts, type RuleWorld,
} from "@open-tabletop/system-sdk";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import { systemQuickRollsForStore } from "./actor-runtime.js";
import { isRecord } from "./route-input.js";
import { foregroundContains } from "./scene-foreground.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export const characterRule = (rule: TableRuleDraft) => rule.trigger.kind === "game" || !!rule.effects.game;

export function canManageGameRules(store: StateStore, member: CampaignMember) {
  return (["actor.read", "actor.readPrivate", "actor.update", "dice.roll"] as const)
    .every((permission) => canCampaign(store, member.userId, member.campaignId, permission));
}

export const findRuleActor = (store: StateStore, campaignId: string, id?: string) =>
  store.state.actors.find((actor) => actor.campaignId === campaignId && actor.id === id);

export const ruleCombat = (store: StateStore, campaignId: string) =>
  store.state.combats.find((row) => row.campaignId === campaignId && row.active);

function areaFor(store: StateStore, campaignId: string, sceneId: string, tileId: string) {
  const scene = store.state.scenes.find((row) => row.id === sceneId && row.campaignId === campaignId);
  const area = scene?.foregroundTiles?.find((row) => row.id === tileId);
  if (scene && area) return { scene, area };
}

/** Bind authorizations to identities and definitions, never to volatile HP, quantities or turn counters. */
export function previewGameRule(store: StateStore, member: CampaignMember, rule: TableRuleDraft, signature: unknown[]) {
  const mechanics: string[] = [];
  const { campaignId } = member;
  const { trigger, effects: { game } } = rule;
  if (!canManageGameRules(store, member)) return { problem: "You need private character, editing and dice permissions.", mechanics };
  let when: string | undefined;
  const actorLabel = (id: string) => {
    const actor = findRuleActor(store, campaignId, id);
    if (!actor) return;
    signature.push(actor.id, actor.createdAt, actor.systemId, actor.name, actor.ownerUserId);
    return actor;
  };
  if (trigger.kind === "game") {
    when = ruleEventNames[trigger.event];
    const source = trigger.actorId ? actorLabel(trigger.actorId) : undefined;
    if (trigger.actorId && !source) return { problem: "Choose an available source character.", mechanics, when };
    if (source) {
      when += " · " + source.name.slice(0, 160);
      if (trigger.itemId) {
        const item = actorItems(store, source).find((candidate) => candidate.id === trigger.itemId);
        if (!item) return { problem: "Choose an item or spell still on this character.", mechanics, when };
        signature.push(item.id, item.name, item.type, item.createdAt);
        when += " · " + item.name.slice(0, 160);
      }
      if (trigger.rollId) {
        try {
          const roll = systemQuickRollsForStore(store, source, actorItems(store, source)).find((candidate) => candidate.id === trigger.rollId);
          if (!roll) return { problem: "Choose an action this character can use.", mechanics, when };
          signature.push(roll.id, roll.label);
          when += " · " + roll.label.slice(0, 160);
        } catch { return { problem: "Check the character’s available actions.", mechanics, when }; }
      }
    }
  }
  if (game) {
    const fixed = game.actorId && actorLabel(game.actorId);
    if (game.actorId && !fixed) return { problem: "Choose a character in this campaign.", mechanics, when };
    const recipient = fixed || (game.target === "source" && trigger.kind === "game" && trigger.actorId
      ? findRuleActor(store, campaignId, trigger.actorId) : undefined);
    const dnd = recipient ? recipient.systemId === DND_5E_SRD_SYSTEM_ID
      : store.state.actors.some((actor) => actor.campaignId === campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID);
    const problem = dnd && dndTableRuleProblem(game);
    if (problem) return { problem, mechanics, when };
    mechanics.push("Recipient · " + (fixed ? fixed.name.slice(0, 160) : ruleTargetNames[game.target]));
    for (const test of game.predicates) {
      const region = test.kind === "area" ? areaFor(store, campaignId, test.sceneId, test.tileId) : undefined;
      if (test.kind === "area" && !region) return { problem: "Choose a current foreground area.", mechanics, when };
      if (region) {
        const { scene, area } = region;
        signature.push(scene.name, area.label, area.x, area.y, area.width, area.height, area.shape);
      }
      mechanics.push("If · " + ruleTestLabel(test, region?.area.label.slice(0, 160)));
    }
    if (game.cost) mechanics.push("Spend · " + (game.cost.kind === "reaction" ? "Source’s reaction" :
      game.cost.amount + " " + game.cost.resource + " from the source"));
    for (const step of game.steps) mechanics.push("Then · " + ruleStepLabel(step));
    if (game.limit !== "none") mechanics.push("Limit · Once per " + game.limit + " per source");
    if (game.limit !== "none" || game.cost?.kind === "reaction" || game.steps.some((step) => "until" in step)) {
      mechanics.push("Requires an active combat turn.");
    }
  }
  return { when, mechanics };
}

export function ruleResource(data: Actor["data"], key: string) {
  if (!isRecord(data.resources) || !Object.hasOwn(data.resources, key)) return;
  const value = data.resources[key];
  if (isRecord(value) && typeof value.current === "number" && typeof value.max === "number" &&
      Number.isSafeInteger(value.current) && Number.isSafeInteger(value.max) && value.current >= 0 && value.current <= value.max) {
    return { ...value, current: value.current, max: value.max };
  }
}

function currentFacts(store: StateStore, actor: Actor, game: RuleProgram): RuleFacts {
  const { data } = actor;
  const hp = data.hp;
  const combat = game.cost?.kind === "reaction" && ruleCombat(store, actor.campaignId);
  const dnd = actor.systemId === DND_5E_SRD_SYSTEM_ID;
  return {
    ...(isRecord(hp) && typeof hp.current === "number" && typeof hp.max === "number" && { hp: { current: hp.current, max: hp.max } }),
    conditions: Array.isArray(data.conditions) ? data.conditions.flatMap((v) => typeof v === "string" ? v : isRecord(v) && typeof v.id === "string" ? v.id : []) : [],
    ...(dnd && game.predicates.some((test) => test.kind === "defense") &&
      { defenses: dnd5eSrdActorDamageDefenses(actor, actorItems(store, actor)) }),
    resources: Object.fromEntries(Object.keys(isRecord(data.resources) ? data.resources : {}).flatMap((key) => {
      const pool = ruleResource(data, key);
      return pool ? [[key, pool.current]] : [];
    })),
    reactionAvailable: !!(combat && dnd && combat.combatants.some((row) => row.actorId === actor.id && !row.defeated) &&
      !dnd5eSrdRuleReaction(actor, combat, combat.updatedAt).blocked),
  };
}

export function gamePlan(store: StateStore, campaignId: string, rule: StoredTableRule, binding: RuleBinding) {
  const game = rule.effects.game;
  if (!game) return;
  const combat = ruleCombat(store, campaignId);
  const turn = combat?.combatants[combat.turnIndex];
  const world: RuleWorld = {
    window: combat && turn ? { combatId: combat.id, turnId: turn.id, round: combat.round } : undefined,
    turns: combat?.combatants,
    facts(id) {
      const actor = findRuleActor(store, campaignId, id);
      return actor && currentFacts(store, actor, game);
    },
    inside(id, sceneId, tileId) {
      const region = areaFor(store, campaignId, sceneId, tileId);
      if (!region?.scene.active) return;
      const tokens = store.state.tokens.filter((token) => token.actorId === id && token.sceneId === region.scene.id);
      if (tokens.length) return tokens.some((token) => foregroundContains(region.area, tokenCenter(token)));
    },
  };
  return { game, world, plan: planRuleProgram(game, binding, world, rule.authorization?.uses) };
}

/** Keep the mutable timestamps separate for history. Only the inverse of
 * another rule may move one of them without invalidating the whole event.
 * Ordinary prompts and older receipts use a digest including every timestamp. */
export function gameCheckpoint(store: StateStore, campaignId: string, binding: RuleBinding, extraIds: string[],
  versions: "separate" | "current" | RuleRevisionPoint = "separate") {
  const restored = typeof versions === "object" ? versions : undefined;
  const ids = new Set([...binding.targetActorIds, ...extraIds, binding.sourceActorId].filter((id): id is string => !!id));
  const combat = ruleCombat(store, campaignId);
  const point: RuleRevisionPoint = { actors: [] };
  if (combat) {
    const updatedAt = restored?.combat?.id === combat.id ? restored.combat.updatedAt : combat.updatedAt;
    point.combat = { id: combat.id, updatedAt };
  }
  const revision = hashStableJson([
    binding, extraIds, combat && [combat.id, versions === "separate" ? null : point.combat?.updatedAt, combat.round, combat.combatants[combat.turnIndex]?.id],
    [...ids].sort().map((id) => {
      const actor = findRuleActor(store, campaignId, id);
      if (!actor) return;
      const updatedAt = restored?.actors.find((row) => row.actorId === id)?.updatedAt ?? actor.updatedAt;
      point.actors.push({ actorId: id, updatedAt });
      return [actor.id, versions === "separate" ? null : updatedAt, actor.ownerUserId, actor.systemId];
    }),
    store.state.items.filter((item) => item.campaignId === campaignId && item.actorId && ids.has(item.actorId))
      .map((item) => [item.id, item.actorId, item.updatedAt]).sort(),
  ]);
  return { revision, point };
}

export function gameRevision(store: StateStore, campaignId: string, binding: RuleBinding, extraIds: string[]) {
  return gameCheckpoint(store, campaignId, binding, extraIds, "current").revision;
}
