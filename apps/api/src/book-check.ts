/** Tries out everything an entry adds, on a practice target, before the GM sees it. */
import type { Actor, Combat, Item, RulebookDraft } from "@open-tabletop/api-contracts";
import { dndResourceKey } from "@open-tabletop/api-contracts/dnd-mechanics";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  buildDndCustomContent, DND_5E_SRD_SYSTEM_ID, dnd5eCustomMonsterActorData, dnd5eSrdActorConditions, dnd5eSrdQuickRolls, dndHomebrewEquipmentData,
  missingHomebrewAbilities, resolveDnd5eSrdAction, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { isRecord } from "./route-input.js";

type Fields = Record<string, unknown>;
const now = "2026-01-01T00:00:00.000Z";
const record = { campaignId: "practice", systemId: DND_5E_SRD_SYSTEM_ID, createdAt: now, updatedAt: now };
const scores = { strength: 16, dexterity: 16, constitution: 16, intelligence: 16, wisdom: 16, charisma: 16 };

/** Every pool the entry names, full, so nothing fails for a pool that another entry gives. */
function pools(value: unknown): Fields {
  if (Array.isArray(value)) return Object.assign({}, ...value.map(pools));
  if (!isRecord(value)) return {};
  const named = [value.resourceCost, value.resourceGain].filter(isRecord).map((row) => String(row.resource));
  const own = Array.isArray(value.resources) ? value.resources.filter(isRecord).map((row) => String(row.key ?? dndResourceKey(String(row.name)))) : [];
  return Object.assign(Object.fromEntries([...named, ...own].map((key) => [key, { current: 50, max: 99, recovery: "long", label: key }])), ...Object.values(value).map(pools));
}

function practice(draft: RulebookDraft): { actor: Actor; items: Item[] } | undefined {
  const built = buildDndCustomContent({ ...draft, id: "campaign-item:practice" });
  if (!built.ok) return;
  const { entry } = built;
  const hero = (data: Fields): Actor => ({
    ...record, id: "hero", type: "character", name: "Tester", permissions: {},
    data: {
      class: "Fighter", level: 20, classes: [{ className: "Fighter", level: 20 }], attributes: scores, hp: { current: 100, max: 200 }, armorClass: 15,
      resources: pools(draft.data), spellSlots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => ["level" + level, { current: 9, max: 9 }])), ...data,
    },
  });
  const owned = (actor: Actor, rows: Array<Pick<Item, "name" | "type" | "data">>) => ({
    actor, items: rows.map((row, index): Item => ({ ...record, ...row, id: "piece" + index, actorId: actor.id })),
  });
  const levels = (className: string) => ({ class: className, classes: [{ className, level: 20 }] });
  switch (draft.kind) {
    case "monster": return { actor: { ...record, id: "hero", type: "monster", name: entry.name, permissions: {}, data: dnd5eCustomMonsterActorData(entry) ?? {} }, items: [] };
    case "spell": case "item": {
      const actor = hero({});
      const data = { ...dndHomebrewEquipmentData(entry, actor), compendiumId: entry.id, prepared: true, equipped: true, attuned: true };
      return owned(actor, [{ type: draft.kind, name: entry.name, data }]);
    }
    case "class": case "subclass": case "species": case "feat": {
      const parent = String(entry.data.parentClass ?? "");
      const actor = hero(
        draft.kind === "class" ? { ...levels(entry.name), dnd5eCustomClasses: [entry] }
          : draft.kind === "subclass" ? { ...levels(parent), subclasses: { [parent]: entry.id }, dnd5eCustomSubclasses: [entry] }
            : { ...(draft.kind === "species" ? { species: entry.name } : { feats: [entry.name] }), dnd5eHomebrew: [entry] },
      );
      return owned(actor, missingHomebrewAbilities(actor, []));
    }
    default: return;
  }
}

const health = (data: Fields) => isRecord(data.hp) ? Number(data.hp.current ?? 0) + Number(data.hp.temp ?? data.hp.temporary ?? 0) : 0;

