import type { Actor, Combat, DiceRoll, Handout, Item, Scene, Token, VisionPoint, VisionSnapshot } from "@open-tabletop/core";
import { actorHealth, canShowVitals } from "./actor-rails.js";
import { rollHighlight } from "./dice-insights.js";
import { recordValue, stringValue } from "./sheet-format.js";

/** Everything that can happen at the table besides an attack or a spell, which the server announces itself. */
export type CueKind =
  | "steps" | "fly" | "rise" | "descend" | "place" | "leave" | "fall" | "level"
  | "open" | "close" | "lock" | "unlock" | "light" | "douse" | "afflict" | "recover" | "steady" | "slip"
  | "pickup" | "use" | "equip" | "coins" | "power" | "handout" | "scene" | "fight" | "round" | "turn" | "peace" | "roll";

export interface TableCue {
  kind: CueKind;
  /** Where it shows on the open map, in scene pixels. Left out for something only heard. */
  at?: VisionPoint;
  /** Where a move began. */
  from?: VisionPoint;
  size?: number;
  /** Squares crossed. */
  squares?: number;
  text?: string;
  /** Another sound already covers it. */
  quiet?: true;
  tone?: "crit" | "fumble";
}

/** What this person's browser already shows. Nothing here asks the server for more, so a cue can't give away a secret. */
export interface TableView {
  /** Changes with the campaign or the seat. Empty while the table loads. */
  seat: string;
  viewerId: string;
  /** Whether hit points show on every token, as they do for the GM. */
  seesVitals: boolean;
  /** Someone who sees every token can tell a removed one from one that walked out of sight. */
  seesAll: boolean;
  scene?: Pick<Scene, "id" | "gridSize" | "walls" | "updatedAt">;
  tokens: readonly Token[];
  actors: readonly Actor[];
  items: readonly Item[];
  combat?: Combat;
  rolls: readonly DiceRoll[];
  /** Rolls whose dice are still tumbling. */
  tumbling: ReadonlySet<string>;
  handouts: readonly Pick<Handout, "id" | "updatedAt" | "updatedBy">[];
  doors?: VisionSnapshot["doorOffers"];
}

interface Piece { at: VisionPoint; size: number; elevation: number; conditions: ReadonlySet<string>; lit: boolean; health?: number; level?: number; createdAt: string; actorId?: string }
interface Door { at: VisionPoint; open: boolean; locked: boolean; size: number }
interface Belongings { items: ReadonlyMap<string, { quantity: number; equipped: boolean; updatedAt: string }>; coins?: number; powers: ReadonlyMap<string, number> }
interface Fighter { saves: number; failures: number; tokenId: string }
export interface Seen {
  seat: string;
  sceneId?: string;
  cell: number;
  /** Server time of the newest change on the open map. */
  latest: string;
  latestItem: string;
  pieces: ReadonlyMap<string, Piece>;
  doors: ReadonlyMap<string, Door>;
  owned: ReadonlyMap<string, Belongings>;
  combat?: { id: string; round: number; turn?: string; mine: boolean; fighters: ReadonlyMap<string, Fighter> };
  rolls: ReadonlyMap<string, DiceRoll>;
  latestRoll: string;
  handouts: ReadonlySet<string>;
  latestHandout: string;
}

const newest = (times: Iterable<string>) => { let last = ""; for (const time of times) if (time > last) last = time; return last; };
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : undefined;

function conditionNames(token: Token, actor: Actor | undefined): Set<string> {
  const rules = Array.isArray(actor?.data.conditions) ? actor.data.conditions as unknown[] : [];
  const names = [...rules, ...(token.conditions ?? [])].map((entry) => stringValue(entry) ?? stringValue(recordValue(entry).id) ?? stringValue(recordValue(entry).name));
  return new Set(names.flatMap((name) => name ? [name.toLowerCase()] : []));
}

