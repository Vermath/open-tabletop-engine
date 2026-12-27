import type { Actor, Combat, DiceRoll, Item, Token } from "@open-tabletop/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cueDurationMs, cueHeldMs, paintCue } from "./cue-painter.js";
import { cueSound } from "./cue-sounds.js";
import type { Brush } from "./spell-painter.js";
import { lookAtTable, tableCues, type CueKind, type TableCue, type TableView } from "./table-cues.js";
import { freshCues } from "./use-table-cues.js";

const t0 = "2026-01-01T00:00:00.000Z", t1 = "2026-01-01T00:01:00.000Z";
const token = (patch: Partial<Token> = {}): Token => ({ id: "hero", sceneId: "s", actorId: "a", name: "Hero", x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: false,
  locked: false, visionEnabled: true, visionRadius: 0, disposition: "friendly", metadata: {}, createdAt: t0, updatedAt: t0, ...patch });
const actor = (data: Record<string, unknown> = {}, patch: Partial<Actor> = {}) => ({ id: "a", type: "character", name: "Hero", ownerUserId: "me", createdAt: t0, updatedAt: t0,
  data: { hp: { current: 10, max: 10 }, level: 3, conditions: [], currency: { gp: 5 }, resources: { rage: { current: 2, max: 2 } }, ...data }, ...patch }) as Actor;
const item = (data: Record<string, unknown> = {}, patch: Partial<Item> = {}) => ({ id: "i", actorId: "a", type: "item", name: "Potion", createdAt: t0, updatedAt: t0, data: { quantity: 2, ...data }, ...patch }) as Item;
const combat = (patch: Partial<Combat> = {}) => ({ id: "c", round: 1, turnIndex: 0, combatants: [{ id: "one", tokenId: "hero", actorId: "a" }, { id: "two", tokenId: "goblin" }], ...patch }) as Combat;
const roll = (patch: Partial<DiceRoll> = {}) => ({ id: "r", actorId: "a", label: "Stealth", total: 17, terms: [], createdAt: t1, updatedAt: t1, ...patch }) as DiceRoll;
const wall = { id: "w", x1: 100, y1: 0, x2: 100, y2: 50, kind: "door", open: false, locked: false, blocksVision: true } as const;
const view = (patch: Partial<TableView> = {}): TableView => ({ seat: "me", viewerId: "me", seesAll: true, seesVitals: false, scene: { id: "s", gridSize: 50, walls: [wall], updatedAt: t0 },
  tokens: [token()], actors: [actor()], items: [item()], rolls: [], tumbling: new Set(), handouts: [], ...patch });
const changed = (after: Partial<TableView>, before: Partial<TableView> = {}) => tableCues(lookAtTable(view(before)), lookAtTable(view({ ...before, ...after })), view({ ...before, ...after }));
const kinds = (after: Partial<TableView>, before?: Partial<TableView>) => changed(after, before).map(({ kind }) => kind);
const all: CueKind[] = ["steps", "fly", "rise", "descend", "place", "leave", "fall", "level", "open", "close", "lock", "unlock", "light", "douse", "afflict", "recover", "steady", "slip",
  "pickup", "use", "equip", "coins", "power", "handout", "scene", "fight", "round", "turn", "peace", "roll"];
const offMap = new Set<CueKind>(["handout", "scene", "fight", "round", "peace"]);

