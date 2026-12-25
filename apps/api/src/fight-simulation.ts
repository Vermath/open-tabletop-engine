/**
 * Plays a D&D fight from first blow to last a few hundred times, with the party's own sheets and the monsters' own
 * stat blocks, to learn how it tends to go. Nothing here is a roll at the table: no dice are logged and nobody is hurt.
 *
 * There is no map, so everyone can reach everyone. Conditions, reactions, concentration and extras such as Rage, Divine
 * Smite and Hunter's Mark are left out. A careful party tends to do a little better at the table than it does in here.
 */
import { type Actor, createTimestamped, type Item } from "@open-tabletop/core";
import { seededRng } from "@open-tabletop/dice-engine";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdActorDamageDefenses, dnd5eSrdMonsterActorData, dnd5eSrdMonsterRoutines, dnd5eSrdRechargeProfile, type QuickRoll } from "@open-tabletop/system-sdk";
import { hitPointsOf } from "./monster-tactics.js";
import { isRecord } from "./route-input.js";
import { systemActionFormula, systemQuickRolls, systemSheet } from "./system-catalog.js";

export interface FightSimulation {
  fights: number;
  /** Shares from 0 to 1. A win leaves at least one character standing and no monsters. */
  winRate: number;
  /** In how many fights at least one character went down, even if someone helped them up again. */
  someoneFellRate: number;
  /** Characters still down when the fight ended, on average. */
  averageDown: number;
  averageRounds: number;
  /** What is left of the party's hit points, on average. */
  healthLeft: number;
  /** Who tends to fall, most often first. */
  characters: Array<{ actorId: string; name: string; fellRate: number }>;
  /** How many characters have no attack on their sheet and were lent a typical weapon. */
  withoutAttacks: number;
}

interface Dice {
  dice: Array<[count: number, sides: number]>;
  flat: number;
  average: number;
}

/** Fire and poison in one bite meet different defenses, so each type is rolled on its own. */
type Damage = Array<Dice & { type?: string }>;

interface Move {
  /** The quick roll it starts with. */
  id: string;
  /** Added to the d20. A move without one always lands or allows a save. */
  bonus?: number;
  save?: { ability: string; dc: number; half: boolean };
  damage: Damage;
  /** What the spell does from each bigger slot. */
  bigger: Array<{ damage: Damage; swings: number; reach: number }>;
  /** May carry Sneak Attack. */
  sneaky: boolean;
  swings: number;
  /** The most creatures one use can catch. */
  reach: number;
  spellLevel: number;
  /** On a d6, a used move comes back on this or more. */
  recharge?: number;
  /** Uses for the whole fight, such as 3 a day. */
  uses?: number;
  free: string[];
  bonusAction: boolean;
}

interface Heal {
  /** The most creatures one use can help. */
  targets: number;
  /** One pool to divide, instead of the same amount for everyone. */
  shared?: boolean;
  amount: Dice;
  bigger: Dice[];
  spellLevel: number;
  free: string[];
  resource?: string;
  bonusAction: boolean;
  selfOnly: boolean;
}

interface Profile {
  id: string;
  name: string;
  hp: number;
  armor: number;
  initiative: number;
  saves: Record<string, number>;
  resist: Set<string>;
  immune: Set<string>;
  weak: Set<string>;
  moves: Move[];
  /** Whole Multiattacks to choose from. Each slot lists the moves that may fill it. */
  routines: Move[][][];
  heals: Heal[];
  /** Extra damage once a turn, such as Sneak Attack. */
  rider?: Dice;
  /** Plays with a typical weapon, because the sheet has no attack. */
  unarmed?: boolean;
  slots: number[];
  resources: Record<string, number>;
}

interface Fighter {
  profile: Profile;
  hp: number;
  fell: boolean;
  slots: number[];
  resources: Record<string, number>;
  spent: Set<Move>;
}

const mostRounds = 30;

function readDice(formula: string): Dice {
  const read: Dice = { dice: [], flat: 0, average: 0 };
  for (const [, sign, count, sides, flat] of formula.replace(/\s/g, "").matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/gi)) {
    const by = sign === "-" ? -1 : 1;
    if (sides) {
      read.dice.push([by * Number(count || 1), Number(sides)]);
      read.average += by * Number(count || 1) * (Number(sides) + 1) / 2;
    } else {
      read.flat += by * Number(flat);
      read.average += by * Number(flat);
    }
  }
  return read;
}

