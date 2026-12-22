/** Original Stellar Frontiers gear, talents, conditions, crew roles and opponents (MIT). */
import type { CharacterTemplate, EncounterThreat } from "./index.js";

type Entry = { id: string; type: "gear" | "talent" | "condition"; name: string; summary: string; data: Record<string, unknown> };

const weapon = (id: string, name: string, summary: string, damage: string, tags: string[], extra: Record<string, unknown> = {}): Entry =>
  ({ id, type: "gear", name, summary, data: { category: "weapon", damage, aptitude: "combat", tags, ...extra } });
const armor = (id: string, name: string, summary: string, defenseBonus: number, tags: string[], extra: Record<string, unknown> = {}): Entry =>
  ({ id, type: "gear", name, summary, data: { category: "armor", defenseBonus, tags, ...extra } });
const charge = (resource: string, label: string, max: number, recovery: "short" | "long") =>
  ({ resourceCost: { resource, label, amount: 1, max, recovery } });
const condition = (id: string, name: string, summary: string, data: Record<string, unknown>): Entry => ({ id, type: "condition", name, summary, data });

export const STELLAR_FRONTIERS_ENTRIES: readonly Entry[] = [
  weapon("laser-carbine", "Laser Carbine", "Reliable medium-range energy weapon.", "1d8", ["energy", "rifle"]),
  weapon("pulse-pistol", "Pulse Pistol", "Compact sidearm that is easy to carry past a checkpoint.", "1d6", ["energy", "sidearm"], { attackBonus: 1 }),
  weapon("shock-baton", "Shock Baton", "Close-quarters baton for boarding actions.", "1d6", ["melee", "energy"], { targetCondition: "Stunned" }),
  weapon("rail-rifle", "Rail Rifle", "Long-range slug thrower with a slow reload.", "1d12", ["kinetic", "rifle", "slow"]),
  weapon("plasma-cutter", "Plasma Cutter", "Salvage tool that opens hulls and doors, aimed with Tech.", "1d10", ["melee", "tool"], { aptitude: "tech" }),
  weapon("arc-grenade", "Arc Grenade", "Single-use charge that jams nearby electronics.", "2d6", ["area", "energy"], { category: "consumable", quantity: 1, targetCondition: "Jammed" }),
  armor("flight-suit", "Flight Suit", "Sealed suit with light plating.", 1, ["light", "sealed"]),
  armor("boarding-armor", "Boarding Armor", "Hard plates over a pressure suit.", 3, ["medium", "sealed"]),
  armor("powered-shell", "Powered Shell", "Servo-driven armor that is hard to fly in.", 5, ["heavy", "sealed"], { pilotPenalty: 2 }),
  { id: "med-patch", type: "gear", name: "Med Patch", summary: "Single-use field treatment that restores minor harm.",
    data: { category: "consumable", healingFormula: "1d6+2", quantity: 1 } },
  { id: "trauma-kit", type: "gear", name: "Trauma Kit", summary: "Three careful treatments, guided by Science.",
    data: { category: "consumable", healingFormula: "2d6", aptitude: "science", quantity: 3, tags: ["medical"] } },
  { id: "stim-injector", type: "gear", name: "Stim Injector", summary: "Single-use dose that clears Stunned and restores a little vitality.",
    data: { category: "consumable", healingFormula: "1d4", quantity: 1, clearsCondition: "stunned", tags: ["medical"] } },
  { id: "hull-sealant", type: "gear", name: "Hull Sealant", summary: "Single-use emergency sealant that stabilizes a vacuum breach.",
    data: { category: "consumable", healingFormula: "1d4+1", quantity: 1, clearsCondition: "vacuum-exposed", tags: ["repair", "breach"] } },
  { id: "deflector-charge", type: "gear", name: "Deflector Charge", summary: "Single-use personal field that raises Defense by 2 until a breather.",
    data: { category: "consumable", bonusFormula: "1", quantity: 1, appliesCondition: "shielded", tags: ["energy", "defense"] } },
  { id: "survey-scanner", type: "gear", name: "Survey Scanner", summary: "Adds a d4 to a Science reading.",
    data: { category: "tool", bonusFormula: "1d4", aptitude: "science", tags: ["sensor"] } },
  { id: "twin-laser-battery", type: "gear", name: "Twin Laser Battery", summary: "Ship weapon fired by the crew member at the guns.",
    data: { category: "weapon", damage: "2d8", aptitude: "combat", tags: ["ship", "energy"] } },
  { id: "seeker-torpedo", type: "gear", name: "Seeker Torpedo", summary: "Ship ordnance that spends one round from the rack.",
    data: { category: "consumable", damage: "4d10", aptitude: "tech", quantity: 4, tags: ["ship", "ordnance"] } },

  { id: "overclock", type: "talent", name: "Overclock", summary: "Spend strain to add speed to a tech action.",
    data: { strainCost: 1, bonusFormula: "1d6", aptitude: "tech" } },
  { id: "evasive-burst", type: "talent", name: "Evasive Burst", summary: "Spend a short-rest maneuver charge to shake off a systems jam.",
    data: { ...charge("evasiveBurst", "Evasive Burst", 1, "short"), bonusFormula: "1d8", aptitude: "pilot", clearsCondition: "jammed", tags: ["maneuver", "pilot"] } },
  { id: "field-repair", type: "talent", name: "Field Repair", summary: "Spend a field-repair charge to patch critical strain during a mission.",
    data: { ...charge("fieldRepair", "Field Repair", 2, "long"), healingFormula: "1d6", aptitude: "tech", clearsCondition: "jammed", tags: ["repair", "tech"] } },
  { id: "suppressing-fire", type: "talent", name: "Suppressing Fire", summary: "Spend 1 strain and beat a target's Defense to pin it down.",
    data: { strainCost: 1, contest: true, aptitude: "combat", targetCondition: "Pinned", tags: ["combat"] } },
  { id: "aimed-shot", type: "talent", name: "Aimed Shot", summary: "Spend 1 strain to become Locked In.",
    data: { strainCost: 1, bonusFormula: "1d4", aptitude: "combat", appliesCondition: "locked-in", tags: ["combat"] } },
  { id: "signal-hijack", type: "talent", name: "Signal Hijack", summary: "Once per breather, beat a target's Defense to jam its systems.",
    data: { ...charge("signalHijack", "Signal Hijack", 1, "short"), contest: true, aptitude: "tech", targetCondition: "Jammed", tags: ["tech"] } },
  { id: "battlefield-triage", type: "talent", name: "Battlefield Triage", summary: "Spend a charge to treat a crewmate without supplies.",
    data: { ...charge("triage", "Battlefield Triage", 2, "long"), healingFormula: "1d8", aptitude: "science", tags: ["medical"] } },
  { id: "rallying-order", type: "talent", name: "Rallying Order", summary: "Once per breather, clear Pinned and add a d6 to one action.",
    data: { ...charge("rallyingOrder", "Rallying Order", 1, "short"), bonusFormula: "1d6", aptitude: "charm", clearsCondition: "pinned", tags: ["command"] } },
  { id: "silver-tongue", type: "talent", name: "Silver Tongue", summary: "Spend 1 strain to add a d8 to a negotiation.",
    data: { strainCost: 1, bonusFormula: "1d8", aptitude: "charm", tags: ["social"] } },
  { id: "brace", type: "talent", name: "Brace", summary: "Spend 1 strain to take cover until you move.",
    data: { strainCost: 1, bonusFormula: "1", appliesCondition: "in-cover", tags: ["defense"] } },

  condition("locked-in", "Locked In", "Adds 1d6 to Stellar Frontiers aptitude checks.", { rollBonusFormula: "1d6", shortRestClears: true }),
  condition("jammed", "Jammed", "Rolls Stellar Frontiers aptitude checks with disadvantage.", { rollMode: "disadvantage", shortRestClears: true }),
  condition("vacuum-exposed", "Vacuum Exposed", "Marks a character exposed to hard vacuum or suit breach.", { hazard: "vacuum", longRestClears: true }),
  condition("pinned", "Pinned", "Rolls Combat and Pilot with disadvantage.", { rollMode: "disadvantage", aptitudes: ["combat", "pilot"], shortRestClears: true }),
  condition("stunned", "Stunned", "Rolls with disadvantage and loses 2 Defense.", { rollMode: "disadvantage", defenseBonus: -2, shortRestClears: true }),
  condition("shielded", "Shielded", "Gains 2 Defense from an active field.", { defenseBonus: 2, shortRestClears: true }),
  condition("in-cover", "In Cover", "Gains 2 Defense behind solid cover.", { defenseBonus: 2, shortRestClears: true }),
  condition("fatigued", "Fatigued", "Subtracts 1d4 from aptitude checks until downtime.", { rollPenaltyFormula: "1d4", longRestClears: true }),
];