describe("noticing what happened at the table", () => {
  it("says nothing on the first look, for a new seat or when nothing changed", () => {
    expect(tableCues(undefined, lookAtTable(view()), view())).toEqual([]);
    expect(kinds({ seat: "you", tokens: [token({ x: 500 })] })).toEqual([]);
    expect(kinds({})).toEqual([]);
  });

  it("follows a move from start to end, on foot or in the air", () => {
    expect(changed({ tokens: [token({ x: 150 })] })).toEqual([{ kind: "steps", at: { x: 175, y: 25 }, from: { x: 25, y: 25 }, size: 50, squares: 3 }]);
    expect(kinds({ tokens: [token({ x: 150, elevation: 10 })] })).toEqual(["fly"]);
    expect(kinds({ tokens: [token({ elevation: 10 })] })).toEqual(["rise"]);
    expect(kinds({ tokens: [token()] }, { tokens: [token({ elevation: 10 })] })).toEqual(["descend"]);
    expect(kinds({ tokens: [token({ x: 5 })] })).toEqual([]);
  });

  it("does not announce a creature that merely walks into or out of sight", () => {
    const goblin = token({ id: "goblin", actorId: undefined });
    expect(kinds({ tokens: [token(), goblin] })).toEqual([]);
    expect(kinds({ tokens: [token(), { ...goblin, createdAt: t1 }] })).toEqual(["place"]);
    expect(kinds({ tokens: [token()], seesAll: false }, { tokens: [token(), goblin] })).toEqual([]);
    expect(kinds({ tokens: [token()] }, { tokens: [token(), goblin] })).toEqual(["leave"]);
  });

  it("keeps a monster's hit points from people who can't see them", () => {
    const before = { actors: [actor({}, { ownerUserId: undefined, type: "monster" })] };
    const after = { actors: [actor({ hp: { current: 0, max: 10 } }, { ownerUserId: undefined, type: "monster" })] };
    expect(kinds(after, before)).toEqual([]);
    expect(kinds(after, { ...before, seesVitals: true })).toEqual(["fall"]);
    expect(kinds({ actors: [actor({ hp: { current: 0, max: 10 }, conditions: ["unconscious"] })] })).toEqual(["fall"]);
  });

  it("hears doors, from the walls or from the offer a player gets", () => {
    const scene = view().scene!;
    expect(kinds({ scene: { ...scene, walls: [{ ...wall, open: true }] } })).toEqual(["open"]);
    expect(kinds({ scene: { ...scene, walls: [{ ...wall, locked: true }] } })).toEqual(["lock"]);
    const offer = { wallId: "w", x: 100, y: 25, kind: "door", tokenId: "hero", tokenUpdatedAt: t0, access: "operate", open: true, locked: false } as const;
    expect(changed({ doors: [{ ...offer, open: false }] }, { scene: { ...scene, walls: [] }, doors: [offer] })).toEqual([{ kind: "close", at: { x: 100, y: 25 }, size: 50 }]);
  });

  it("notices conditions, lights, levels and belongings of your own characters", () => {
    expect(kinds({ actors: [actor({ conditions: ["Poisoned"] })] })).toEqual(["afflict"]);
    expect(kinds({ actors: [actor()] }, { actors: [actor({ conditions: ["Poisoned"] })] })).toEqual(["recover"]);
    expect(kinds({ actors: [actor({ level: 4 })] })).toEqual(["level"]);
    expect(kinds({ actors: [actor({ currency: { gp: 9 } })] })).toEqual(["coins"]);
    expect(kinds({ actors: [actor({ resources: { rage: { current: 1, max: 2 } } })] })).toEqual(["power"]);
    expect(kinds({ items: [item({ quantity: 1 })] })).toEqual(["use"]);
    expect(kinds({ items: [item({ equipped: true })] })).toEqual(["equip"]);
    expect(kinds({ items: [item(), item({}, { id: "new", updatedAt: t1 })] })).toEqual(["pickup"]);
    // The rest of a long inventory may only have loaded late.
    expect(kinds({ items: [item(), item({}, { id: "old" })] })).toEqual([]);
    expect(kinds({ actors: [actor({ currency: { gp: 9 } }, { ownerUserId: "you" })] }, { actors: [actor({}, { ownerUserId: "you" })] })).toEqual([]);
  });

  it("marks the fight, its rounds, its turns and death saves", () => {
    const goblin = { tokens: [token(), token({ id: "goblin", actorId: undefined, x: 200 })] };
    expect(kinds({ combat: combat() }, goblin)).toEqual(["fight"]);
    expect(changed({ combat: combat({ turnIndex: 1 }) }, { ...goblin, combat: combat() })).toEqual([{ kind: "turn", at: { x: 225, y: 25 }, size: 50 }]);
    expect(changed({ combat: combat({ round: 2 }) }, { ...goblin, combat: combat({ turnIndex: 1 }) })).toMatchObject([{ kind: "round" }, { kind: "turn", quiet: true }]);
    expect(kinds({ combat: undefined }, { combat: combat() })).toEqual(["peace"]);
    const saving = (patch: object) => combat({ combatants: [{ ...combat().combatants[0]!, ...patch }, combat().combatants[1]!] });
    expect(kinds({ combat: saving({ deathSaveSuccesses: 1 }) }, { combat: combat() })).toEqual(["steady"]);
    expect(kinds({ combat: saving({ deathSaveFailures: 1 }) }, { combat: combat() })).toEqual(["slip"]);
  });

  it("shows a check once its dice settle, but not damage or old history", () => {
    expect(changed({ rolls: [roll()] })).toMatchObject([{ kind: "roll", text: "17" }]);
    expect(kinds({ rolls: [roll()], tumbling: new Set(["r"]) })).toEqual([]);
    expect(kinds({ tumbling: new Set() }, { rolls: [roll()], tumbling: new Set(["r"]) })).toEqual(["roll"]);
    expect(kinds({ rolls: [roll({ label: "Longsword damage" })] })).toEqual([]);
    expect(kinds({ rolls: [roll({ id: "later" }), roll({ createdAt: t0 })] }, { rolls: [roll({ id: "later" })] })).toEqual([]);
  });

  it("hears a new handout and a new scene without comparing two maps", () => {
    expect(kinds({ handouts: [{ id: "h", updatedAt: t1 }] })).toEqual(["handout"]);
    expect(kinds({ scene: { ...view().scene!, id: "s2" }, tokens: [token({ sceneId: "s2", x: 900 })] })).toEqual(["scene"]);
  });

  it("leaves out what an attack or spell already showed", () => {
    const cues: TableCue[] = [{ kind: "use" }, { kind: "fall" }, { kind: "steps" }, { kind: "place" }];
    expect(freshCues(cues, undefined)).toHaveLength(4);
    expect(freshCues(cues, "shot").map(({ kind }) => kind)).toEqual(["steps", "place"]);
    expect(freshCues(cues, "step").map(({ kind }) => kind)).toEqual(["place"]);
    expect(freshCues(cues, "arrive").map(({ kind }) => kind)).toEqual(["steps"]);
  });
});