const flatBonus = (formula: string) => readDice(formula).flat;

/** How many creatures bunched up in a fight an area tends to catch. Stat blocks write a breath's cone where its range goes,
 * so only a size with a shape counts: "60 ft" alone is how far something reaches, not how wide it is. */
function catches(area: unknown): number {
  const feet = isRecord(area) ? Number(area.radiusFt ?? area.lengthFt ?? area.sizeFt)
    : Number(/(\d+)[- ]f(?:oo)?t[^;,]*(?:cone|line|cube|sphere|cylinder|emanation|radius|square)/i.exec(String(area))?.[1]);
  if (!Number.isFinite(feet)) return 1;
  return feet >= 20 ? 3 : 2;
}

function initialSlots(actor: Actor): number[] {
  const slots: number[] = [];
  // A multiclass Warlock keeps Pact Magic apart from other slots. Either kind pays for any spell.
  const pools = { ...(isRecord(actor.data.spellSlots) ? actor.data.spellSlots : {}), ...Object.fromEntries(Object.entries(isRecord(actor.data.pactSlots) ? actor.data.pactSlots : {}).map(([name, pool]) => [`pact-${name}`, pool])) };
  for (const [name, pool] of Object.entries(pools)) {
    // Pact slots carry their level in the pool instead of in its name.
    const level = Number(/(\d)$/.exec(name)?.[1] ?? (isRecord(pool) ? pool.level : NaN));
    const most = isRecord(pool) ? Number(pool.max ?? pool.current) : NaN;
    if (level >= 1 && level <= 9 && most > 0) slots[level] = (slots[level] ?? 0) + most;
  }
  return slots;
}

/** The character without what the last fight left behind: a raised Shield, a spell in progress, a condition. */
export function rested(actor: Actor): Actor {
  const { conditions: _, rulesEngine, ...data } = actor.data;
  if (!isRecord(rulesEngine)) return { ...actor, data };
  const { activeEffects: _effects, reactions: _reactions, actionEconomy: _economy, concentration: _concentration, recharge: _recharge, legendaryActions: _legendary, ...lasting } = rulesEngine;
  return { ...actor, data: { ...data, rulesEngine: lasting } };
}

/** Feats and species let a spell be cast without a slot. Each of these is a pool of such casts. */
const freeCasts = (meta: Record<string, unknown>) =>
  [...new Set([meta.freeCastResource, ...(Array.isArray(meta.freeCastResources) ? meta.freeCastResources : [])].filter((name): name is string => typeof name === "string"))];

const slotLevels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** The level of slot a spell takes. Cantrips and spells cast at will take none. */
const costOf = (spell: Item) => spell.data.atWill === true || spell.data.noSpellSlotRequired === true ? 0 : Number(spell.data.level) || 0;