/** Damage that needs a hit is tried right after its attack, as at the table. */
function tryRoll(actor: Actor, items: Item[], roll: QuickRoll, shown: string, attack?: QuickRoll): string | undefined {
  const heals = roll.id.endsWith("-healing");
  const target: Actor = {
    ...record, id: "target", type: "monster", name: "Target", permissions: {},
    data: { hp: { current: heals ? 100 : 100_000, max: heals ? 500 : 100_000 }, armorClass: 5, attributes: scores, conditions: [] },
  };
  const combat = {
    ...record, id: "practice", active: true, round: 1, turnIndex: 0,
    combatants: [actor, target].map(({ id, name }) => ({ id: "turn-" + id, tokenId: "token-" + id, actorId: id, name, initiative: 10, defeated: false })),
  } as Combat;
  try {
    const attempt = (source: Actor, action: QuickRoll) => resolveDnd5eSrdAction({
      actor: source, items, roll: action, combat, now,
      targets: [{ actor: target, items: [], saveOutcome: "failure", ...(action.id.endsWith("-attack") ? { rollTotal: 40, naturalD20: 15 } : { rollTotal: rollFormula(action.formula, { rng: () => 0.5 }).total }) }],
      options: { commit: true, applyEffect: true, consumeResources: true },
    });
    const hit = attack && attempt(actor, attack);
    if (hit?.blocked) return `The engine stopped ${shown}: ${hit.blocked.reason}`;
    const struck = hit?.actorUpdates.find((row) => row.actorId === actor.id)?.after;
    const result = attempt(struck ? { ...actor, data: struck } : actor, roll);
    if (result.blocked) return `The engine stopped ${shown}: ${result.blocked.reason}`;
    const after = result.actorUpdates.find((row) => row.actorId === target.id)?.after;
    const change = after ? health(after) - health(target.data) : 0;
    if (roll.id.endsWith("-damage") && change >= 0) return `${shown} dealt no damage when the engine tried it.`;
    if (heals && change <= 0) return `${shown} healed nothing when the engine tried it.`;
    const wanted = typeof roll.metadata?.condition === "string" ? roll.metadata.condition.toLowerCase() : undefined;
    if (wanted && !(after && dnd5eSrdActorConditions({ ...target, data: after }).some((row) => row.id === wanted))) return `${shown} didn’t leave its target ${wanted} when the engine tried it.`;
  } catch (error) {
    return `The engine couldn’t run ${shown}${error instanceof Error && error.message ? `: ${error.message}` : "."}`;
  }
}

const dice = /\b\d*d(?:4|6|8|10|12|20|100)\b/i;

/** Parts whose text has dice that nothing rolls. The table rolls those, so the GM should know. */
export function bookUnrolledParts(draft: RulebookDraft): string[] {
  const { data } = draft;
  const rows = ["features", "traits", "benefits", "actions", "reactions", "effects"].flatMap((key) => Array.isArray(data[key]) ? data[key].filter(isRecord) : []);
  const whole = rows.length ? [] : [{ ...data, name: draft.name }];
  return [...rows, ...whole].flatMap(({ name, description, higherLevels: _higher, manualAdjudication: _notes, hitDie: _die, hitDice: _pool, ...rest }: Fields) =>
    typeof name === "string" && dice.test(String(description)) && !dice.test(JSON.stringify(rest)) ? [name] : []);
}

/** What went wrong when the engine tried the entry. Empty when everything did what it says. */
export function bookEntryProblems(draft: RulebookDraft): string[] {
  try {
    const set = practice(draft);
    if (!set) return [];
    const { actor, items } = set;
    const rolls = dnd5eSrdQuickRolls(actor, items);
    const owns = (prefix: string, label: (roll: QuickRoll) => string) => rolls.filter((roll) => roll.id.startsWith(prefix) && !roll.id.endsWith("-attack"))
      .map((roll) => tryRoll(actor, items, roll, label(roll), rolls.find((row) => row.id === roll.id.replace(/-[a-z]+$/, "-attack"))));
    const problems = actor.type === "monster" ? owns("monster-", (roll) => roll.label) : items.flatMap((item) => owns(`${item.type}-${item.id}-`, () => item.name));
    return [...new Set(problems.filter((problem) => problem !== undefined))].slice(0, 12);
  } catch (error) {
    return ["The engine couldn’t try this one out" + (error instanceof Error && error.message ? ": " + error.message : ".")];
  }
}
