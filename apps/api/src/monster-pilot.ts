/**
 * Plays the game master's side of a fight. When it is a monster's turn the server moves it, attacks, rolls any saves,
 * and passes the turn on; between those turns it accepts what players have done and answers for monsters.
 *
 * Everything goes through the same commands a GM's own screen would send, signed in as the GM who asked for it, so
 * range, sight, reactions, permissions, history, animations and Undo all behave as they do for a person.
 */
import type { AiProvider } from "@open-tabletop/ai-core";
import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import {
  type Actor, type ApproachStep, closeDistance, type Combat, createEvent, type EngineEvent, fallBack, nowIso, playedByPerson, type Scene, type Token,
  turnMovementUsed, walkedScene, walkingSpeed, weaponDistance,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_CONCENTRATION_ROLL_ID, DND_5E_SRD_SYSTEM_ID, dnd5eBlocks, dnd5eSrdActorConditions, dnd5eSrdRuleReaction, dnd5eSrdTurnActionLedger, type QuickRoll,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { calculationOverrideContextForActor, systemSheetForStore } from "./actor-runtime.js";
import { flushStore, parseFirstJsonObject } from "./app-values.js";
import { aiModelForCampaign } from "./ai-providers.js";
import { installationAiPolicy, resolveEffectiveAiPolicy } from "./ai-safety.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import { isHiddenParticipant, isNpcInitiativeActor } from "./combat-initiative.js";
import { actsInSecret } from "./combat-turn.js";
import { combatZonesForUser } from "./combat-zone-state.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { groundUnder, savedMapReading } from "./map-reading.js";
import {
  chooseAttack, chooseBlast, givesUp, hesitates, hitPointsOf, monsterAttacks, monsterBlasts, type MonsterAttack, type MonsterOrder, partyTrouble, type PilotCreature,
} from "./monster-tactics.js";
import { meleeStrikes } from "./opportunity-strikes.js";
import { createUserSession, requireCampaignPermission, requireUser } from "./request-access.js";
import type { DurableMutationCoordinator, EngineEventDispatchOptions } from "./request-durability.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { systemQuickRolls } from "./system-catalog.js";
import { suspended } from "./table-rules.js";
import { canThreaten } from "./weapon-targeting.js";

export interface MonsterPilotRuntime {
  app: FastifyInstance;
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  durableMutations: DurableMutationCoordinator;
  aiProvider?: AiProvider;
  /** A beat between actions, so people can follow what happened. */
  beatMs?: number;
}

export const monsterPilotStyles: MonsterPilotStyle[] = ["gentle", "fair", "tough"];
const needed = ["combat.manage", "actor.update", "actor.readPrivate", "token.move", "dice.roll", "chat.write"] as const;

export function canRunPilot(store: StateStore, userId: string, campaignId: string): boolean {
  return Boolean(activeCampaignSeat(store.state, campaignId, userId)) && needed.every((permission) => canCampaign(store, userId, campaignId, permission));
}

/** Creatures nobody at the table plays. */
export function pilotPlays(store: StateStore, combat: Combat, combatant: Combat["combatants"][number] | undefined): boolean {
  if (!combatant || combatant.defeated) return false;
  const token = store.state.tokens.find((row) => row.id === combatant.tokenId);
  const actor = store.state.actors.find((row) => row.id === combatant.actorId && row.campaignId === combat.campaignId);
  return Boolean(token && actor && actor.systemId === DND_5E_SRD_SYSTEM_ID && !playedByPerson(combat, token, actor));
}

const abilitySave = (ability: string) => `save-${ability.toLowerCase()}`;

class Stopped extends Error {}

interface RoundMemory {
  round: number;
  pressure: Map<string, number>;
  orders?: Map<string, MonsterOrder>;
  planning?: Promise<void>;
}

const planWaitMs = 9_000;
const planLimitMs = 45_000;
const defenseWaitMs = 40_000;

export function createMonsterPilot(runtime: MonsterPilotRuntime) {
  const { app, store, broadcast, durableMutations } = runtime;
  const beatMs = runtime.beatMs ?? Number(process.env.OTTE_MONSTER_BEAT_MS ?? 900);
  const running = new Set<string>();
  const again = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const memory = new Map<string, RoundMemory>();
  /** Creatures that ran or gave up. They leave the turn order once their turn is over. */
  const yielded = new Set<string>();
  const waitingSince = new Map<string, number>();
  const closing = new AbortController();

  const beat = (share = 1) => new Promise<void>((resolve) => { setTimeout(resolve, Math.round(beatMs * share)).unref(); });
  const fight = (combatId: string) => {
    const combat = store.state.combats.find((row) => row.id === combatId);
    return combat?.active && combat.monsterPilot && !combat.monsterPilot.problem ? combat : undefined;
  };

  /** One signed-in visit as the GM, over as soon as the work is. */
  async function asGameMaster<T>({ campaignId, userId }: { campaignId: string; userId: string }, work: (send: Send) => Promise<T>): Promise<T> {
    const opened = await durableMutations.runExclusive(() => {
      if (!canRunPilot(store, userId, campaignId)) throw new Stopped("The GM who switched this on can no longer run fights here.");
      const { token, session } = createUserSession(store, userId);
      session.expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const organizationId = store.state.campaigns.find((row) => row.id === campaignId)?.organizationId;
      if (organizationId) session.activeOrganizationId = organizationId;
      store.save();
      flushStore(store);
      return { token, id: session.id };
    });
    const send: Send = async (method, url, payload) => {
      if (closing.signal.aborted) throw new Stopped("The server is closing.");
      const response = await app.inject({
        method, url: "/api/v1" + url, payload: payload as Record<string, unknown>,
        headers: { "x-session-token": opened.token, "idempotency-key": `monster:${randomUUID()}` },
      });
      if (response.statusCode === 401) throw new Stopped("The GM who switched this on was signed out.");
      let body: unknown;
      try { body = response.json(); } catch { body = undefined; }
      return { ok: response.statusCode < 300, status: response.statusCode, body: isRecord(body) ? body : {} };
    };
    try { return await work(send); }
    finally {
      await durableMutations.runExclusive(() => {
        store.state.sessions = store.state.sessions.filter((row) => row.id !== opened.id);
        store.save();
        flushStore(store);
      });
    }
  }

  function creature(combat: Combat, combatant: Combat["combatants"][number]): PilotCreature | undefined {
    const token = store.state.tokens.find((row) => row.id === combatant.tokenId);
    const actor = store.state.actors.find((row) => row.id === combatant.actorId && row.campaignId === combat.campaignId);
    return token && actor ? { combatantId: combatant.id, token, actor, ...hitPointsOf(actor) } : undefined;
  }

  function look(combat: Combat) {
    const current = combat.combatants[combat.turnIndex];
    const self = current && creature(combat, current);
    const scene = self && store.state.scenes.find((row) => row.id === self.token.sceneId);
    if (!self || !scene) return;
    const everyone = combat.combatants.flatMap((row) => {
      const found = row.id === current.id ? undefined : creature(combat, row);
      return found && found.token.sceneId === scene.id && found.token.layer !== "map" ? [{ ...found, defeated: row.defeated }] : [];
    });
    const against = (row: PilotCreature) => self.token.disposition !== "neutral" && row.token.disposition !== "neutral" && row.token.disposition !== self.token.disposition;
    const standing = (row: PilotCreature & { defeated: boolean }) => !row.defeated && row.hp > 0 && !["dead", "defeated"].includes(String(row.actor.data.lifeState));
    const foes = everyone.filter((row) => against(row) && standing(row) && !isHiddenParticipant(row.token));
    const allies = everyone.filter((row) => row.token.disposition === self.token.disposition && standing(row));
    const tokens = store.state.tokens.filter((row) => row.sceneId === scene.id && (row.layer ?? "player") === "player");
    // A stunned creature is still a target. It just can't strike anyone who walks by.
    const down = new Set(everyone.filter((row) => !standing(row) || !canThreaten(row.actor)).map((row) => row.token.id));
    const reading = savedMapReading(scene);
    const swims = /fly|swim/i.test(String((self.actor.data.monster as { statBlock?: { speed?: string } } | undefined)?.statBlock?.speed ?? ""));
    const hazard = reading && !swims ? (spot: Token) => groundUnder(scene, reading, spot) !== "clear"
      : reading ? (spot: Token) => groundUnder(scene, reading, spot) === "solid" : undefined;
    const party = everyone.filter(against).length;
    const side = everyone.filter((row) => row.token.disposition === self.token.disposition).length + 1;
    // Plan over the same webs and ice the move will be checked against.
    const ground = walkedScene(scene, combatZonesForUser(store, combat.campaignId, combat.monsterPilot!.userId));
    return { self, scene: ground, foes, allies, tokens, down, hazard, party, side };
  }

  function rollsFor(actor: Actor): QuickRoll[] {
    const items = actorItems(store, actor);
    return systemQuickRolls(actor, items, calculationOverrideContextForActor(store, actor, items));
  }

  function sheetData(actor: Actor): Record<string, unknown> {
    const sheet = systemSheetForStore(store, actor, actorItems(store, actor));
    return "data" in sheet && isRecord(sheet.data) ? sheet.data : {};
  }

  function feetLeft(combat: Combat, self: PilotCreature): number {
    const stuck = dnd5eSrdActorConditions(self.actor).some((row) => ["grappled", "restrained", "paralyzed", "petrified", "stunned", "unconscious", "incapacitated"].includes(row.id));
    const { speedDetails } = sheetData(self.actor);
    const slowed = isRecord(speedDetails) && typeof speedDetails.weaponMasteryPenalty === "number" ? speedDetails.weaponMasteryPenalty : 0;
    return stuck || self.token.locked ? 0 : Math.max(0, walkingSpeed(self.actor.data) + slowed - turnMovementUsed(combat, self.token));
  }

  async function walk(send: Send, scene: Scene, token: Token, step: ApproachStep) {
    const result = await send("POST", `/scenes/${scene.id}/tokens/move`, {
      expectedSceneUpdatedAt: scene.updatedAt,
      changes: [{ tokenId: token.id, expectedUpdatedAt: token.updatedAt, ...step.position }],
      movementPlan: step.plan,
    });
    if (result.ok) await beat(Math.min(1.6, .5 + step.route.cost / 40));
    return result.ok;
  }

  /** Whether somebody could strike this creature on its way. The AI never offers that swing, so a fight
   * doesn't stop for the GM to ask a player about it. A foe with no Reaction left is safe to walk past. */
  function provokes(combat: Combat, { scene, self, foes, down }: NonNullable<ReturnType<typeof look>>, step: ApproachStep): boolean {
    return foes.some((foe) => {
      if (down.has(foe.token.id) || dnd5eBlocks(foe.actor, "noOpportunityAttacks") || dnd5eSrdRuleReaction(foe.actor, combat, nowIso()).blocked) return false;
      const feet = step.route.points.map((point) => weaponDistance(scene, foe.token, self.token, point));
      return [...new Set(meleeStrikes(store, foe.actor, actorItems(store, foe.actor)).map((row) => row.reach))]
        .some((reach) => feet.some((after, index) => index > 0 && feet[index - 1]! <= reach && after > reach));
    });
  }

  /** Prepare and commit one action, the two steps a person's screen takes. */
  async function act(send: Send, combat: Combat, actor: Actor, body: Record<string, unknown>) {
    const path = `/campaigns/${combat.campaignId}/systems/${actor.systemId}/actors/${actor.id}/roll`;
    // The roll's title can name whoever it is aimed at.
    const named = [actor.id, body.targetActorId, ...(Array.isArray(body.targetActorIds) ? body.targetActorIds : [])];
    const hidden = named.some((id) => typeof id === "string" && actsInSecret(store, combat, id));
    const expectedUpdatedAt = store.state.actors.find((row) => row.id === actor.id)?.updatedAt;
    const prepared = await send("POST", path, { consumeResources: true, ...(hidden && { visibility: "gm_only" }), ...body, expectedUpdatedAt, prepare: true, commit: false });
    const key = isRecord(prepared.body.preparation) ? prepared.body.preparation.preparedPreviewKey : undefined;
    if (!prepared.ok || typeof key !== "string") return prepared;
    const focus = await concentration(send, combat, prepared.body, body.saveOutcomes);
    // The same dice come back, now with everyone's concentration settled.
    if (focus) return act(send, combat, actor, { ...body, saveOutcomes: { ...(isRecord(body.saveOutcomes) && body.saveOutcomes), ...focus } });
    return send("POST", path, { preparedPreviewKey: key, expectedUpdatedAt });
  }

  /** Rolls to keep a spell going for everyone this damage would shake. */
  async function concentration(send: Send, combat: Combat, prepared: Record<string, unknown>, settled: unknown) {
    const pending = isRecord(prepared.resolution) && Array.isArray(prepared.resolution.pendingSaves) ? prepared.resolution.pendingSaves : [];
    const outcomes: Record<string, "success" | "failure"> = {};
    for (const row of pending) {
      if (!isRecord(row) || row.ability !== "constitution" || typeof row.dc !== "number" || !/^concentration/i.test(String(row.reason))) continue;
      const target = store.state.actors.find((entry) => entry.id === row.actorId && entry.campaignId === combat.campaignId);
      if (target && !(isRecord(settled) && `${target.id}:concentration` in settled)) outcomes[`${target.id}:concentration`] = await save(send, combat, target, DND_5E_SRD_CONCENTRATION_ROLL_ID, row.dc);
    }
    return Object.keys(outcomes).length ? outcomes : undefined;
  }

  /** A saving throw the target's own sheet makes, rolled in the open unless that would give the target away. */
  async function save(send: Send, combat: Combat, target: Actor, rollId: string, dc: number): Promise<"success" | "failure"> {
    const result = await send("POST", `/campaigns/${combat.campaignId}/systems/${target.systemId}/actors/${target.id}/roll`, { rollId, consumeResources: false, ...(actsInSecret(store, combat, target.id) && { visibility: "gm_only" }) });
    const total = isRecord(result.body.roll) ? result.body.roll.total : undefined;
    // Never count a roll that didn't happen against anyone.
    if (!result.ok || typeof total !== "number") throw new Stopped(`${target.name}'s saving throw couldn't be rolled. Roll it yourself, then resume.`);
    return total >= dc ? "success" : "failure";
  }

  function outcomeOf(body: Record<string, unknown>) {
    const action = isRecord(body.resolution) && isRecord(body.resolution.action) ? body.resolution.action : {};
    const metadata = isRecord(action.metadata) ? action.metadata : {};
    const first = Array.isArray(metadata.criticalOutcomes) && isRecord(metadata.criticalOutcomes[0]) ? metadata.criticalOutcomes[0] : {};
    const { outcome } = first;
    return { softened: first.criticalNegated === true, hit: outcome === "hit" || outcome === "critical-hit", continuationId: typeof metadata.continuationId === "string" ? metadata.continuationId : undefined };
  }

  /** One attack with its damage, and whatever else the hit does. Returns false when it couldn't be made. */
  async function strike(send: Send, combat: Combat, self: PilotCreature, foe: PilotCreature, { rollId, shapeShifter }: MonsterAttack, mode: string): Promise<boolean> {
    const scene = store.state.scenes.find((row) => row.id === self.token.sceneId);
    const source = store.state.tokens.find((row) => row.id === self.token.id), target = store.state.tokens.find((row) => row.id === foe.token.id);
    if (!scene || !source || !target) return false;
    const weaponTargeting = shapeShifter ? undefined : {
      sceneId: scene.id, sourceTokenId: source.id, targetTokenId: target.id, mode,
      expectedSceneUpdatedAt: scene.updatedAt, expectedSourceUpdatedAt: source.updatedAt, expectedTargetUpdatedAt: target.updatedAt,
    };
    const targetActorId = foe.actor.id;
    const whole = await act(send, combat, self.actor, { rollId, targetActorId, strike: true, weaponTargeting });
    const explain = async (body: Record<string, unknown>) => {
      if (outcomeOf(body).softened) await say(send, combat, `${foe.token.name} rolls with a critical hit from ${self.token.name}. It counts as a normal hit.`, self.token, foe.token);
    };
    if (whole.ok) {
      await explain(whole.body);
      return true;
    }
    // Bites that poison and claws with two kinds of damage are settled one step at a time.
    if (whole.status !== 400) return false;
    const attack = await act(send, combat, self.actor, { rollId, targetActorId, applyEffect: true, weaponTargeting });
    if (!attack.ok) return false;
    await explain(attack.body);
    const { hit, continuationId } = outcomeOf(attack.body);
    if (!hit || !continuationId) return true;
    const stem = rollId.slice(0, -"attack".length);
    const rolls = rollsFor(self.actor);
    const damage = rolls.find((row) => row.id === stem + "damage");
    const need = isRecord(damage?.metadata?.save) ? damage.metadata.save : undefined;
    const outcome = need && typeof need.ability === "string" && typeof need.dc === "number" ? await save(send, combat, foe.actor, abilitySave(need.ability), need.dc) : undefined;
    if (damage) {
      await act(send, combat, self.actor, { rollId: damage.id, targetActorId, applyEffect: true, continuationId, ...(outcome && { saveOutcomes: { [targetActorId]: outcome } }) });
    }
    const effect = rolls.find((row) => row.id === stem + "effect");
    if (effect && outcome !== "success" && hitPointsOf(store.state.actors.find((row) => row.id === targetActorId) ?? foe.actor).hp > 0) {
      await act(send, combat, self.actor, { rollId: effect.id, targetActorId, applyEffect: true, continuationId, ...(outcome && { saveOutcomes: { [targetActorId]: outcome } }) });
    }
    return true;
  }

  /** Tells the table what happened, unless that would give away a creature it can't see. */
  async function say(send: Send, combat: Combat, body: string, ...about: Token[]) {
    if (about.some((token) => token.actorId && actsInSecret(store, combat, token.actorId))) return;
    await send("POST", "/chat/messages", { campaignId: combat.campaignId, type: "emote", body: body.slice(0, 400), visibility: "public" });
  }

  function remember(combat: Combat): RoundMemory {
    let row = memory.get(combat.id);
    if (!row || row.round !== combat.round) {
      row = { round: combat.round, pressure: new Map() };
      memory.set(combat.id, row);
      row.planning = plan(combat, row).catch(() => undefined);
    }
    return row;
  }

  /** Asks the AI for the round's plan once. The fight never waits long for it, and plays on sensibly without it. */
  async function plan(combat: Combat, row: RoundMemory) {
    const provider = runtime.aiProvider;
    const campaign = store.state.campaigns.find((entry) => entry.id === combat.campaignId);
    if (!provider || !campaign || provider.id === "unavailable-ai-provider" || !resolveEffectiveAiPolicy(campaign, installationAiPolicy(store.state)).enabled) return;
    const cast = combat.combatants.flatMap((entry) => {
      const found = entry.defeated ? undefined : creature(combat, entry);
      if (!found || isHiddenParticipant(found.token)) return [];
      const monster = pilotPlays(store, combat, entry);
      // What the AI is told can end up in a line the whole table reads.
      return monster && actsInSecret(store, combat, found.actor.id) ? [] : [{ ...found, monster, side: found.token.disposition }];
    });
    if (!cast.some((entry) => entry.monster)) return;
    const health = (entry: PilotCreature) => entry.hp <= 0 ? "down" : entry.hp >= entry.maxHp ? "unhurt" : entry.hp / entry.maxHp > .5 ? "hurt" : entry.hp / entry.maxHp > .25 ? "badly hurt" : "nearly down";
    const cell = store.state.scenes.find((entry) => entry.id === cast[0]!.token.sceneId)?.gridSize || 50;
    const list = cast.map((entry, index) => `${index + 1}. ${entry.token.name} (${entry.monster ? "yours" : "played by a person or on the other side"}, ${entry.side}, ${health(entry)}, square ${Math.round(entry.token.x / cell)},${Math.round(entry.token.y / cell)})`);
    const mood = { gentle: "Go easy. The players are new and should win comfortably.", fair: "A tense, fair fight that sensible players win.", tough: "A hard fight. Play to win, by the rules." }[combat.monsterPilot!.style];
    const prompt = [
      `You are the game master running the monsters in round ${combat.round} of a tabletop battle. ${mood}`,
      "Make the round fun to watch: give the monsters personalities and a simple shared plan, and have them go for different heroes instead of piling onto one. Never pick someone who is down. Leave anyone nearly down alone when there is another choice.",
      "Creatures on the map:", ...list,
      'For each creature marked "yours", choose who it goes for and one short line, at most 18 words: what it shouts, or what the players see it do. Do not say whether an attack hits, and do not mention numbers or rules.',
      'Return JSON only: {"orders":[{"creature":1,"target":2,"line":"..."}]}',
    ].join("\n");
    let answer = "";
    const signal = AbortSignal.any([closing.signal, AbortSignal.timeout(planLimitMs)]);
    for await (const event of provider.stream({
      threadId: `monster-round-${combat.id}-${combat.round}`, messages: [{ role: "user", content: prompt }], tools: [],
      context: { campaignId: combat.campaignId, publicSummary: "", gmSecrets: [], memory: [] },
      surface: "monster_round", ...aiModelForCampaign(campaign), reasoningEffort: "low", signal, providerLoginAllowed: false,
    })) {
      if (event.type === "message.delta") answer += event.delta;
      if (event.type === "message.completed" && !answer) answer = event.content;
    }
    const parsed = parseFirstJsonObject(answer);
    if (!isRecord(parsed) || !Array.isArray(parsed.orders)) return;
    const orders = new Map<string, MonsterOrder>();
    for (const order of parsed.orders) {
      if (!isRecord(order)) continue;
      const who = cast[Number(order.creature) - 1], target = cast[Number(order.target) - 1];
      if (!who?.monster) continue;
      const line = typeof order.line === "string" ? order.line.replace(/\s+/g, " ").trim().slice(0, 160) : "";
      orders.set(who.combatantId, { ...(target && target.side !== who.side && { targetActorId: target.actor.id }), ...(line && { line }) });
    }
    row.orders = orders;
  }

  /** One creature's whole turn, short of ending it. */
  async function playTurn(combat: Combat, send: Send) {
    const current = combat.combatants[combat.turnIndex]!;
    const style = combat.monsterPilot!.style;
    const round = remember(combat);
    const stillMine = () => {
      const now = fight(combat.id);
      return now && now.round === combat.round && now.combatants[now.turnIndex]?.id === current.id && !suspended(store, combat.campaignId) ? now : undefined;
    };
    let view = look(combat);
    if (!view || !canThreaten(view.self.actor) || !view.foes.length) return;
    if (view.scene.gridType === "gridless") throw new Stopped("This map has no grid, so the AI can’t judge distances. Give it one, or play the monsters yourself.");
    if (!round.orders) await Promise.race([round.planning, new Promise((resolve) => { setTimeout(resolve, beatMs ? planWaitMs : 0).unref(); })]);
    if (!stillMine()) return;
    const order = round.orders?.get(current.id);
    const quitting = givesUp({ ...view, style }, view.side);
    if (quitting) {
      if (quitting === "flee") {
        const { scene, self, foes, tokens, down, hazard } = view;
        const running = (options: { budget: number; dash: boolean; down: ReadonlySet<string> }) => fallBack(scene, self.token, foes.map((row) => row.token), { tokens, hazard, ...options });
        const away = running({ budget: feetLeft(combat, self), dash: true, down });
        // With no safe way to run, it spends its action on Disengage and leaves at a walk.
        const careful = away && provokes(combat, view, away) ? running({ budget: feetLeft(combat, self), dash: false, down: new Set(tokens.map((row) => row.id)) }) : away;
        if (careful) await walk(send, scene, self.token, careful);
      }
      await say(send, combat, quitting === "flee" ? `${view.self.token.name} has had enough and flees the fight.` : `${view.self.token.name} drops everything and surrenders.`, view.self.token);
      yielded.add(current.id);
      return;
    }
    if (order?.line) await say(send, combat, `${view.self.token.name}: ${order.line}`, view.self.token);
    const easing = partyTrouble({ ...view, style }, view.party);
    if (easing && hesitates(easing, combat.round, combat.turnIndex)) {
      await say(send, combat, `${view.self.token.name} hangs back, wary of a cornered foe.`, view.self.token);
      return;
    }
    const refused = new Set<string>();
    let landed = 0;
    let thrown: PilotCreature | undefined;
    // Five attacks is the longest routine in the rules. The rest is room for a refused one.
    for (let tries = 0; tries < 9; tries++) {
      const now = stillMine();
      view = now && look(now);
      if (!now || !view || !view.foes.length || !canThreaten(view.self.actor)) return;
      if (pendingAction(now)) return;
      const { self, scene, foes, allies, tokens, down, hazard } = view;
      const use = dnd5eSrdTurnActionLedger(self.actor.data, now, self.actor.id).uses.at(-1);
      const routine = use?.multiattack;
      const more = routine ? routine.remaining > 0 ? routine.next : [] : use?.attack && use.attack.used < use.attack.limit ? undefined : use ? [] : undefined;
      if (more?.length === 0 || (easing && landed > 0)) break;
      // Damage rows stay in, since they say how hard each attack hits.
      const rolls = rollsFor(self.actor).filter((row) => !refused.has(row.id) && (!more || more.includes(row.id) || row.id.endsWith("-damage")));
      const field = { scene, self, foes, allies, pressure: round.pressure, style, order };
      const blast = easing ? undefined : chooseBlast(field, monsterBlasts(more ? rolls.filter((row) => more.includes(row.id)) : rolls));
      if (blast) {
        await say(send, combat, `${self.token.name} uses ${blast.blast.label}!`, self.token);
        const saveOutcomes: Record<string, "success" | "failure"> = {};
        for (const row of blast.caught) saveOutcomes[row.actor.id] = await save(send, combat, row.actor, abilitySave(blast.blast.save.ability), blast.blast.save.dc);
        const done = await act(send, combat, self.actor, { rollId: blast.blast.rollId, targetActorIds: blast.caught.map((row) => row.actor.id), applyEffect: true, saveOutcomes });
        if (done.ok) landed++;
        else refused.add(blast.blast.rollId);
        await beat();
        continue;
      }
      // A whole routine starts with one of its own attacks. A lone attack would throw the others away.
      const sheet = !use && !easing ? routineStart(self.actor, rolls) : undefined;
      const attacks = monsterAttacks(actorItems(store, self.actor), sheet ?? rolls);
      const options = { budget: feetLeft(now, self), tokens, down, hazard };
      const seen = view;
      const choice = chooseAttack(field, attacks, options, (step) => provokes(now, seen, step));
      if (!choice) {
        if (landed > 0) break;
        if (options.budget > 0) await advance(send, now, view, options, order?.targetActorId, use !== undefined);
        return;
      }
      const { attack, foe, approach } = choice;
      if (approach.move && !await walk(send, scene, self.token, approach.move)) {
        refused.add(attack.rollId);
        continue;
      }
      if (!stillMine()) return;
      if (await strike(send, now, self, foe, attack, approach.range.mode)) {
        thrown = approach.range.mode === "melee" ? undefined : foe;
        if (landed++ === 0) round.pressure.set(foe.actor.id, (round.pressure.get(foe.actor.id) ?? 0) + 1);
        await beat();
      } else refused.add(attack.rollId);
    }
    // Having thrown its spear, a brawler comes on with whatever legs it has left.
    const now = thrown && !easing ? stillMine() : undefined;
    view = now && look(now);
    if (!now || !view?.foes.length || !canThreaten(view.self.actor) || pendingAction(now)) return;
    const attacks = monsterAttacks(actorItems(store, view.self.actor), rollsFor(view.self.actor));
    const best = (melee: boolean) => Math.max(0, ...attacks.filter((row) => row.ranges.some((range) => range.mode === "melee") === melee).map((row) => row.average));
    const budget = feetLeft(now, view.self);
    if (budget > 0 && best(true) > best(false)) await advance(send, now, view, { budget, tokens: view.tokens, down: view.down, hazard: view.hazard }, thrown!.actor.id, true);
  }

  function routineStart(actor: Actor, rolls: QuickRoll[]): QuickRoll[] | undefined {
    const items = actorItems(store, actor);
    const { monsterMultiattack: routine } = sheetData(actor);
    if (!isRecord(routine) || !Array.isArray(routine.next)) return;
    const next = routine.next;
    const first = rolls.filter((row) => next.includes(row.id));
    return monsterAttacks(items, first).length ? [...first, ...rolls.filter((row) => row.id.endsWith("-damage"))] : undefined;
  }

  /** Nobody in range: close in on someone, running if there is nothing else to do with the turn. */
  async function advance(send: Send, combat: Combat, view: NonNullable<ReturnType<typeof look>>, options: Parameters<typeof closeDistance>[3], wantedActorId: string | undefined, acted: boolean) {
    const { scene, self, foes } = view;
    const distance = (foe: PilotCreature) => Math.hypot(foe.token.x - self.token.x, foe.token.y - self.token.y);
    const wanted = foes.find((row) => row.actor.id === wantedActorId) ?? [...foes].sort((a, b) => distance(a) - distance(b))[0]!;
    const step = closeDistance(scene, self.token, wanted.token, { ...options, dash: !acted });
    if (step && !provokes(combat, view, step)) await walk(send, scene, self.token, step);
  }

  const pendingAction = (combat: Combat) => combat.actions?.find((row) => row.status === "pending_gm");

  /** Accepts what players have done. A hit they can still react to waits for them, but not forever. */
  async function settle(combat: Combat, send: Send): Promise<"clear" | "waiting" | "blocked"> {
    for (let round = 0; round < 12; round++) {
      const now = fight(combat.id);
      const action = now && pendingAction(now);
      if (!now || !action) return "clear";
      if (action.defense && !action.defense.choice) {
        const since = waitingSince.get(action.id) ?? Date.now();
        waitingSince.set(action.id, since);
        const defender = store.state.actors.find((row) => row.id === action.defense!.actorId);
        const person = defender?.ownerUserId && defender.ownerUserId !== now.monsterPilot!.userId;
        if (Date.now() - since < (person || defender?.type === "character" ? defenseWaitMs : 0)) {
          wake(combat.id, 3_000);
          return "waiting";
        }
        const passed = await send("POST", `/combats/${now.id}/actions/${action.id}/defense`, { expectedUpdatedAt: now.updatedAt, expectedUserId: now.monsterPilot!.userId, choice: "pass" });
        if (!passed.ok && passed.status !== 409) return "blocked";
        continue;
      }
      waitingSince.delete(action.id);
      const confirmed = await send("POST", `/combats/${now.id}/actions/${action.id}/confirm`, {
        expectedUpdatedAt: now.updatedAt, expectedActorUpdatedAt: action.expectedActorUpdatedAt ?? {}, expectedItemUpdatedAt: action.expectedItemUpdatedAt ?? {},
      });
      if (confirmed.ok) { await beat(.6); continue; }
      const latest = fight(combat.id);
      const stale = latest && pendingAction(latest);
      if (!stale || stale.id !== action.id) continue;
      // Something else changed first, so this request can never go through. Let the player try again.
      const dropped = await send("POST", `/combats/${now.id}/actions/${action.id}/reject`, { reason: "The table changed before this could be settled. Try it again.", expectedUpdatedAt: latest.updatedAt });
      if (!dropped.ok) return "blocked";
    }
    return "blocked";
  }

  /** Monsters take the swing when somebody walks out of their reach, once each. */
  async function answerOpportunities(combat: Combat, send: Send) {
    const userId = combat.monsterPilot!.userId;
    for (let count = 0; count < 12; count++) {
      const entry = store.state.opportunityAttacks.find((row) => row.campaignId === combat.campaignId);
      if (!entry) return;
      const path = `/campaigns/${combat.campaignId}/opportunity-attacks`;
      const at = { expectedUserId: userId, id: entry.id };
      const option = entry.review.options.findIndex((row) => !row.player);
      const mover = store.state.tokens.find((row) => row.id === entry.moverTokenId);
      const actor = mover && store.state.actors.find((row) => row.id === mover.actorId);
      const easy = combat.monsterPilot!.style !== "tough" && actor && hitPointsOf(actor).hp / hitPointsOf(actor).maxHp < .25;
      let done;
      if (option >= 0 && !easy) {
        done = await send("POST", path, { ...at, action: "roll", expectedUpdatedAt: entry.updatedAt, option, mode: "normal" });
        const rolled = store.state.opportunityAttacks.find((row) => row.id === entry.id);
        if (done.ok && rolled) done = await send("POST", path, { ...at, action: "apply", expectedUpdatedAt: rolled.updatedAt });
        if (done.ok) { await beat(); continue; }
      }
      const left = store.state.opportunityAttacks.find((row) => row.id === entry.id);
      if (left) done = await send("POST", path, { ...at, action: "dismiss", reason: "pass", expectedUpdatedAt: left.updatedAt });
      if (left && !done?.ok) return;
    }
  }

  /** Changes the fight itself, trying again when a player got in first. */
  async function change(send: Send, combatId: string, patch: (combat: Combat) => Record<string, unknown>): Promise<boolean> {
    for (let tries = 0; tries < 5; tries++) {
      const now = fight(combatId);
      if (!now) return false;
      const done = await send("PATCH", `/combats/${combatId}`, { ...patch(now), expectedUpdatedAt: now.updatedAt });
      if (done.ok || done.status !== 409) return done.ok;
    }
    return false;
  }

  function winner(combat: Combat): "party" | "monsters" | undefined {
    const rows = combat.combatants.flatMap((row) => {
      const found = creature(combat, row);
      return found ? [{ monster: found.actor.type !== "character" && found.token.disposition === "hostile", up: !row.defeated && found.hp > 0 && !yielded.has(row.id), person: found.actor.type === "character" }] : [];
    });
    const monsters = rows.filter((row) => row.monster), people = rows.filter((row) => row.person);
    if (monsters.length && monsters.every((row) => !row.up)) return "party";
    return people.length && people.every((row) => !row.up) ? "monsters" : undefined;
  }

  async function stop(combat: Combat, problem: string) {
    await durableMutations.runExclusive(() => {
      const now = store.state.combats.find((row) => row.id === combat.id);
      if (!now?.active || !now.monsterPilot) return;
      now.monsterPilot = { ...now.monsterPilot, problem };
      now.updatedAt = nextRevisionTimestamp(now.updatedAt);
      store.save();
      flushStore(store);
      broadcast(createEvent({ campaignId: now.campaignId, type: "combat.turnChanged", targetId: now.id, payload: now }));
    });
  }

  async function run(combatId: string) {
    for (let turns = 0; turns < 60; turns++) {
      const combat = fight(combatId);
      if (!combat || suspended(store, combat.campaignId)) return;
      const waiting = pendingAction(combat);
      const opportunity = store.state.opportunityAttacks.some((row) => row.campaignId === combat.campaignId);
      const current = combat.combatants[combat.turnIndex];
      const over = winner(combat);
      const mine = pilotPlays(store, combat, current);
      if (!waiting && !opportunity && !over && !mine) return;
      const next = await asGameMaster({ campaignId: combat.campaignId, userId: combat.monsterPilot!.userId }, async (send): Promise<"again" | "done"> => {
        if (opportunity) await answerOpportunities(combat, send);
        const settled = await settle(combat, send);
        if (settled === "waiting") return "done";
        if (settled === "blocked") throw new Stopped("A combat request needs you to look at it.");
        const now = fight(combatId);
        if (!now) return "done";
        const result = winner(now);
        if (result === "party") {
          await beat(1.5);
          if (await change(send, combatId, () => ({ active: false }))) await say(send, now, "The last enemy is out of the fight. Victory!");
          return "done";
        }
        if (result === "monsters") throw new Stopped("Everyone in the party is down. Decide what happens to them.");
        const turn = now.combatants[now.turnIndex];
        if (!pilotPlays(store, now, turn)) return "done";
        await beat();
        await playTurn(now, send);
        // A player may still answer the last hit. The turn ends once they have.
        const after = await settle(now, send);
        if (after === "waiting") return "done";
        if (after === "blocked") throw new Stopped("A combat request needs you to look at it.");
        const end = fight(combatId);
        if (!end || end.round !== now.round || end.combatants[end.turnIndex]?.id !== turn!.id) return "again";
        if (winner(end)) return "again";
        const ended = await send("POST", `/combats/${combatId}/end-turn`, { expectedCombatantId: turn!.id });
        if (!ended.ok && ended.status !== 409) throw new Stopped(typeof ended.body.message === "string" ? ended.body.message : "The turn could not be ended.");
        if (yielded.has(turn!.id) && await change(send, combatId, (row) => ({ combatants: row.combatants.filter((entry) => entry.id !== turn!.id) }))) yielded.delete(turn!.id);
        await beat(.5);
        return "again";
      });
      if (next === "done") return;
    }
  }

  /** Something in the fight changed. Safe to call as often as you like. */
  function wake(combatId: string, delay = 40) {
    if (closing.signal.aborted || !store.state.combats.some((row) => row.id === combatId && row.monsterPilot)) return;
    if (timers.has(combatId)) return;
    const timer = setTimeout(() => {
      timers.delete(combatId);
      if (running.has(combatId)) { again.add(combatId); return; }
      running.add(combatId);
      run(combatId).catch(async (error: unknown) => {
        if (closing.signal.aborted) return;
        if (!(error instanceof Stopped)) app.log.warn({ err: error, combatId }, "The monsters could not finish their turn");
        const combat = fight(combatId);
        if (combat) await stop(combat, error instanceof Stopped ? error.message : "Something went wrong on that turn. Try again or take it yourself.");
      }).catch((error: unknown) => app.log.error({ err: error, combatId }, "The monsters could not be paused")).finally(() => {
        running.delete(combatId);
        if (!fight(combatId)) memory.delete(combatId);
        if (again.delete(combatId)) wake(combatId);
      });
    }, delay);
    timer.unref();
    timers.set(combatId, timer);
  }

  /** For the assistant: starts a fight on a scene, or hands the monsters of a running one over or back. */
  async function runCombat({ campaignId, userId, action, sceneId, tokenIds, style }: RunCombatInput): Promise<Record<string, unknown>> {
    if (!canRunPilot(store, userId, campaignId)) return { error: "missing_permission", permission: "combat.manage" };
    return asGameMaster({ campaignId, userId }, async (send) => {
      const running = store.state.combats.find((row) => row.campaignId === campaignId && row.active);
      if (action !== "start") {
        if (!running) return { error: "not_found", message: "No fight is running. Start one first." };
        const done = await send("POST", `/combats/${running.id}/monster-pilot`, { enabled: action === "monsters_on", ...(style && { style }) });
        return done.ok ? { status: action, combatId: running.id } : { error: "combat_change_failed", message: String(done.body.message ?? "The fight could not be changed.") };
      }
      if (running) return { error: "conflict", message: "A fight is already running. Use monsters_on to take over its monsters.", combatId: running.id };
      const scene = store.state.scenes.find((row) => row.campaignId === campaignId && (sceneId ? row.id === sceneId : row.active));
      if (!scene) return { error: "not_found", message: "Choose the scene the fight happens on." };
      if (!scene.active) {
        const shown = await send("PATCH", `/scenes/${scene.id}`, { active: true, expectedUpdatedAt: scene.updatedAt });
        if (!shown.ok) return { error: "scene_not_shown", message: String(shown.body.message ?? "The scene could not be shown to the table.") };
      }
      const wanted = tokenIds?.length ? new Set(tokenIds) : undefined;
      const people = store.state.tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map" && (!wanted || wanted.has(token.id))).flatMap((token) => {
        const actor = store.state.actors.find((row) => row.id === token.actorId && row.campaignId === campaignId);
        const mode = !actor ? undefined : actor.type === "character" ? actor.systemId === DND_5E_SRD_SYSTEM_ID ? "character" : undefined : isNpcInitiativeActor(actor) ? "server" : undefined;
        // Someone who is already down has no turn to take.
        return mode && (wanted || hitPointsOf(actor!).hp > 0) ? [{ token, participant: { tokenId: token.id, initiativeMode: mode } }] : [];
      });
      const sides = new Set(people.map((row) => row.token.disposition));
      if (!sides.has("hostile") || sides.size < 2) return { error: "not_ready", message: "A fight needs at least one hostile creature and someone for it to fight, all with character sheets or stat blocks." };
      const expectedUpdatedAt = store.state.campaigns.find((row) => row.id === campaignId)?.updatedAt;
      const done = await send("POST", `/campaigns/${campaignId}/combats/start`, { sceneId: scene.id, participants: people.map((row) => row.participant), monsterPilot: style ?? "fair", expectedUpdatedAt });
      if (!done.ok) return { error: "combat_change_failed", message: String(done.body.message ?? "The fight could not be started.") };
      const combat = isRecord(done.body.combat) ? done.body.combat : {};
      return { status: "started", combatId: combat.id, sceneId: scene.id, style: style ?? "fair", combatants: people.map((row) => row.token.name), monstersPlayThemselves: true };
    }).catch((error: unknown) => {
      if (error instanceof Stopped) return { error: "combat_change_failed", message: error.message };
      throw error;
    });
  }

  return {
    wake, runCombat,
    notice(event: Pick<EngineEvent, "type" | "campaignId">) {
      if (!/^(combat|opportunityAttack|tableTools|campaign)\./.test(event.type)) return;
      for (const combat of store.state.combats) if (combat.active && combat.monsterPilot && combat.campaignId === event.campaignId) wake(combat.id);
    },
    resume() { for (const combat of store.state.combats) if (combat.active && combat.monsterPilot) wake(combat.id, 1_000); },
    close() {
      closing.abort();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
    /** Resolves when nothing is being played. For tests and a tidy shutdown. */
    async idle() { while (running.size || timers.size) await new Promise((resolve) => setTimeout(resolve, 10)); },
  };
}