function readMoves(actor: Actor, items: Item[], rolls: QuickRoll[]): Move[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return rolls.flatMap((roll): Move[] => {
    if (!roll.id.endsWith("-damage") || roll.id.endsWith("-versatile-damage") || roll.id.endsWith("-secondary-damage") || roll.id.startsWith("feature-")) return [];
    const meta = roll.metadata ?? {};
    const item = typeof meta.sourceItemId === "string" ? byId.get(meta.sourceItemId) : undefined;
    const attack = rolls.find((row) => row.id === `${roll.id.slice(0, -"damage".length)}attack`);
    const save = isRecord(meta.save) && typeof meta.save.ability === "string" && typeof meta.save.dc === "number"
      ? { ability: meta.save.ability.toLowerCase(), dc: meta.save.dc, half: /^half/.test(String(meta.save.success)) } : undefined;
    const spell = item?.type === "spell";
    if (!attack && !save && !(spell && item.data.automaticHit === true)) return [];
    const type = meta.damageType ?? item?.data.damageType;
    const typed = (formula: string, kind: unknown = type) => ({ ...readDice(formula), ...(typeof kind === "string" ? { type: kind.toLowerCase() } : {}) });
    const parts = Array.isArray(meta.damageComponents) ? meta.damageComponents.filter(isRecord) : [];
    const breakdown = isRecord(meta.damageBreakdown) ? Object.entries(meta.damageBreakdown).filter(([, formula]) => typeof formula === "string") : [];
    const damage = parts.length ? parts.map((part) => typed(String(part.formula), part.damageType))
      : breakdown.length ? breakdown.map(([kind, formula]) => typed(String(formula), kind)) : [typed(roll.formula)];
    // Meteors burn and crush at once. A second roll for a spell that lasts is for later, and is left out.
    const second = save && item?.data.duration === "instantaneous" ? rolls.find((row) => row.id === `${roll.id.slice(0, -"damage".length)}secondary-damage`) : undefined;
    if (second) damage.push(typed(second.formula, second.metadata?.damageType));
    if (damage.reduce((total, part) => total + part.average, 0) <= 0) return [];
    const action = String(meta.action ?? attack?.metadata?.action ?? item?.data.action ?? "action").toLowerCase();
    if (!/action|bonus/.test(action) || /reaction|legendary|minute|hour/.test(action)) return [];
    const limit = typeof meta.recharge === "string" ? dnd5eSrdRechargeProfile(meta.recharge) : undefined;
    const rays = spell && typeof item.data.rayCount === "number" ? item.data.rayCount : 1;
    const moreRays = spell && isRecord(item.data.upcastRays) ? Number(item.data.upcastRays.perSlotAbove) || 0 : 0;
    const spellLevel = spell ? costOf(item) : 0;
    // Chain Lightning names its other targets instead of an area.
    const others = spell ? Number(item.data.secondaryTargetCount) || 0 : 0;
    const moreOthers = spell && isRecord(item.data.upcastSecondaryTargets) ? Number(item.data.upcastSecondaryTargets.perSlotAbove) || 0 : 0;
    const reach = attack ? 1 : others ? 1 + others : catches(meta.area ?? item?.data.area ?? meta.range);
    const grown = (level: number): Damage => {
      const formula = systemActionFormula(actor, items, roll.id, { spellSlotLevel: Math.max(level, spellLevel) }) ?? roll.formula;
      // What a bigger slot adds goes at the end.
      const extra = readDice(formula.startsWith(roll.formula) ? formula.slice(roll.formula.length) : "");
      return [{ ...damage[0]!, dice: [...damage[0]!.dice, ...extra.dice], flat: damage[0]!.flat + extra.flat, average: damage[0]!.average + extra.average }, ...damage.slice(1)];
    };
    return [{
      id: attack?.id ?? roll.id,
      ...(attack ? { bonus: flatBonus(attack.formula) } : save ? { save } : {}),
      bigger: spellLevel ? slotLevels.map((level) => ({ damage: grown(level), swings: rays + moreRays * Math.max(0, level - spellLevel), reach: reach + moreOthers * Math.max(0, level - spellLevel) })) : [],
      sneaky: attack?.metadata?.sneakAttackWeapon === true,
      damage, swings: spell ? rays : attack ? Number(attack.metadata?.attacksPerAction) || 1 : 1,
      reach,
      spellLevel,
      bonusAction: action.startsWith("bonus"),
      free: spell ? freeCasts(meta) : [],
      ...(limit?.minimumRoll ? { recharge: limit.minimumRoll } : {}), ...(limit?.maxUses ? { uses: limit.maxUses } : {}),
    }];
  });
}