describe("showing it", () => {
  beforeAll(() => vi.stubGlobal("Path2D", class { moveTo() {} lineTo() {} closePath() {} arc() {} }));
  afterAll(() => vi.unstubAllGlobals());

  it("draws every cue that has a place, then clears it", () => {
    for (const kind of all) {
      let marks = 0, depth = 0;
      const ctx = new Proxy({}, {
        get: (_, name) => (...args: unknown[]) => {
          if (args.some((value) => typeof value === "number" && !Number.isFinite(value))) throw new Error(kind + " " + String(name) + " got " + args.join());
          if (["stroke", "fill", "fillRect", "fillText"].includes(String(name))) marks++;
          if (name === "save") depth++;
          if (name === "restore") depth--;
          return name === "createRadialGradient" ? { addColorStop() {} } : undefined;
        }, set: () => true,
      }) as unknown as Brush;
      const cue: TableCue = { kind, at: { x: 90, y: 40 }, size: 50, text: "20", tone: "crit", ...(["steps", "fly"].includes(kind) && { from: { x: 5, y: 5 }, squares: 4 }) };
      paintCue(ctx, cue, 3, cueHeldMs(cue), 50);
      expect(marks > 0, kind).toBe(!offMap.has(kind));
      for (let ms = 0; ms < cueDurationMs(cue); ms += 60) paintCue(ctx, cue, 3, ms, 50);
      expect(depth).toBe(0);
      marks = 0;
      paintCue(ctx, cue, 3, cueDurationMs(cue), 50);
      expect(marks).toBe(0);
    }
  });

  it("gives every cue its own sound and keeps a crowd short", () => {
    const heard = all.filter((kind) => kind !== "roll").map((kind) => JSON.stringify(cueSound([{ kind, squares: 3 }])));
    expect(new Set(heard).size).toBe(all.length - 1);
    expect(heard).not.toContain("[]");
    expect(cueSound([{ kind: "roll" }, { kind: "turn", quiet: true }])).toEqual([]);
    const steps = cueSound(Array.from({ length: 30 }, () => ({ kind: "steps" as const, squares: 40 })));
    expect(steps).toHaveLength(6);
    expect(steps.every(row => "effect" in row && row.effect === "step" && row.fallback.length === 2)).toBe(true);
    expect(cueSound([{ kind: "steps", squares: 2 }, { kind: "steps", squares: 30, quiet: true }])).toHaveLength(2);
    expect(cueSound(all.map((kind) => ({ kind }))).length).toBeLessThan(32);
  });
});
