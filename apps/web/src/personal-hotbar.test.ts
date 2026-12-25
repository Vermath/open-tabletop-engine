import type { Actor, Item, PermissionName, Token } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hotbarRolls } from "./hotbar-actor-sheets.js";
import {
  activeHotbarPage, canOpenHotbarActor, canUseHotbarActor, hotbarAttackTarget, hotbarItems, hotbarPagePrefix, hotbarShortcut,
  hotbarStoragePrefix, hotbarTokens, readHotbar, readHotbarPage, saveHotbarPage, validHotbarFormula, writeHotbar,
} from "./personal-hotbar-state.js";

afterEach(() => vi.unstubAllGlobals());

describe("personal hotbar", () => {
  it("loads active slots once, including when only a different page has a valid pin", () => {
    const values = new Map<string, string>();
    const getItem = vi.fn((key: string) => values.get(key) ?? null);
    vi.stubGlobal("window", { localStorage: { getItem } });
    const base = hotbarStoragePrefix("host", "user", "campaign");
    const combat = hotbarPagePrefix(base, "Combat"), social = hotbarPagePrefix(base, "Social");
    values.set(combat + 1, "broken");
    values.set(social + 2, JSON.stringify({ kind: "sheet", actorId: "hero" }));
    const play = readHotbarPage(base, "Play");
    expect(play.pinned).toBe(true);
    expect(play.pins.some(Boolean)).toBe(false);
    expect(getItem).toHaveBeenCalledTimes(18);
    expect(new Set(getItem.mock.calls.map(([key]) => key)).size).toBe(18);
    getItem.mockClear();
    expect(readHotbarPage(base, "Social").pins[2]).toEqual({ kind: "sheet", actorId: "hero" });
    expect(getItem).toHaveBeenCalledTimes(6);
    expect(readHotbarPage(hotbarStoragePrefix("host", "other", "campaign"), "Play").pinned).toBe(false);
    values.delete(social + 2);
    expect(readHotbarPage(base, "Combat").pinned).toBe(false);
    getItem.mockImplementation(() => { throw new Error("storage blocked"); });
    expect(readHotbarPage(base, "Social")).toEqual({ page: "Social", pins: Array(6).fill(undefined), pinned: false });
  });

  it("waits for matching actor and condition revisions before using a bundled quick roll", () => {
    const actor = { id: "hero", systemId: "dnd-5e-srd", updatedAt: "2026-07-17T12:00:00.000Z" } as Actor;
    const quickRolls = [{ id: "save-dexterity", label: "Dexterity", formula: "0", metadata: { automaticFailure: true } }];
    const sheet = { actorId: actor.id, systemId: actor.systemId, actorUpdatedAt: actor.updatedAt, quickRolls };
    expect(hotbarRolls(actor, sheet, true)).toEqual(quickRolls);
    expect(hotbarRolls(actor, { ...sheet, actorUpdatedAt: "2026-07-17T12:00:01.000Z" }, true)).toEqual([]);
    expect(hotbarRolls({ ...actor, updatedAt: "2026-07-17T12:00:02.000Z" }, sheet, true)).toEqual([]);
    expect(hotbarRolls(actor, { ...sheet, actorId: "other" }, true)).toEqual([]);
    expect(hotbarRolls(actor, { ...sheet, systemId: "generic-fantasy" }, true)).toEqual([]);
  });

  it("preserves legacy slots on Play, isolates other pages and persists only references", () => {
    const values = new Map<string, string>();
    const tabs = new Map<string, string>();
    const storage = (map: Map<string, string>) => ({
      getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value),
      removeItem: (key: string) => map.delete(key),
    });
    vi.stubGlobal("window", { localStorage: storage(values), sessionStorage: storage(tabs), dispatchEvent: vi.fn() });
    const prefix = hotbarStoragePrefix("api", "player", "campaign");
    const combat = hotbarPagePrefix(prefix, "Combat"), social = hotbarPagePrefix(prefix, "Social");
    expect(activeHotbarPage(prefix)).toBe("Play");
    expect(hotbarPagePrefix(prefix, "Play")).toBe(prefix);
    const sheet = { kind: "sheet", actorId: "hero", name: "Private hero" } as const;
    const item = { kind: "item", actorId: "hero", itemId: "vial", name: "Private potion" } as const;
    const draft = { kind: "chat", draft: "gm", command: "Confidential GM note" } as const;
    writeHotbar(prefix, 0, sheet);
    writeHotbar(combat, 0, item);
    writeHotbar(social, 0, draft);
    expect(readHotbar(prefix)[0]).toEqual({ kind: "sheet", actorId: "hero" });
    expect(readHotbar(combat)[0]).toEqual({ kind: "item", actorId: "hero", itemId: "vial" });
    expect(readHotbar(social)[0]).toEqual({ kind: "chat", draft: "gm" });
    expect([...values.values()].join(" ")).not.toMatch(/Private|Confidential/);
    saveHotbarPage(prefix, "Combat");
    expect(activeHotbarPage(prefix)).toBe("Combat");
    expect(activeHotbarPage(hotbarStoragePrefix("api", "other", "campaign"))).toBe("Play");
    tabs.clear();
    expect(activeHotbarPage(prefix)).toBe("Play");
    writeHotbar(combat, 0);
    expect(readHotbar(combat)[0]).toBeUndefined();
    expect(readHotbar(prefix)[0]?.kind).toBe("sheet");
    values.set(combat + 1, '{"kind":"chat","draft":"roll","command":"/r 1d20"}');
    expect(readHotbar(combat)[1]).toBeUndefined();
  });

  it("separates page keys from slots and yields while composing or reviewing a dialog", () => {
    class Input { closest() { return true; } }
    const query = vi.fn().mockReturnValue(null);
    vi.stubGlobal("Element", Input);
    vi.stubGlobal("document", { querySelector: query });
    const press = (options: object = {}) => hotbarShortcut({ key: "2", code: "Digit2", composedPath: () => [], ...options } as unknown as KeyboardEvent);
    expect(press()).toEqual({ slot: 1 });
    expect(press({ key: "@", shiftKey: true })).toEqual({ page: "Combat" });
    expect(press({ key: "#", code: "Digit3", shiftKey: true })).toEqual({ page: "Social" });
    for (const blocked of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true },
      { defaultPrevented: true }, { shiftKey: true, code: "Digit6" }, { composedPath: () => [new Input()] }]) {
      expect(press(blocked)).toBeUndefined();
    }
    query.mockReturnValue({});
    expect(press()).toBeUndefined();
    expect(press({ shiftKey: true })).toBeUndefined();
  });

  it("allows navigation without dice rights and filters changed ownership, systems, campaigns and scenes", () => {
    const actor = { id: "hero", ownerUserId: "player", campaignId: "campaign", systemId: "system", permissions: {} } as Actor;
    const item = { ...actor, id: "kit", actorId: actor.id } as unknown as Item;
    const permissions: PermissionName[] = ["actor.read", "actor.updateOwned", "token.read", "scene.read", "token.move"];
    expect(canOpenHotbarActor(actor, "player", permissions)).toBe(true);
    expect(canUseHotbarActor(actor, "player", permissions)).toBe(false);
    expect(canOpenHotbarActor({ ...actor, ownerUserId: "other" }, "player", permissions)).toBeFalsy();
    expect(hotbarItems(actor, [item, { ...item, actorId: "other" }, { ...item, campaignId: "elsewhere" },
      { ...item, systemId: "other" }])).toEqual([item]);
    const token = { id: "piece", actorId: actor.id, sceneId: "map" } as Token;
    expect(hotbarTokens("map", [token, { ...token, actorId: undefined }, { ...token, sceneId: "secret" }], [actor], "player", permissions)).toEqual([token]);
    expect(hotbarTokens("map", [token], [], "player", permissions)).toEqual([]);
    expect(hotbarTokens("map", [token], [actor], "player", ["scene.read", "token.read"])).toEqual([]);
  });

  it("restores only this server, player and campaign, keeping valid slots when a slot is damaged", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => values.get(key) ?? null } });
    const key = hotbarStoragePrefix("table-A", "player-A", "campaign-A");
    const actor = { kind: "actor", actorId: "fighter", rollId: "skill-perception" };
    const macro = { kind: "macro", macroId: "attack" };
    values.set(key + 0, JSON.stringify(actor));
    values.set(key + 1, "{");
    values.set(key + 2, JSON.stringify(macro));
    values.set(key + 3, JSON.stringify({ kind: "formula", formula: "2d6+1" }));
    values.set(key + 4, JSON.stringify({ kind: "formula", formula: "arbitrary code" }));
    expect(readHotbar(key)).toEqual([actor, undefined, macro, { kind: "formula", formula: "2d6+1" }, undefined, undefined]);
    for (const [api, user, campaign] of [["table-B", "player-A", "campaign-A"], ["table-A", "player-B", "campaign-A"], ["table-A", "player-A", "campaign-B"]] as const) {
      expect(readHotbar(hotbarStoragePrefix(api, user, campaign)).every((slot) => slot === undefined)).toBe(true);
    }
    expect(validHotbarFormula("2d20kh1+3")).toBe(true);
  });

  it("requires current sheet visibility, actor control and permission to roll", () => {
    const actor = { ownerUserId: "player", permissions: {} } as Actor;
    const owned: PermissionName[] = ["actor.read", "actor.updateOwned", "dice.roll"];
    expect(canUseHotbarActor(actor, "player", owned)).toBe(true);
    expect(canUseHotbarActor({ ...actor, ownerUserId: "someone" }, "player", owned)).toBeFalsy();
    expect(canUseHotbarActor(actor, "player", ["actor.read", "actor.updateOwned"])).toBeFalsy();
    expect(canUseHotbarActor(actor, "other", ["actor.read", "actor.update", "dice.roll"])).toBeFalsy();
    expect(canUseHotbarActor(actor, "gm", ["actor.read", "actor.readPrivate", "actor.update", "dice.roll"])).toBe(true);
  });

  it("prefers this user's marked target and asks for an explicit choice for self or ambiguous attacks", () => {
    const actors = ["hero", "spider", "goblin"].map((id) => ({ id } as Actor));
    const tokens = actors.map(({ id }) => ({ id: "token-" + id, actorId: id, sceneId: "map", targetedByUserIds: [] } as unknown as Token));
    const target = (current: Token[], selected: string) => hotbarAttackTarget("player", "map", current, actors, "hero", selected);
    expect(target(tokens, "token-spider")).toBe("spider");
    expect(target(tokens, "token-hero")).toBeUndefined();
    const marked = tokens.map((token) => ({ ...token, targetedByUserIds: token.actorId === "goblin" ? ["player"] : ["other"] }));
    expect(target(marked, "token-spider")).toBe("goblin");
    expect(target(marked.map((token) => token.actorId === "goblin" ? { ...token, sceneId: "old" } : token), "token-spider")).toBe("spider");
    expect(target(marked.map((token) => ({ ...token, targetedByUserIds: ["player"] })), "token-spider")).toBeUndefined();
  });
});