function readHeals(actor: Actor, items: Item[], rolls: QuickRoll[]): Heal[] {
  // Mass Heal and Power Word Heal have nothing to roll.
  const fixed = items.flatMap((item): Heal[] => {
    const pool = Number(item.data.healingPool);
    if (item.type !== "spell" || item.data.prepared === false || !(pool > 0 || item.data.healing === "all hit points")) return [];
    const amount: Dice = { dice: [], flat: pool || Infinity, average: pool || Infinity };
    return [{ amount, bigger: slotLevels.map(() => amount), targets: pool ? Infinity : 1, ...(pool ? { shared: true } : {}), spellLevel: Number(item.data.level), free: freeCasts(item.data), bonusAction: item.data.action === "bonus", selfOnly: false }];
  });
  const rolled = rolls.flatMap((roll): Heal[] => {
    if (!roll.id.endsWith("-healing")) return [];
    const meta = roll.metadata ?? {};
    const item = items.find((row) => row.id === meta.sourceItemId);
    const secondWind = roll.id === "feature-second-wind-healing";
    const resource = typeof meta.resource === "string" ? meta.resource : secondWind ? "secondWind" : undefined;
    // Without a slot or a pool to pay from, nothing says how often this may be used.
    if (item?.type !== "spell" && !resource) return [];
    // Temporary hit points get nobody back up, and nobody casts for ten minutes in a fight.
    if (/temporary/i.test(String(item?.data.healing ?? meta.healing ?? "")) || !/^(?:bonus|action)/i.test(String(meta.action ?? item?.data.action))) return [];
    const spellLevel = item?.type === "spell" ? Number(item.data.level) || 0 : 0;
    if (!resource && !spellLevel) return [];
    const bigger = resource ? [] : slotLevels.map((level) => readDice(systemActionFormula(actor, items, roll.id, { spellSlotLevel: Math.max(level, spellLevel) }) ?? roll.formula));
    return [{ amount: readDice(roll.formula), bigger, targets: Math.max(1, Number(item?.data.targetCount) || 1), spellLevel, free: item?.type === "spell" ? freeCasts(meta) : [], ...(resource ? { resource } : {}), bonusAction: /^bonus/i.test(String(meta.action ?? item?.data.action)), selfOnly: secondWind || item?.data.range === "self" }];
  });
  return [...rolled, ...fixed];
}

function readProfile(actor: Actor, items: Item[]): Profile {
  const rolls = systemQuickRolls(actor, items);
  const sheet = systemSheet(actor, items).data;
  const defenses = dnd5eSrdActorDamageDefenses(actor, items);
  const lower = (values: string[]) => new Set(values.map((value) => value.toLowerCase()));
  const resources: Record<string, number> = {};
  for (const [name, pool] of Object.entries(isRecord(actor.data.resources) ? actor.data.resources : {})) {
    if (isRecord(pool) && typeof pool.max === "number") resources[name] = pool.max;
  }
  const moves = readMoves(actor, items, rolls);
  for (const move of moves) if (move.uses) resources[move.id] = move.uses;
  const sneak = rolls.find((roll) => roll.id === "feature-sneak-attack-damage");
  const routines = dnd5eSrdMonsterRoutines(actor.data).map((routine) => routine.map((slot) => moves.filter((move) => slot.includes(move.id))));
  // A sheet without any attack isn't finished. Playing it with bare fists would make every fight look hopeless.
  const unarmed = actor.type !== "monster" && !moves.some((move) => !move.bonusAction && !move.spellLevel);
  if (unarmed) {
    const level = Math.max(1, Number(actor.data.level) || 1);
    moves.push({ id: "typical-weapon", bonus: 5 + Math.floor((level - 1) / 4), damage: [readDice("1d8+3")], bigger: [], free: [], sneaky: true, swings: level >= 5 ? 2 : 1, reach: 1, spellLevel: 0, bonusAction: false });
  }
  return {
    id: actor.id, name: actor.name, hp: hitPointsOf(actor).maxHp, armor: typeof sheet.armorClass === "number" ? sheet.armorClass : 10,
    initiative: flatBonus(rolls.find((roll) => roll.id === "initiative")?.formula ?? "0"),
    saves: Object.fromEntries(rolls.filter((roll) => roll.id.startsWith("save-")).map((roll) => [roll.id.slice(5), flatBonus(roll.formula)])),
    resist: lower(defenses.resistance), immune: lower(defenses.immunity), weak: lower(defenses.vulnerability),
    moves, routines, heals: readHeals(actor, items, rolls), slots: initialSlots(actor), resources,
    ...(sneak ? { rider: readDice(sneak.formula) } : {}), ...(unarmed ? { unarmed } : {}),
  };
}

const monsters = new Map<string, Profile | undefined>();

function monsterProfile(threatId: string): Profile | undefined {
  if (!monsters.has(threatId)) {
    const data = dnd5eSrdMonsterActorData(threatId);
    const actor = data && createTimestamped("act", { campaignId: "", systemId: DND_5E_SRD_SYSTEM_ID, type: "monster", name: threatId, data, permissions: {} }) satisfies Actor;
    monsters.set(threatId, actor ? readProfile(actor, []) : undefined);
  }
  return monsters.get(threatId);
}