/** Keep only what a later look needs to compare. */
export function lookAtTable(view: TableView): Seen {
  const { scene, viewerId, combat } = view;
  const actors = new Map(view.actors.map((actor) => [actor.id, actor]));
  const cell = Math.max(1, scene?.gridSize ?? 70);
  const pieces = new Map(view.tokens.filter((token) => token.layer !== "map").map((token): [string, Piece] => {
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    return [token.id, {
      at: { x: token.x + token.width / 2, y: token.y + token.height / 2 }, size: Math.max(token.width, token.height), elevation: token.elevation ?? 0,
      conditions: conditionNames(token, actor), lit: Boolean(token.lamp?.lit), health: canShowVitals(actor, token, viewerId, view.seesVitals) ? actorHealth(actor)?.current : undefined, level: number(actor?.data.level),
      createdAt: token.createdAt, actorId: token.actorId,
    }];
  }));
  const doors = new Map<string, Door>();
  for (const { wallId, x, y, open, locked } of view.doors ?? []) doors.set(wallId, { at: { x, y }, open, locked, size: cell });
  for (const wall of scene?.walls ?? []) {
    if (wall.kind !== "door" && wall.kind !== "window") continue;
    doors.set(wall.id, { at: { x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 }, open: Boolean(wall.open), locked: Boolean(wall.locked), size: Math.max(cell, Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1)) });
  }
  const owned = new Map(view.actors.filter((actor) => viewerId && actor.ownerUserId === viewerId && actor.type === "character").map((actor) => {
    const purse = recordValue(actor.data.currency);
    const worth = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
    return [actor.id, {
      items: new Map<string, { quantity: number; equipped: boolean; updatedAt: string }>(),
      powers: new Map(Object.entries(recordValue(actor.data.resources)).flatMap(([key, pool]) => {
        const current = number(recordValue(pool).current);
        return current === undefined ? [] : [[key, current] as const];
      })),
      coins: Object.keys(purse).length ? Object.entries(worth).reduce((sum, [coin, value]) => sum + (number(purse[coin]) ?? 0) * value, 0) : undefined,
    }] as const;
  }));
  for (const item of view.items) {
    if (item.actorId && item.type !== "spell") owned.get(item.actorId)?.items.set(item.id, { quantity: number(item.data.quantity) ?? 1, equipped: item.data.equipped === true, updatedAt: item.updatedAt });
  }
  const turn = combat?.turnPresentation ? combat.turnPresentation.currentCombatantId : combat?.combatants[combat.turnIndex]?.id;
  const current = combat?.combatants.find(({ id }) => id === turn);
  const settled = view.rolls.filter(({ id }) => !view.tumbling.has(id));
  return {
    seat: view.seat, sceneId: scene?.id, cell, pieces, doors, owned,
    latest: newest([scene?.updatedAt ?? "", ...view.tokens.map(({ updatedAt }) => updatedAt)]),
    latestItem: newest(view.items.map(({ updatedAt }) => updatedAt)),
    combat: combat && {
      id: combat.id, round: combat.round, turn,
      mine: Boolean(current && (actors.get(current.actorId ?? "")?.ownerUserId === viewerId || view.tokens.find(({ id }) => id === current.tokenId)?.ownerUserIds?.includes(viewerId))),
      fighters: new Map(combat.combatants.map((row) => [row.id, { saves: row.deathSaveSuccesses ?? 0, failures: row.deathSaveFailures ?? 0, tokenId: row.tokenId }])),
    },
    rolls: new Map(settled.map((roll) => [roll.id, roll])), latestRoll: newest(settled.map(({ createdAt }) => createdAt)),
    handouts: new Set(view.handouts.map(({ id }) => id)), latestHandout: newest(view.handouts.map(({ updatedAt }) => updatedAt)),
  };
}

