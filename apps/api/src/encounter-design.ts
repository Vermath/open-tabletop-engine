/** Turns a GM's brief into an encounter that is ready to run: a roster, stat blocks, a scene and placed tokens. */
import {
  type Actor, createTimestamped, type Encounter, type Item, type ProposalChange, type Scene, sceneGridSize, type Token,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdMonsterActorData, type EncounterPlan, type EncounterThreat } from "@open-tabletop/system-sdk";
import { tokenCoordinatesFromGridCenter } from "./ai-scene-drafts.js";
import { boundedString, boundedStringArray, parseFirstJsonObject } from "./app-values.js";
import { expectedToll, partyStrength, typicalBlow } from "./encounter-fairness.js";
import { type FightSimulation, fightSimulator } from "./fight-simulation.js";
import { type Footprint, type MapReading, markPoint, settleFootprint } from "./map-reading.js";
import { isRecord } from "./route-input.js";
import { encounterPlanForSystem, encounterThreatsForSystem, hasSystemRuntimeCapability } from "./system-catalog.js";

export interface EncounterDesignMonster {
  id: string;
  count: number;
}

export interface StructuredEncounterDesign {
  name: string;
  summary: string;
  difficulty: string;
  sceneName: string;
  objectives: string[];
  complications: string[];
  monsters: EncounterDesignMonster[];
  mapPrompt: string;
  mapSize: "standard" | "large";
  /** How the fight went when it was played against the party. */
  rehearsal?: EncounterRehearsal;
  /** What the model chose, when playing the fight changed it. */
  monstersBefore?: EncounterDesignMonster[];
}

export interface EncounterDesignBrief {
  prompt: string;
  difficulty: string;
  sceneName?: string;
  systemId: string;
  party: Actor[];
  /** What the party carries, for the armor it wears. */
  items?: Item[];
}

const maxMonsters = 24;
const maxMonsterKinds = 6;
/** What the picture of each kind of monster should show, for the art that goes on its token. */
export function monsterArtPrompt(systemId: string, threatId: string, setting: string): string {
  const threat = threatsFor(systemId).find((item) => item.id === threatId);
  const look = threat ? [threat.name, threat.data?.size, threat.data?.creatureType ?? threat.data?.type].filter((part) => typeof part === "string" && part).join(", ") : threatId;
  return [
    `Token portrait of one creature: ${look}.`,
    ...(threat?.summary ? [threat.summary.slice(0, 300)] : []),
    `It belongs in this place: ${setting.slice(0, 400)}`,
    "Head and shoulders or full body, facing the viewer, centered, readable at a small size, with a plain dark background. No text, border or grid.",
  ].join("\n");
}

const cellSizes: Record<string, number> = { Large: 2, Huge: 3, Gargantuan: 4 };

export function threatsFor(systemId: string): EncounterThreat[] {
  return hasSystemRuntimeCapability(systemId, "encounter-builder") ? encounterThreatsForSystem(systemId) : [];
}

export function encounterDesignPlan(systemId: string, party: Actor[], monsters: EncounterDesignMonster[]): EncounterPlan | undefined {
  if (!monsters.length) return undefined;
  return encounterPlanForSystem(systemId, party, monsters);
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z]+/).filter(Boolean);

/** A word and what it could be the plural of: "wolves" is also "wolf". */
function wordForms(word: string): string[] {
  const forms = [word];
  if (word.endsWith("s")) forms.push(word.slice(0, -1));
  if (word.endsWith("es")) forms.push(word.slice(0, -2));
  if (word.endsWith("ves")) forms.push(word.slice(0, -3) + "f", word.slice(0, -3) + "fe");
  if (word.endsWith("ies")) forms.push(word.slice(0, -3) + "y");
  if (word.endsWith("men")) forms.push(word.slice(0, -3) + "man");
  return forms;
}

/** How much of the party's health a fair fight may cost. In simulated fights at levels 1 to 5, parties without spells
 * or healing won at least 99, 96 and 88 of 100 on average at these limits. */
function fairToll(difficulty: string): number | undefined {
  if (/deadly|extreme|boss/i.test(difficulty)) return undefined;
  if (/hard|high/i.test(difficulty)) return 0.4;
  return /easy|low|trivial/i.test(difficulty) ? 0.2 : 0.3;
}