const chance = (needed: number) => Math.min(0.95, Math.max(0.05, (21 - needed) / 20));

/** What a move is worth against these foes, before any dice. */
function worth(move: Move, foes: Fighter[], rider?: Dice): number {
  const foe = foes[0]!.profile;
  const lands = move.bonus !== undefined ? chance(foe.armor - move.bonus)
    : move.save ? 1 - chance(move.save.dc - (foe.saves[move.save.ability] ?? 0)) * (move.save.half ? 0.5 : 1) : 1;
  const felt = move.damage.reduce((total, { average, type }) =>
    total + average * (type && foe.immune.has(type) ? 0 : type && foe.resist.has(type) ? 0.5 : type && foe.weak.has(type) ? 2 : 1), 0);
  return felt * lands * move.swings * Math.min(move.reach, foes.length) + (move.sneaky && rider ? rider.average * lands : 0);
}

class Fight {
  constructor(private readonly roll: () => number, readonly heroes: Fighter[], readonly foes: Fighter[]) {}

  private die(sides: number) { return 1 + Math.floor(this.roll() * sides); }

  private throwDice(dice: Dice, critical = false): number {
    let total = dice.flat;
    for (const [count, sides] of dice.dice) {
      for (let index = 0; index < Math.abs(count) * (critical ? 2 : 1); index += 1) total += Math.sign(count) * this.die(sides);
    }
    return Math.max(0, total);
  }

  private hurt(target: Fighter, damage: Array<{ amount: number; type?: string }>) {
    const { immune, resist, weak } = target.profile;
    for (const { amount, type } of damage) {
      let felt = amount;
      if (type && immune.has(type)) felt = 0;
      else if (type && resist.has(type)) felt = Math.floor(felt / 2);
      if (type && felt && weak.has(type)) felt *= 2;
      target.hp = Math.max(0, target.hp - felt);
    }
    if (!target.hp) target.fell = true;
  }

  private order(targets: Fighter[], hero: boolean): Fighter[] {
    const standing = targets.filter((target) => target.hp > 0);
    // A party gangs up on whoever is nearly beaten. Monsters spread their attention, and never strike the fallen.
    if (hero) return standing.sort((left, right) => left.hp - right.hp);
    for (let index = standing.length - 1; index > 0; index -= 1) {
      const other = Math.floor(this.roll() * (index + 1));
      [standing[index], standing[other]] = [standing[other]!, standing[index]!];
    }
    return standing;
  }

  private strike(self: Fighter, move: Move, enemies: Fighter[], hero: boolean) {
    let rider = self.profile.rider;
    if (move.bonus === undefined) {
      const damage = move.damage.map((part) => ({ type: part.type, amount: this.throwDice(part) }));
      for (const target of this.order(enemies, hero).slice(0, move.reach)) {
        const saved = move.save && this.die(20) + (target.profile.saves[move.save.ability] ?? 0) >= move.save.dc;
        if (!saved) this.hurt(target, damage);
        else if (move.save!.half) this.hurt(target, damage.map((part) => ({ ...part, amount: Math.floor(part.amount / 2) })));
      }
      return;
    }
    for (let swing = 0; swing < move.swings; swing += 1) {
      const target = this.order(enemies, hero)[0];
      if (!target) return;
      const natural = this.die(20);
      if (natural === 1 || (natural < 20 && natural + move.bonus < target.profile.armor)) continue;
      const damage = move.damage.map((part) => ({ type: part.type, amount: this.throwDice(part, natural === 20) }));
      if (rider && move.sneaky) {
        damage[0]!.amount += this.throwDice(rider, natural === 20);
        rider = undefined;
      }
      this.hurt(target, damage);
    }
  }

  private slotFor(self: Fighter, level: number): number | undefined {
    for (let slot = level; slot < self.slots.length; slot += 1) if ((self.slots[slot] ?? 0) > 0) return slot;
    return undefined;
  }

  /** A feat's own casting of a spell, if there is one left today. */
  private freeCast(self: Fighter, names: string[]): string | undefined {
    return names.find((name) => (self.resources[name] ?? 0) > 0);
  }