/** What changed between two looks at the same table. The first look, or a new seat, is never news. */
export function tableCues(before: Seen | undefined, now: Seen, { seesAll }: Pick<TableView, "seesAll">): TableCue[] {
  if (!before || !now.seat || before.seat !== now.seat) return [];
  const cues: TableCue[] = [];
  const combat = now.combat, fought = before.combat;
  if (combat && combat.id !== fought?.id) cues.push({ kind: "fight" });
  else if (!combat && fought) cues.push({ kind: "peace" });
  else if (combat && fought && combat.round > fought.round) cues.push({ kind: "round" });
  if (combat?.turn && fought && (combat.id !== fought.id || combat.turn !== fought.turn || combat.round !== fought.round)) {
    const piece = before.sceneId === now.sceneId ? now.pieces.get(combat.fighters.get(combat.turn)?.tokenId ?? "") : undefined;
    // Your own turn already has its chime, and a new round has its drum.
    cues.push({ kind: "turn", ...(piece && { at: piece.at, size: piece.size }), ...((combat.mine || combat.round !== fought.round) && { quiet: true }) });
  }
  for (const id of now.handouts) if (!before.handouts.has(id) && now.latestHandout > before.latestHandout) { cues.push({ kind: "handout" }); break; }

  const at = (actorId: string) => [...now.pieces.values()].find((piece) => piece.actorId === actorId);
  const onPiece = (kind: CueKind, piece: Piece | undefined): TableCue => ({ kind, ...(piece && { at: piece.at, size: piece.size }) });
  for (const [actorId, { items, coins, powers }] of now.owned) {
    const had = before.owned.get(actorId);
    if (!had) continue;
    const piece = at(actorId);
    const rows = [...items];
    if (coins !== undefined && had.coins !== undefined && coins !== had.coins) cues.push(onPiece("coins", piece));
    if (rows.some(([id, { quantity, updatedAt }]) => quantity > (had.items.get(id)?.quantity ?? 0) && updatedAt > before.latestItem)) cues.push(onPiece("pickup", piece));
    if (rows.some(([id, { equipped }]) => had.items.has(id) && had.items.get(id)!.equipped !== equipped)) cues.push(onPiece("equip", piece));
    if ([...had.items].some(([id, { quantity }]) => (items.get(id)?.quantity ?? 0) < quantity)) cues.push(onPiece("use", piece));
    if ([...powers].some(([key, current]) => current < (had.powers.get(key) ?? 0))) cues.push(onPiece("power", piece));
  }
  if (before.sceneId !== now.sceneId) return before.sceneId && now.sceneId ? [{ kind: "scene" }, ...cues] : cues;

  for (const [id, piece] of now.pieces) {
    const was = before.pieces.get(id);
    if (!was) {
      // A creature stepping out of the fog is not new, so only one made since the last look lands with a thud.
      if (piece.createdAt > before.latest) cues.push(onPiece("place", piece));
      continue;
    }
    const squares = Math.hypot(piece.at.x - was.at.x, piece.at.y - was.at.y) / now.cell;
    if (squares >= .4) cues.push({ kind: piece.elevation > 0 ? "fly" : "steps", at: piece.at, from: was.at, size: piece.size, squares });
    else if (piece.elevation !== was.elevation) cues.push(onPiece(piece.elevation > was.elevation ? "rise" : "descend", piece));
    if (piece.lit !== was.lit) cues.push(onPiece(piece.lit ? "light" : "douse", piece));
    const fell = was.health !== undefined && piece.health !== undefined && was.health > 0 && piece.health <= 0;
    if (fell) cues.push(onPiece("fall", piece));
    else if ([...piece.conditions].some((name) => !was.conditions.has(name))) cues.push(onPiece("afflict", piece));
    else if ([...was.conditions].some((name) => !piece.conditions.has(name))) cues.push(onPiece("recover", piece));
    if (piece.level !== undefined && was.level !== undefined && piece.level > was.level) cues.push(onPiece("level", piece));
  }
  if (seesAll) for (const [id, piece] of before.pieces) if (!now.pieces.has(id)) cues.push(onPiece("leave", piece));
  for (const [id, door] of now.doors) {
    const was = before.doors.get(id);
    if (!was) continue;
    if (door.open !== was.open) cues.push({ kind: door.open ? "open" : "close", at: door.at, size: door.size });
    else if (door.locked !== was.locked) cues.push({ kind: door.locked ? "lock" : "unlock", at: door.at, size: door.size });
  }
  for (const [id, fighter] of combat && combat.id === fought?.id ? combat.fighters : []) {
    const was = fought!.fighters.get(id);
    if (was && fighter.failures > was.failures) cues.push(onPiece("slip", now.pieces.get(fighter.tokenId)));
    else if (was && fighter.saves > was.saves) cues.push(onPiece("steady", now.pieces.get(fighter.tokenId)));
  }
  for (const [id, roll] of now.rolls) {
    // Older rolls can arrive when someone scrolls back through the chat. Damage shows its own number.
    if (before.rolls.has(id) || roll.createdAt < before.latestRoll || !roll.actorId || /damage|healing/i.test(roll.label ?? "")) continue;
    const piece = at(roll.actorId), tone = rollHighlight(roll.terms);
    if (piece) cues.push({ ...onPiece("roll", piece), text: String(roll.total), ...(tone && { tone }) });
  }
  return cues;
}