const crew = (id: string, name: string, summary: string, aptitudes: Record<string, number>, strain: number, vitality: number,
  resources: Record<string, { current: number; max: number; recovery: string }>, milestone: string, items: string[]): CharacterTemplate => ({
  id, systemId: "stellar-frontiers", name, summary, actorType: "character",
  data: { rank: 1, background: name, aptitudes, strain: { current: strain - 3, max: strain }, hp: { current: vitality, max: vitality }, resources, conditions: [], milestones: [milestone] },
  items: items.map((entryId) => ({ entryId })),
});
const pool = (max: number, recovery: "short" | "long") => ({ current: max, max, recovery });

/** Opponents and ships use the same sheet as a crew member, so every action works for the GM too. */
const opponent = (id: string, name: string, summary: string, actorType: "npc" | "ship", rank: number, aptitudes: Record<string, number>,
  vitality: number, strain: number, items: string[]): CharacterTemplate => ({
  id, systemId: "stellar-frontiers", name, summary, actorType,
  data: { rank, background: name, aptitudes, strain: { current: strain, max: strain }, hp: { current: vitality, max: vitality }, resources: {}, conditions: [], milestones: [] },
  items: items.map((entryId) => ({ entryId })),
});

export const STELLAR_FRONTIERS_TEMPLATES: readonly CharacterTemplate[] = [
  crew("freighter-pilot", "Freighter Pilot", "Fast ship handler with practical tech instincts.",
    { combat: 1, tech: 2, pilot: 3, science: 1, charm: 1 }, 5, 14, { evasiveBurst: pool(1, "short") }, "Dockside Veteran", ["laser-carbine"]),
  crew("ship-tech", "Ship Tech", "Engineer with overclocked repairs and field hardware.",
    { combat: 1, tech: 3, pilot: 1, science: 2, charm: 0 }, 6, 14, { fieldRepair: pool(2, "long") }, "Patch Cable Genius", ["med-patch", "overclock", "field-repair"]),
  crew("breach-marine", "Breach Marine", "Armored specialist who goes through the airlock first.",
    { combat: 3, tech: 1, pilot: 1, science: 0, charm: 1 }, 5, 18, {}, "First Through the Door", ["rail-rifle", "shock-baton", "boarding-armor", "suppressing-fire"]),
  crew("field-medic", "Field Medic", "Scientist who keeps the crew breathing.",
    { combat: 0, tech: 1, pilot: 1, science: 3, charm: 2 }, 5, 14, { triage: pool(2, "long") }, "Steady Hands", ["pulse-pistol", "trauma-kit", "flight-suit", "battlefield-triage"]),
  crew("envoy", "Envoy", "Negotiator who can also hold a line together.",
    { combat: 1, tech: 0, pilot: 1, science: 1, charm: 3 }, 6, 12, { rallyingOrder: pool(1, "short") }, "Signed the Treaty", ["pulse-pistol", "silver-tongue", "rallying-order"]),
  opponent("boarding-drone", "Boarding Drone", "Automated pressure unit with short-range suppression.", "npc", 1,
    { combat: 2, tech: 0, pilot: 2, science: 0, charm: 0 }, 8, 2, ["pulse-pistol", "suppressing-fire"]),
  opponent("void-raider", "Void Raider", "Armed raider suited for corridors and cargo holds.", "npc", 1,
    { combat: 2, tech: 1, pilot: 1, science: 0, charm: 1 }, 14, 3, ["laser-carbine", "flight-suit", "brace"]),
  opponent("corsair-ace", "Corsair Ace", "Elite rival pilot or boarding captain.", "npc", 4,
    { combat: 4, tech: 2, pilot: 4, science: 1, charm: 3 }, 34, 7, ["rail-rifle", "shock-baton", "flight-suit", "aimed-shot", "evasive-burst"]),
  opponent("patrol-cutter", "Patrol Cutter", "Small crewed ship. Vitality is its hull and strain is its reactor.", "ship", 2,
    { combat: 2, tech: 2, pilot: 3, science: 1, charm: 0 }, 45, 6, ["twin-laser-battery", "seeker-torpedo", "field-repair"]),
];

export const STELLAR_FRONTIERS_THREATS: readonly EncounterThreat[] = ([
  ["boarding-drone", "skirmisher", 45], ["void-raider", "soldier", 70], ["corsair-ace", "elite", 180], ["patrol-cutter", "ship", 240],
] as const).map(([id, role, budget]) => {
  const { name, summary } = STELLAR_FRONTIERS_TEMPLATES.find((template) => template.id === id)!;
  return { id, systemId: "stellar-frontiers", name, summary, role, budget, data: { templateId: id } };
});