  private ready(self: Fighter, move: Move): boolean {
    return !self.spent.has(move) && (!move.uses || (self.resources[move.id] ?? 0) > 0);
  }

  private spend(self: Fighter, move: Move) {
    if (move.recharge !== undefined) self.spent.add(move);
    if (move.uses) self.resources[move.id]! -= 1;
  }

  /** Gets fallen friends up first, then helps whoever is badly hurt, with whatever helps the most of them for the least. */
  private heal(self: Fighter, friends: Fighter[], bonusAction: boolean): boolean {
    let best: { heal: Heal; needy: Fighter[]; helped: number; resource?: string; slot?: number } | undefined;
    for (const heal of self.profile.heals) {
      if (heal.bonusAction !== bonusAction) continue;
      const resource = heal.resource ?? this.freeCast(self, heal.free);
      const slot = resource ? undefined : this.slotFor(self, heal.spellLevel);
      if (resource ? (self.resources[resource] ?? 0) <= 0 : slot === undefined) continue;
      const needy = (heal.selfOnly ? [self] : friends).filter((friend) => friend.hp <= (bonusAction ? friend.profile.hp / 3 : 0));
      const helped = Math.min(needy.length, heal.targets);
      if (!helped || (best && (helped < best.helped || (helped === best.helped && heal.spellLevel >= best.heal.spellLevel)))) continue;
      best = { heal, needy, helped, ...(resource ? { resource } : {}), ...(slot === undefined ? {} : { slot }) };
    }
    if (!best) return false;
    const { heal, needy, resource, slot } = best;
    // Lay On Hands is a pool of points. Everything else is spent one use at a time.
    const points = heal.resource === "layOnHands";
    const amount = points ? self.resources[heal.resource!]! : Math.max(1, this.throwDice(slot === undefined ? heal.amount : heal.bigger[slot]!));
    let left = amount;
    const weakest = (group: Fighter[]) => [...group].sort((one, other) => one.hp - other.hp);
    const others = heal.targets > 1 ? weakest(friends.filter((friend) => !needy.includes(friend) && friend.hp < friend.profile.hp)) : [];
    for (const friend of [...weakest(needy), ...others].slice(0, heal.targets)) {
      const given = Math.min(points || heal.shared ? left : amount, friend.profile.hp - friend.hp);
      friend.hp += given;
      left -= given;
    }
    if (resource) self.resources[resource]! -= points ? amount - left : 1;
    else self.slots[slot!]! -= 1;
    return true;
  }

  /** The best use of a monster's Multiattack: two claws and a sting, not three stings. */
  private routine(self: Fighter, targets: Fighter[]): { moves: Move[]; value: number } {
    let best = { moves: [] as Move[], value: 0 };
    for (const routine of self.profile.routines) {
      const moves: Move[] = [];
      let value = 0;
      for (const slot of routine) {
        let pick: Move | undefined;
        let most = 0;
        for (const move of slot) {
          if (!this.ready(self, move) || ((move.recharge !== undefined || move.uses) && moves.includes(move))) continue;
          const gain = worth(move, targets);
          if (gain > most) { pick = move; most = gain; }
        }
        if (pick) { moves.push(pick); value += most; }
      }
      if (value > best.value) best = { moves, value };
    }
    return best;
  }

