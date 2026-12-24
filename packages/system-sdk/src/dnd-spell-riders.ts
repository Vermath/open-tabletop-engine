import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { dndSpellBoostSummary, dndSpellEffects, dndSpellRider } from "@open-tabletop/api-contracts/dnd-spell-effects";

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function rows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

const conditionId = (value: unknown) => typeof value === "string" ? value : record(value).id;
const title = (value: string) => value[0]!.toUpperCase() + value.slice(1);

/** Who cast what. The roll identifies the casting, as it does for an ordinary action. */
export interface Dnd5eSpellCast { spellId: string; name: string; rollId: string; casterId: string }

/** The round in which a combatant's next turn falls. Their own current turn doesn't count. */
export function dnd5eNextTurnRound(combat: Pick<Combat, "round" | "turnIndex" | "combatants">, actorId: string): number | undefined {
  const index = combat.combatants.findIndex((row) => row.actorId === actorId);
  return index < 0 ? undefined : index > combat.turnIndex ? combat.round : combat.round + 1;
}

function withCondition(data: JsonRecord, id: string, now: string) {
  const conditions = rows(data.conditions);
  const present = conditions.some((row) => conditionId(row) === id);
  return { present, data: present ? data : { ...data, conditions: [...conditions, { id, appliedAt: now }] } };
}

function withEffect(data: JsonRecord, effect: JsonRecord, replaces: (row: JsonRecord) => boolean): JsonRecord {
  const rules = record(data.rulesEngine);
  return { ...data, rulesEngine: { ...rules, activeEffects: [...rows(rules.activeEffects).filter((row) => !replaces(record(row))), effect] } };
}

/** A condition some effect brought belongs to every effect that still needs it, so it
 * lasts until the last one ends. One the table set by hand stays the table's. */
const heldByEffect = (data: JsonRecord, condition: string) =>
  rows(record(data.rulesEngine).activeEffects).some((row) => rows(record(row).ownedConditionIds).includes(condition));

/** Add what a hit leaves behind. The tracker takes it away again at the right turn,
 * so it needs initiative and both creatures in it. */
export function withDnd5eSpellRider(
  target: Actor, cast: Dnd5eSpellCast, immunities: readonly string[], combat: Combat | undefined, now: string,
): { data: JsonRecord; note: string; condition?: string } | undefined {
  const rider = dndSpellRider(cast.spellId);
  if (!rider || !combat?.active || combat.campaignId !== target.campaignId) return;
  const { condition } = rider.boost;
  if (condition && immunities.includes(condition)) return { data: target.data, note: "Immune to " + title(condition) };
  const anchorActorId = rider.until.turn === "caster" ? cast.casterId : target.id;
  const expiresAtRound = dnd5eNextTurnRound(combat, anchorActorId);
  if (expiresAtRound === undefined) return;
  const given = condition ? withCondition(target.data, condition, now) : { data: target.data, present: true };
  // A second hit takes over the first one's condition instead of leaving it behind.
  const earlier = rows(record(target.data.rulesEngine).activeEffects).map(record)
    .find((row) => row.kind === "spellBoost" && row.boostSpellId === cast.spellId && row.sourceActorId === cast.casterId);
  const owns = condition && (!given.present || heldByEffect(target.data, condition));
  const data = withEffect(given.data, {
    id: `${cast.rollId}:${target.id}:${now}`, rollId: cast.rollId, label: cast.name, name: cast.name,
    kind: "spellBoost", boostSpellId: cast.spellId, sourceActorId: cast.casterId, targetActorId: target.id,
    startedAt: now, startedAtRound: combat.round, expiresAtRound,
    schedule: { timing: rider.until.edge === "start" ? "start_turn" : "end_turn", anchorActorId },
    ...(owns && { conditionIds: [condition], ownedConditionIds: [condition] }),
  }, (row) => row === earlier || (row.kind === "spellBoost" && row.boostSpellId === cast.spellId && row.sourceActorId === cast.casterId));
  return {
    data, note: `${dndSpellBoostSummary(rider)} until the ${rider.until.edge} of the ${rider.until.turn === "caster" ? "caster" : "target"}’s next turn`,
    ...(condition && !given.present && { condition }),
  };
}

/** Guiding Bolt helps the next attack, hit or miss. */
export function withoutSpentDnd5eRiders(data: JsonRecord): JsonRecord {
  const rules = record(data.rulesEngine);
  const effects = rows(rules.activeEffects);
  const kept = effects.filter((row) => record(row).kind !== "spellBoost" || !dndSpellRider(record(row).boostSpellId)?.once);
  return kept.length === effects.length ? data : { ...data, rulesEngine: { ...rules, activeEffects: kept } };
}

/** A spell's area holds or topples a creature. A held creature stays held for as long
 * as the caster concentrates, even outside the area, until it breaks free. */
export function withDnd5eSpellCondition(
  target: Actor, cast: Dnd5eSpellCast & { startedAt?: string }, condition: "restrained" | "prone", immunities: readonly string[], now: string,
): { status: "immune" | "restrained" | "prone"; data: JsonRecord; added: boolean } {
  if (immunities.includes(condition)) return { status: "immune", data: target.data, added: false };
  const given = withCondition(target.data, condition, now);
  if (!cast.startedAt) return { status: condition, data: given.data, added: !given.present };
  const id = `${cast.rollId}:${target.id}:${cast.startedAt}`;
  const owned = !given.present || heldByEffect(target.data, condition) ? [condition] : [];
  return {
    status: condition, added: !given.present,
    data: withEffect(given.data, {
      id, rollId: cast.rollId, label: cast.name, sourceActorId: cast.casterId, targetActorId: target.id, startedAt: cast.startedAt,
      concentration: true, conditionIds: [condition], conditionNames: [title(condition)], ownedConditionIds: owned,
    }, (row) => row.id === id),
  };
}

/** Ending concentration looks up its linked creatures here. */
export function withDnd5eConcentrationTargets(data: JsonRecord, actorIds: readonly string[]): JsonRecord {
  const rules = record(data.rulesEngine);
  const concentration = record(rules.concentration);
  if (!Object.keys(concentration).length || !actorIds.length) return data;
  const linked = rows(concentration.targetActorIds).filter((id): id is string => typeof id === "string");
  return { ...data, rulesEngine: { ...rules, concentration: { ...concentration, targetActorIds: [...new Set([...linked, ...actorIds])] } } };
}

export function dnd5eBlocks(target: Pick<Actor, "data">, what: "noHealing" | "noInvisibility" | "noOpportunityAttacks"): string | undefined {
  return dndSpellEffects(target.data).find(({ boost }) => boost[what])?.name;
}

/** Spiritual Weapon stays out while its caster concentrates. Each later attack
 * takes the Bonus Action and spends nothing. */
export function dnd5eSpellAlreadyOut(actor: Pick<Actor, "data">, item: Pick<Item, "id" | "type" | "data"> | undefined): boolean {
  if (item?.type !== "spell" || item.data.compendiumId !== "spiritual-weapon") return false;
  const { rollId } = record(record(actor.data.rulesEngine).concentration);
  return typeof rollId === "string" && rollId.startsWith("spell-" + item.id + "-");
}

/** Every attack hits as hard as the slot that called the weapon up, whatever slot is picked now. */
export function dnd5eSpellOutLevel(actor: Pick<Actor, "data">, item: Pick<Item, "id" | "type" | "data"> | undefined): number | undefined {
  if (!dnd5eSpellAlreadyOut(actor, item)) return;
  const { castLevel } = record(record(actor.data.rulesEngine).concentration);
  return typeof castLevel === "number" ? castLevel : undefined;
}