/** Characters from other rules systems have no D&D sheet to read. */
const dndParty = (brief: EncounterDesignBrief) => brief.systemId === DND_5E_SRD_SYSTEM_ID ? brief.party.filter((actor) => actor.systemId === DND_5E_SRD_SYSTEM_ID) : [];

/** Tells whether the party can take these monsters. Deadly fights, other systems and an unknown party have no answer. */
function fairnessJudge(brief: EncounterDesignBrief, threats: EncounterThreat[]): ((monsters: EncounterDesignMonster[]) => boolean) | undefined {
  const limit = fairToll(brief.difficulty);
  const heroes = dndParty(brief);
  if (limit === undefined || !heroes.length || !threats.length) return undefined;
  const party = partyStrength(heroes, brief.items);
  const budget = targetBudget(brief, threats);
  const byId = new Map(threats.map((threat) => [threat.id, threat]));
  // A hard fight may have something in it that fells the weakest character with one ordinary hit.
  const blow = /hard|high/i.test(brief.difficulty) ? Infinity : party.weakest;
  return (monsters) => {
    const groups = monsters.flatMap(({ id, count }) => { const threat = byId.get(id); return threat ? [{ threat, count }] : []; });
    return groups.every(({ threat }) => typicalBlow(threat) < blow)
      && groups.reduce((total, { threat, count }) => total + threat.budget * count, 0) <= budget
      && (expectedToll(party, groups) ?? 0) <= limit;
  };
}

/** The most of one kind the party can take on, up to `most`. */
function fairCount(fair: (monsters: EncounterDesignMonster[]) => boolean, id: string, most: number): number {
  let count = 0;
  while (count < most && fair([{ id, count: count + 1 }])) count += 1;
  return count;
}

const numberWords = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** How many of each creature the GM asked for in so many words: "six hungry goblins" is 6 of any goblin, but "two giant
 * crabs and ten giant rats" is 2 of one and 10 of the other. */