export interface RunCombatInput {
  campaignId: string;
  userId: string;
  action: "start" | "monsters_on" | "monsters_off";
  sceneId?: string;
  tokenIds?: string[];
  style?: MonsterPilotStyle;
}

type Send = (method: "POST" | "PATCH", url: string, payload: Record<string, unknown>) => Promise<{ ok: boolean; status: number; body: Record<string, unknown> }>;
export type MonsterPilotService = ReturnType<typeof createMonsterPilot>;

export function registerMonsterPilotRoutes(app: FastifyInstance, { store, broadcast }: Pick<MonsterPilotRuntime, "store" | "broadcast">): void {
  app.post<{ Params: { combatId: string }; Body: { enabled?: unknown; style?: unknown } }>("/api/v1/combats/:combatId/monster-pilot", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const combat = store.state.combats.find((row) => row.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    for (const permission of needed) {
      const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, permission);
      if (allowed !== true) return allowed;
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Handing over the monsters requires an Idempotency-Key header");
    const { enabled, style } = request.body ?? {};
    if (typeof enabled !== "boolean") return badRequest(reply, "enabled must be a boolean");
    if (style !== undefined && !monsterPilotStyles.some((row) => row === style)) return badRequest(reply, "style must be gentle, fair or tough");
    if (!combat.active) return conflict(reply, "This fight is over.");
    if (enabled && store.state.campaigns.find((row) => row.id === combat.campaignId)?.defaultSystemId !== DND_5E_SRD_SYSTEM_ID) {
      return conflict(reply, "The AI can run monsters in D&D campaigns.");
    }
    if (enabled) combat.monsterPilot = { userId, style: style as MonsterPilotStyle | undefined ?? combat.monsterPilot?.style ?? "fair" };
    else delete combat.monsterPilot;
    combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: enabled ? "combat.monsterPilotOn" : "combat.monsterPilotOff", targetType: "combat", targetId: combat.id, after: { style: combat.monsterPilot?.style } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });
}