  private turn(self: Fighter, friends: Fighter[], enemies: Fighter[], hero: boolean) {
    for (const move of self.spent) if (this.die(6) >= move.recharge!) self.spent.delete(move);
    // One spell a turn may cost a slot.
    let slotUsed = false;
    const act = (bonusAction: boolean) => {
      const slots = self.slots.reduce((total, count) => total + (count || 0), 0);
      if (!slotUsed && this.heal(self, friends, bonusAction)) {
        slotUsed = self.slots.reduce((total, count) => total + (count || 0), 0) < slots;
        return;
      }
      const targets = this.order(enemies, hero);
      if (!targets.length) return;
      let best: { move: Move; value: number; slot?: number; free?: string } | undefined;
      for (const move of self.profile.moves) {
        if (move.bonusAction !== bonusAction || !this.ready(self, move)) continue;
        const free = move.spellLevel ? this.freeCast(self, move.free) : undefined;
        const slot = move.spellLevel && !free ? this.slotFor(self, move.spellLevel) : undefined;
        // Monsters cast from their stat block, not from slots.
        if (move.spellLevel && !free && (slot === undefined || slotUsed)) continue;
        // Save the slot when a cantrip or a sword does nearly as well.
        const cast = slot === undefined ? move : { ...move, ...move.bigger[slot]! };
        const value = worth(cast, targets, self.profile.rider) * (slot === undefined ? 1 : 0.75);
        if (!best || value > best.value) best = { move: cast, value, ...(slot === undefined ? {} : { slot }), ...(free ? { free } : {}) };
      }
      const routine = bonusAction ? undefined : this.routine(self, targets);
      if (routine && routine.value > (best?.value ?? 0)) {
        for (const move of routine.moves) {
          this.spend(self, move);
          this.strike(self, move, enemies, hero);
        }
        return;
      }
      if (!best || best.value <= 0) return;
      if (best.slot !== undefined) { self.slots[best.slot]! -= 1; slotUsed = true; }
      if (best.free) self.resources[best.free]! -= 1;
      this.spend(self, best.move);
      this.strike(self, best.move, enemies, hero);
    };
    act(true);
    act(false);
  }

  /** Returns how many rounds it took. */
  play(): number {
    const order = [...this.heroes.map((self) => ({ self, hero: true })), ...this.foes.map((self) => ({ self, hero: false }))]
      .map((entry) => ({ ...entry, turn: this.die(20) + entry.self.profile.initiative + this.roll() }))
      .sort((left, right) => right.turn - left.turn);
    for (let round = 1; round <= mostRounds; round += 1) {
      for (const { self, hero } of order) {
        if (self.hp <= 0) continue;
        this.turn(self, hero ? this.heroes : this.foes, hero ? this.foes : this.heroes, hero);
        if (!this.foes.some((foe) => foe.hp > 0) || !this.heroes.some((ally) => ally.hp > 0)) return round;
      }
    }
    return mostRounds;
  }
}

export interface SimulatedMonsters { id: string; count: number }

/** Reads the party once, so that many line-ups can be tried against it. The same line-up always gives the same answer. */
export function fightSimulator(party: readonly Actor[], items: readonly Item[]): (monsters: readonly SimulatedMonsters[], fights?: number) => FightSimulation | undefined {
  const heroes = party.map((actor) => readProfile(rested(actor), items.filter((item) => item.actorId === actor.id)));
  const health = heroes.reduce((total, hero) => total + hero.hp, 0);
  const ready = (profile: Profile): Fighter => ({ profile, hp: profile.hp, fell: false, slots: [...profile.slots], resources: { ...profile.resources }, spent: new Set() });
  return (lineUp, fights = 300) => {
    const foes = lineUp.flatMap(({ id, count }) => { const profile = monsterProfile(id); return profile ? Array.from({ length: count }, () => profile) : []; });
    if (!heroes.length || !foes.length) return undefined;
    const roll = seededRng(JSON.stringify(lineUp.map(({ id, count }) => [id, count])));
    const fell = heroes.map(() => 0);
    let wins = 0, bad = 0, down = 0, rounds = 0, left = 0;
    for (let index = 0; index < fights; index += 1) {
      const fight = new Fight(roll, heroes.map(ready), foes.map(ready));
      rounds += fight.play();
      if (fight.heroes.some((hero) => hero.hp > 0) && !fight.foes.some((foe) => foe.hp > 0)) wins += 1;
      if (fight.heroes.some((hero) => hero.fell)) bad += 1;
      fight.heroes.forEach((hero, at) => {
        if (hero.fell) fell[at]! += 1;
        if (hero.hp <= 0) down += 1;
        left += hero.hp;
      });
    }
    return {
      fights, winRate: wins / fights, someoneFellRate: bad / fights, averageDown: down / fights, averageRounds: rounds / fights, healthLeft: left / fights / health,
      characters: heroes.map((hero, at) => ({ actorId: hero.id, name: hero.name, fellRate: fell[at]! / fights })).sort((one, other) => other.fellRate - one.fellRate),
      withoutAttacks: heroes.filter((hero) => hero.unarmed).length,
    };
  };
}