function askedCounts(prompt: string, threats: EncounterThreat[]): Map<string, number> {
  const words = prompt.toLowerCase().replace(/\b(?:party|group|team) of \w+/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
  const names = threats.map((threat) => ({ id: threat.id, name: wordsOf(threat.name) }));
  const asked = new Map<string, number>();
  words.forEach((word, index) => {
    const count = word === "dozen" ? 12 : numberWords.indexOf(word) + 1 || (/^\d{1,2}$/.test(word) ? Number(word) : 0);
    if (!count) return;
    const after = words.slice(index + 1, index + 6).map(wordForms);
    // One word may come between the number and the creature. A whole name beats part of one, and
    // "crabs" beats "giant". Giant crabs are crabs too.
    const whole = names.filter(({ name }) => [0, 1].some((start) => name.every((part, at) => after[start + at]?.includes(part))));
    const longest = Math.max(0, ...whole.map(({ name }) => name.length));
    const near = after.slice(0, 2).flat();
    const last = names.filter(({ name }) => near.includes(name.at(-1)!));
    const called = whole.filter(({ name }) => name.length === longest).map(({ name }) => name.join(" "));
    const meant = longest ? names.filter(({ name }) => called.some((call) => ` ${name.join(" ")}`.endsWith(` ${call}`))) : last.length ? last : names.filter(({ name }) => near.includes(name[0]!));
    for (const { id } of meant) asked.set(id, Math.max(count, asked.get(id) ?? 0));
  });
  return asked;
}

/** Takes monsters away, dearest first, until the party can win. As many as the GM `asked` for stay. */
function trimToFair(fair: (monsters: EncounterDesignMonster[]) => boolean, monsters: EncounterDesignMonster[], threats: EncounterThreat[], asked: (threat: EncounterThreat) => number): EncounterDesignMonster[] {
  const byId = new Map(threats.map((threat) => [threat.id, threat]));
  const left = monsters.map((monster) => ({ ...monster, threat: byId.get(monster.id)!, keep: asked(byId.get(monster.id)!) }));
  const rows = () => left.filter((row) => row.count > 0).map(({ id, count }) => ({ id, count }));
  while (!fair(rows())) {
    const extra = left.filter((row) => row.count > Math.max(1, row.keep));
    // Fewer of each kind before fewer kinds, and never an empty fight.
    const loose = extra.length ? extra : left.filter((row) => row.count > 0 && !row.keep);
    if (!extra.length && (!loose.length || rows().length < 2)) break;
    loose.sort((one, other) => other.threat.budget - one.threat.budget || other.count - one.count)[0]!.count -= 1;
  }
  return rows();
}

export interface EncounterRehearsal {
  simulation: FightSimulation;
  verdict: "fair" | "too_hard" | "too_easy";
}

/** What simulated fights have to look like at each difficulty. Deadly fights are played out too, but never judged. */
function rehearsalLimits(difficulty: string): { wins: number; falls: number; unhurt: number } | undefined {
  if (/deadly|extreme|boss/i.test(difficulty)) return undefined;
  if (/hard|high/i.test(difficulty)) return { wins: 0.85, falls: 1, unhurt: 0.7 };
  return /easy|low|trivial/i.test(difficulty) ? { wins: 0.98, falls: 0.25, unhurt: 1 } : { wins: 0.95, falls: 0.5, unhurt: 0.85 };
}

/** Plays a line-up against the party the brief names. There is nothing to play without a D&D party. */
function rehearse(brief: EncounterDesignBrief, fights?: number): (monsters: EncounterDesignMonster[]) => EncounterRehearsal | undefined {
  const heroes = dndParty(brief);
  if (!heroes.length) return () => undefined;
  const play = fightSimulator(heroes, brief.items ?? []);
  const limits = rehearsalLimits(brief.difficulty);
  return (monsters) => {
    const simulation = play(monsters, fights);
    if (!simulation) return undefined;
    const hard = limits && (simulation.winRate < limits.wins || simulation.someoneFellRate > limits.falls);
    const easy = limits && simulation.healthLeft > limits.unhurt;
    return { simulation, verdict: hard ? "too_hard" : easy ? "too_easy" : "fair" };
  };
}

/** Plays the fight, changes the numbers and plays it again until it suits the difficulty. As many as the GM `asked` for
 * stay, and a creature that stands alone stays alone. */
function balance(brief: EncounterDesignBrief, monsters: EncounterDesignMonster[], threats: EncounterThreat[], asked: (threat: EncounterThreat) => number): { monsters: EncounterDesignMonster[]; rehearsal?: EncounterRehearsal } {
  const play = rehearse(brief);
  const first = play(monsters);
  if (!first || first.verdict === "fair") return { monsters, rehearsal: first };
  if (first.verdict === "too_hard") {
    const fewer = trimToFair((rows) => play(rows)?.verdict !== "too_hard", monsters, threats, asked);
    return { monsters: fewer, rehearsal: play(fewer) };
  }
  const budget = targetBudget(brief, threats);
  const price = new Map(threats.map((threat) => [threat.id, threat.budget]));
  const cost = (rows: EncounterDesignMonster[]) => rows.reduce((total, row) => total + (price.get(row.id) ?? 0) * row.count, 0);
  const fixed = askedCounts(brief.prompt, threats);
  let best = { monsters, rehearsal: first };
  while (best.rehearsal.verdict === "too_easy") {
    const grows = best.monsters.filter((row) => row.count > 1 && !fixed.has(row.id)).sort((left, right) => left.count - right.count)[0];
    const more = best.monsters.map((row) => row === grows ? { ...row, count: row.count + 1 } : row);
    const rehearsal = grows && cost(more) <= budget && more.reduce((total, row) => total + row.count, 0) <= maxMonsters ? play(more) : undefined;
    if (!rehearsal || rehearsal.verdict === "too_hard") break;
    best = { monsters: more, rehearsal };
  }
  return best;
}

/** Plays a fight against the party as it is, and says what would be fairer when the party would probably lose. */
export function rehearseEncounter(brief: EncounterDesignBrief, monsters: EncounterDesignMonster[]): (EncounterRehearsal & { fairMonsters?: EncounterDesignMonster[] }) | undefined {
  const play = rehearse(brief);
  const rehearsal = play(monsters);
  if (rehearsal?.verdict !== "too_hard") return rehearsal;
  const threats = threatsFor(brief.systemId);
  const fair = (rows: EncounterDesignMonster[]) => rows.length > 0 && play(rows)?.verdict !== "too_hard";
  const fewer = trimToFair(fair, monsters, threats, () => 0);
  if (fair(fewer)) return { ...rehearsal, fairMonsters: fewer };
  // The story may name something no number of which is fair, so what comes back instead must not be that again.
  const judge = fairnessJudge(brief, threats);
  const safe = threats.filter((threat) => judge?.([{ id: threat.id, count: 1 }]));
  const instead = trimToFair(fair, suggestedMonsters(brief, safe), threats, () => 0);
  // A party that frail may still manage one of the very least there is.
  const least = () => [...threats].sort((left, right) => typicalBlow(left) - typicalBlow(right) || left.budget - right.budget).slice(0, 6).map(({ id }) => [{ id, count: 1 }]).find(fair);
  const fairMonsters = fair(instead) ? instead : least();
  return { ...rehearsal, ...(fairMonsters ? { fairMonsters } : {}) };
}

/** One sentence for whoever decides about the draft. */
export function rehearsalSummary({ simulation }: EncounterRehearsal): string {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return `Played ${simulation.fights} times against this party: it wins ${percent(simulation.winRate)} in about ${Math.max(1, Math.round(simulation.averageRounds))} rounds, and someone goes down in ${percent(simulation.someoneFellRate)}.`;
}

/** The creatures the GM asked for by name. When every hobgoblin is too much for the party, "hobgoblins" still means the
 * plainest one. */
function namedThreats(prompt: string, threats: EncounterThreat[], safe: ReadonlySet<EncounterThreat>): Set<EncounterThreat> {
  const asked = wordsOf(prompt).map(wordForms);
  const named = new Set(threats.filter((threat) => {
    const name = wordsOf(threat.name);
    return asked.some((_, start) => name.every((word, index) => asked[start + index]?.includes(word)));
  }));
  for (const forms of asked) {
    const kind = threats.filter((threat) => wordsOf(threat.name).some((word) => word.length > 2 && forms.includes(word)));
    const plainest = kind.sort((left, right) => left.budget - right.budget || left.id.localeCompare(right.id))[0];
    if (plainest && !kind.some((threat) => safe.has(threat))) named.add(plainest);
  }
  return named;
}

const offered = new WeakMap<EncounterDesignBrief, EncounterThreat[]>();

/** Leaves out whatever is too much for the party even alone, unless the GM asked for it. */
function fairThreats(brief: EncounterDesignBrief): EncounterThreat[] {
  const threats = offered.get(brief) ?? readFairThreats(brief);
  offered.set(brief, threats);
  return threats;
}

function readFairThreats(brief: EncounterDesignBrief): EncounterThreat[] {
  const threats = threatsFor(brief.systemId);
  const fair = fairnessJudge(brief, threats);
  if (!fair) return threats;
  // The estimate is quick but rough, so whatever passes also has to go well in a few fights.
  const play = rehearse(brief, 100);
  const safe = new Set(threats.filter((threat) => fair([{ id: threat.id, count: 1 }]) && play([{ id: threat.id, count: 1 }])?.verdict !== "too_hard"));
  const named = namedThreats(brief.prompt, threats, safe);
  const kept = threats.filter((threat) => safe.has(threat) || named.has(threat));
  return kept.length ? kept : threats;
}

/** What a fight of this difficulty may cost in total. Systems without published budgets scale from the party's rating. */
function targetBudget(brief: EncounterDesignBrief, threats: EncounterThreat[]): number {
  const plan = encounterPlanForSystem(brief.systemId, brief.party, [{ id: threats[0]!.id, count: 1 }]);
  const wanted = brief.difficulty.toLowerCase();
  const budgets = plan.difficultyBudgets ?? { easy: plan.partyRating * 0.4, standard: plan.partyRating * 0.7, hard: plan.partyRating };
  if (/deadly|extreme|boss/.test(wanted)) return budgets.hard * 1.5;
  if (/hard|high/.test(wanted)) return budgets.hard;
  if (/easy|low|trivial/.test(wanted)) return budgets.easy;
  return budgets.standard;
}

export function encounterDesignProviderPrompt(brief: EncounterDesignBrief): string {
  const threats = fairThreats(brief);
  const fair = fairnessJudge(brief, threats);
  const levels = brief.party.map((actor) => Number(actor.data.level ?? actor.data.rank ?? 1) || 1);
  const roster = threats.length
    ? [
      `Party: ${levels.length ? `${levels.length} characters, levels ${levels.join(", ")}` : "unknown, assume one level 1 character"}. Spend about ${Math.round(targetBudget(brief, threats))} budget points in total on monsters.`,
      `Choose monsters only from this list, by id. Use 1 to ${maxMonsterKinds} kinds and at most ${maxMonsters} creatures. Each line is id|name|challenge|budget each${fair ? "|the most this party can take on" : ""}:`,
      threats.map((threat) => `${threat.id}|${threat.name}|${threat.challengeRating ?? "-"}|${threat.budget}${fair ? `|${Math.max(1, fairCount(fair, threat.id, 12))}` : ""}`).join("\n"),
      ...(fair ? ["The party should win this fight if it plays sensibly, so count what the monsters do together: several kinds at their most are too many. Go past the most only when the GM's brief gives a number. The host then plays the fight against the party and adjusts the numbers."] : []),
    ]
    : ["No monster list is available for this rules system, so return an empty monsters array."];
  return [
    `Design a playable ${brief.difficulty} encounter using only the permission-filtered provider context.`,
    `GM brief: ${brief.prompt}`,
    ...roster,
    "Return JSON only with this exact shape:",
    '{"name":"encounter title","summary":"concise playable setup","difficulty":"difficulty label","sceneName":"prep scene title","objectives":["..."],"complications":["..."],"monsters":[{"id":"id from the list","count":1}],"mapPrompt":"what a top-down battle map of this place shows: terrain, cover, entrances, light, and open ground on both sides of the main feature where the two sides can stand. No creatures, text or grid","mapSize":"standard or large"}',
    "Use only the requested brief and visible campaign context. The host adds the stat blocks, places the monsters and has the map painted; this response becomes a reviewable proposal.",
  ].join("\n\n");
}

export function localEncounterDesign(brief: EncounterDesignBrief): StructuredEncounterDesign {
  const name = "AI Draft Encounter";
  return {
    name, summary: brief.prompt, difficulty: brief.difficulty, sceneName: brief.sceneName ?? `${name} Scene`,
    objectives: ["Resolve the encounter objective described in the GM brief."], complications: [],
    monsters: suggestedMonsters(brief), mapPrompt: brief.prompt, mapSize: "standard",
  };
}

/** Only the monsters the model was offered count, and only as many as the party can take. `asGiven` takes any as they are. */
export function parseStructuredEncounterDesign(providerOutput: string, brief: EncounterDesignBrief, asGiven = false): StructuredEncounterDesign {
  const parsed = parseFirstJsonObject(providerOutput);
  const record = isRecord(parsed) ? parsed : {};
  const name = boundedString(record.name, 160) ?? "AI Draft Encounter";
  const summary = boundedString(record.summary, 5_000) ?? brief.prompt;
  const sceneName = brief.sceneName ?? boundedString(record.sceneName, 160) ?? `${name} Scene`;
  const roster = asGiven ? threatsFor(brief.systemId) : fairThreats(brief);
  const picked = listedMonsters(record.monsters, roster);
  const chosen = picked.length ? picked : suggestedMonsters(brief);
  const fair = asGiven ? undefined : fairnessJudge(brief, roster);
  const named = fair && namedThreats(brief.prompt, roster, new Set(roster.filter((threat) => fair([{ id: threat.id, count: 1 }]))));
  const asked = askedCounts(brief.prompt, roster);
  const settled = asGiven ? { monsters: chosen } : balance(brief, chosen, roster, (threat) => asked.get(threat.id) ?? (named?.has(threat) ? 1 : 0));
  const changed = JSON.stringify(settled.monsters) !== JSON.stringify(chosen);
  return {
    name, summary, sceneName,
    difficulty: boundedString(record.difficulty, 40) ?? brief.difficulty,
    objectives: boundedStringArray(record.objectives, 20, 500),
    complications: boundedStringArray(record.complications, 20, 500),
    monsters: settled.monsters,
    mapPrompt: boundedString(record.mapPrompt, 2_000) ?? `${sceneName}. ${summary}`.slice(0, 2_000),
    mapSize: record.mapSize === "large" ? "large" : "standard",
    ...(settled.rehearsal ? { rehearsal: settled.rehearsal } : {}), ...(changed ? { monstersBefore: chosen } : {}),
  };
}

/** "goblins" means the plainest goblin there is, not no goblin at all. */
function threatByWords(wanted: string, threats: EncounterThreat[]): EncounterThreat | undefined {
  const words = wordsOf(wanted).filter((word) => word.length > 2).map(wordForms);
  if (!words.length) return undefined;
  return threats.filter((item) => words.every((forms) => wordsOf(item.name).some((part) => forms.includes(part))))
    .sort((left, right) => left.budget - right.budget || left.id.localeCompare(right.id))[0];
}

/** Keeps the monsters that exist in the rules, matched by id or by name. */
function listedMonsters(value: unknown, threats: EncounterThreat[]): EncounterDesignMonster[] {
  if (!Array.isArray(value)) return [];
  const counts = new Map<string, number>();
  let room = maxMonsters;
  for (const entry of value) {
    if (!isRecord(entry) || !room) continue;
    const wanted = (boundedString(entry.id, 160) ?? boundedString(entry.name, 160) ?? "").toLowerCase();
    const threat = threats.find((item) => item.id === wanted) ?? threats.find((item) => item.name.toLowerCase() === wanted) ?? threatByWords(wanted, threats);
    if (!threat || (!counts.has(threat.id) && counts.size >= maxMonsterKinds)) continue;
    const asked = typeof entry.count === "number" && Number.isFinite(entry.count) ? Math.floor(entry.count) : 1;
    const count = Math.min(room, Math.max(1, asked));
    room -= count;
    counts.set(threat.id, (counts.get(threat.id) ?? 0) + count);
  }
  return [...counts].map(([id, count]) => ({ id, count }));
}

/** The monsters a line-up names, and the names that fit nothing. */
export function readMonsters(systemId: string, value: unknown): { monsters: EncounterDesignMonster[]; unknown: string[] } {
  const threats = threatsFor(systemId);
  const unknown = (Array.isArray(value) ? value : []).filter((entry) => !listedMonsters([entry], threats).length)
    .map((entry) => (isRecord(entry) && boundedString(entry.id, 160)) || "unnamed");
  return { monsters: listedMonsters(value, threats), unknown };
}

/** Without a usable roster from the model, monsters the brief names come first, then whatever fits the budget. */
function suggestedMonsters(brief: EncounterDesignBrief, threats = fairThreats(brief)): EncounterDesignMonster[] {
  if (!threats.length) return [];
  const budget = targetBudget(brief, threats);
  const words = new Set((brief.prompt.toLowerCase().match(/[a-z]{4,}/g) ?? []).flatMap(wordForms));
  const mentions = (text: unknown) => typeof text === "string" ? new Set(text.toLowerCase().split(/[^a-z]+/).filter((word) => words.has(word))).size : 0;
  const score = (threat: EncounterThreat) =>
    mentions(threat.name) * 4 + mentions(threat.data?.creatureType) * 2 + Math.min(2, mentions(threat.summary)) +
    // With nothing to go on, people and things that guard places suit most stories better than wildlife.
    (/humanoid|undead|construct/i.test(String(threat.data?.creatureType ?? "")) ? 1 : 0) +
    (words.has(threat.role) ? 1 : 0) - Math.abs(Math.log2(Math.max(1, threat.budget) * 3 / Math.max(1, budget))) / 4;
  const affordable = threats.filter((threat) => threat.budget > 0 && threat.budget <= budget);
  const choices = affordable.length ? affordable : [...threats].sort((left, right) => left.budget - right.budget).slice(0, 1);
  const best = choices.map((threat) => ({ threat, score: score(threat) })).sort((left, right) => right.score - left.score || left.threat.id.localeCompare(right.threat.id))[0]!.threat;
  const fair = fairnessJudge(brief, threats);
  const count = fair ? fairCount(fair, best.id, 8) : Math.min(8, Math.floor(budget / Math.max(1, best.budget)));
  return [{ id: best.id, count: Math.max(1, count, Math.min(maxMonsters, askedCounts(brief.prompt, threats).get(best.id) ?? 0)) }];
}

export function encounterSceneSize(design: Pick<StructuredEncounterDesign, "mapSize" | "monsters">): { width: number; height: number } {
  const creatures = design.monsters.reduce((total, monster) => total + monster.count, 0);
  return design.mapSize === "large" || creatures > 10 ? { width: 2400, height: 1600 } : { width: 1200, height: 800 };
}

function monsterActorData(systemId: string, threat: EncounterThreat): Record<string, unknown> {
  const dnd = systemId === DND_5E_SRD_SYSTEM_ID ? dnd5eSrdMonsterActorData(threat.id) : undefined;
  return dnd ? structuredClone(dnd) : {
    level: 1, conditions: [], ...structuredClone(threat.data ?? {}),
    monster: { threatId: threat.id, role: threat.role, summary: threat.summary, statBlock: structuredClone(threat.data ?? {}) },
  };
}

/** How far from its mark a creature may stand, in cells. Keeps a huge scene with a tiny grid quick to search. */
const placementReach = 40;

/** The clear cells nearest a mark, biggest creatures first so they are not crowded out. */
function placeNear(scene: Scene, mark: { x: number; y: number }, cells: number, taken: Footprint[]): Footprint | undefined {
  const size = sceneGridSize(scene);
  const side = cells * size;
  const from = (center: number) => Math.max(0, Math.floor(center / size) - placementReach) * size;
  const right = Math.min(scene.width, mark.x + placementReach * size);
  const bottom = Math.min(scene.height, mark.y + placementReach * size);
  let best: { slot: Footprint; distance: number } | undefined;
  for (let y = from(mark.y); y + side <= bottom; y += size) {
    for (let x = from(mark.x); x + side <= right; x += size) {
      const distance = (x + side / 2 - mark.x) ** 2 + (y + side / 2 - mark.y) ** 2;
      if (best && distance >= best.distance) continue;
      if (taken.some((other) => x < other.x + other.width && other.x < x + side && y < other.y + other.height && other.y < y + side)) continue;
      best = { slot: { x, y, width: side, height: side }, distance };
    }
  }
  if (best) taken.push(best.slot);
  return best?.slot;
}

export interface EncounterCast {
  actors: Actor[];
  tokens: Token[];
}

interface EncounterCastInput {
  campaignId: string; userId: string; systemId: string; scene: Scene; monsters: EncounterDesignMonster[]; party: Actor[];
}

/** The largest side a drafted scene may have, whoever chose its size. */
export const maxEncounterSceneSide = 10_000;

/** Stat blocks and tokens for the roster, facing the party. A scene too small to hold everyone grows until it does. */
export function castEncounter(input: EncounterCastInput): EncounterCast {
  const { scene } = input;
  const everyone = input.party.length + input.monsters.reduce((total, monster) => total + monster.count, 0);
  let cast = placeEncounter(input);
  while (cast.tokens.length < everyone && Math.min(scene.width, scene.height) < maxEncounterSceneSide) {
    const side = scene.width <= scene.height ? "width" : "height";
    scene[side] = Math.min(maxEncounterSceneSide, scene[side] * 2);
    cast = placeEncounter(input);
  }
  return cast;
}

function placeEncounter(input: EncounterCastInput): EncounterCast {
  const { campaignId, userId, systemId, scene } = input;
  const threats = new Map(threatsFor(systemId).map((threat) => [threat.id, threat]));
  const size = sceneGridSize(scene);
  const taken: Footprint[] = [];
  const actors: Actor[] = [];
  const tokens: Token[] = [];
  const addToken = (actor: Actor, slot: Footprint, disposition: Token["disposition"]) => {
    tokens.push(createTimestamped("tok", {
      sceneId: scene.id, actorId: actor.id, name: actor.name, ...slot, rotation: 0, elevation: 0, layer: "player" as const,
      hidden: false, locked: false, visionEnabled: true, visionRadius: 160, disposition, ownerUserIds: [], notes: "",
      ...(actor.imageAssetId ? { imageAssetId: actor.imageAssetId } : {}),
      conditions: [], auras: [], targetedByUserIds: [], metadata: { source: "ai_encounter_design" },
    }) satisfies Token);
  };
  const roster = input.monsters.flatMap(({ id, count }) => {
    const threat = threats.get(id);
    if (!threat) return [];
    const cells = cellSizes[String(threat.data?.size ?? "").split(" ").at(-1)!] ?? 1;
    return Array.from({ length: count }, (_, index) => ({ threat, cells, name: count > 1 ? `${threat.name} ${index + 1}` : threat.name }));
  }).sort((left, right) => right.cells - left.cells);
  for (const { threat, cells, name } of roster) {
    const slot = placeNear(scene, { x: scene.width * 0.7, y: scene.height / 2 }, cells, taken);
    if (!slot) continue;
    const actor = createTimestamped("act", {
      campaignId, systemId, ownerUserId: userId, type: "monster", name, data: monsterActorData(systemId, threat), permissions: {},
    }) satisfies Actor;
    actors.push(actor);
    addToken(actor, slot, "hostile");
  }
  for (const actor of input.party) {
    const slot = placeNear(scene, { x: scene.width * 0.2, y: scene.height / 2 }, 1, taken);
    if (slot) addToken(actor, slot, "friendly");
  }
  return { actors, tokens };
}

/** Moves drafted tokens to where the painted map has room for them: each side by its own mark, big creatures first. */
export function settleTokens<T extends Pick<Token, "x" | "y" | "width" | "height" | "disposition" | "metadata">>(scene: Scene, tokens: T[], reading: MapReading, taken: Footprint[] = []): T[] {
  const occupied = [...taken];
  const placed = new Map<T, Footprint>();
  for (const token of [...tokens].sort((left, right) => right.width * right.height - left.width * left.height)) {
    const mark = token.metadata.source === "ai_encounter_design" ? (token.disposition === "hostile" ? reading.enemies : reading.party) : undefined;
    const center = mark && markPoint(scene, mark);
    const at = center ? tokenCoordinatesFromGridCenter(scene, token.width, token.height, center.x, center.y) : { x: token.x, y: token.y };
    const spot = settleFootprint(scene, { ...at, width: token.width, height: token.height }, occupied, reading);
    occupied.push(spot);
    placed.set(token, spot);
  }
  return tokens.map((token) => ({ ...token, x: placed.get(token)!.x, y: placed.get(token)!.y }));
}

/** A picture on every creature it belongs to, and on their tokens. */
export function withTokenArt(changes: ProposalChange[], actorIds: ReadonlySet<string>, imageAssetId: string): ProposalChange[] {
  return changes.map((change) => {
    if (change.action !== "create") return change;
    const mine = change.entity === "actor" ? actorIds.has(String(change.data.id)) : change.entity === "token" && actorIds.has(String(change.data.actorId));
    return mine ? { ...change, data: { ...change.data, imageAssetId } } : change;
  });
}

/** The stat block a drafted creature came from. Creatures of one kind share it, and so share their picture. */
export function draftedThreatId(change: ProposalChange): string | undefined {
  if (change.entity !== "actor" || change.action !== "create" || !isRecord(change.data.data)) return undefined;
  const { monster } = change.data.data;
  return isRecord(monster) && typeof monster.threatId === "string" ? monster.threatId : undefined;
}

export function encounterProposalChanges(encounter: Encounter, scene: Scene, cast: EncounterCast): ProposalChange[] {
  const create = (entity: ProposalChange["entity"]) => (data: Encounter | Scene | Actor | Token): ProposalChange => ({ entity, action: "create", data: { ...data } });
  return [create("scene")(scene), ...cast.actors.map(create("actor")), ...cast.tokens.map(create("token")), create("encounter")(encounter)];
}
