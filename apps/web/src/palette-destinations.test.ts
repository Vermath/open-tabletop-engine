import type { Actor, CardDeck, MapAsset, RollableTable } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { filterPaletteCommands, paletteResults } from "./command-palette.js";
import { loadLocale } from "./i18n.js";
import { paletteDestinations } from "./palette-destinations.js";
import { partyRollsForSeat } from "./party-roll-access.js";

type Input = Parameters<typeof paletteDestinations>[0];
const campaignId = "camp";
const userId = "me";
const timestamps = { createdAt: "2026-04-12", updatedAt: "2026-04-12" };
const player: CampaignMemberInfo = {
  id: "seat", campaignId, userId, ...timestamps, user: { id: userId, displayName: "Ari", email: "ari@example.test" },
  active: true, role: "player", permissions: ["campaign.read", "journal.read", "actor.read", "dice.roll", "chat.read", "chat.write"],
};
const gm: CampaignMemberInfo = { ...player, role: "gm", permissions: [...player.permissions, "scene.update", "scene.create",
  "combat.manage", "campaign.update", "actor.readPrivate", "token.update"] };
const actor: Actor = {
  ...timestamps, id: "hero", name: "Wren", ownerUserId: userId, campaignId, systemId: "dnd-5e-srd", type: "character",
  data: {}, permissions: {},
};
const map: MapAsset = {
  ...timestamps, id: "map", campaignId, url: "/api/v1/assets/map/blob", name: "Grotto", mimeType: "image/png", sizeBytes: 300,
};
const scene = { ...createBlankCanvasDemoSnapshot().scenes[0]!, campaignId, backgroundAssetId: map.id };
const deck: CardDeck = {
  ...timestamps, campaignId, viewerUserId: userId, id: "deck", name: "Oracle", visibility: "public", kind: "custom",
  size: 2, drawCount: 1, handCounts: [], allowPlayerDraw: false, hand: [{ id: "private", face: { symbol: "eye", name: "The Witness" } }],
  table: [], discard: [], back: "jade",
};
const table: RollableTable = {
  ...timestamps, id: "table", campaignId, name: "Rumors", category: "rumor", visibility: "public", entries: [{ text: "Hidden", weight: 1 }],
};
function setup(): Input {
  return {
    mode: "live", seat: player, scene, map, actor, snapshot: { actors: [actor], tokens: [], cardDecks: [deck], rollableTables: [table] },
    editing: false, prep: true, canPreview: true, canManagePartyRolls: true, open: vi.fn(),
  };
}
const ids = (input: Input) => paletteDestinations(input).map((command) => command.id);

describe("tool discovery", () => {
  it("offers the setup wizard only to someone who can change the table", () => {
    const openSetupWizard = vi.fn();
    expect(ids({ ...setup(), openSetupWizard })).not.toContain("tool:setup-wizard");
    const gm = { ...player, permissions: [...player.permissions, "campaign.update" as const] };
    expect(ids({ ...setup(), seat: gm })).not.toContain("tool:setup-wizard");
    const command = filterPaletteCommands(paletteDestinations({ ...setup(), seat: gm, openSetupWizard }), "turn on AI")[0]!;
    expect(command.id).toBe("tool:setup-wizard");
    command.open!();
    expect(openSetupWizard).toHaveBeenCalledOnce();
  });

  it("matches common use cases and opens controls without submitting a roll, download or action", () => {
    const input = setup();
    const commands = paletteDestinations(input);
    expect(input.open).not.toHaveBeenCalled();
    for (const [query, target, destination] of [
      ["private notes", "my-notes", { mode: "live", tab: "journal" }],
      ["my notes", "my-notes", { mode: "live", tab: "journal" }],
      ["save", "device-storage", { mode: "manage" }],
      ["storage", "device-storage", { mode: "manage" }],
      ["font size", "text-size", { mode: "manage" }],
      ["Pact Magic", "sheet-actions", { mode: "live", tab: "actors" }],
      ["character export", "sheet-export", { mode: "live", tab: "actors" }],
      ["probability", "odds", { mode: "live", tab: "chat" }],
      ["cards", "cards", { mode: "live", tab: "chat" }],
      ["loot", "tables", { mode: "live", tab: "chat" }],
    ] as const) {
      const command = filterPaletteCommands(commands, query)[0]!;
      expect(command.id, query).toBe("tool:" + target);
      expect(command.navigates).toBe(true);
      expect(command.formula).toBeUndefined();
      command.open!();
      expect(input.open).toHaveBeenLastCalledWith(target, destination);
    }
    expect(JSON.stringify(commands)).not.toMatch(/The Witness|Hidden|Wren|Oracle/);
  });

  it("leaves unavailable tools and stale pins out even with a previously selected campaign or active character", () => {
    const input = setup();
    for (const seat of [undefined, { ...player, active: false }, { ...player, userId: "someone-else" }]) {
      expect(ids({ ...input, seat })).toEqual([]);
    }
    for (const tool of ["dice-record", "party-rolls", "table-display", "weather", "photo-map", "trace-map"]) {
      expect(ids(input)).not.toContain("tool:" + tool);
    }
    const restricted = paletteDestinations({
      ...input, actor: { ...actor, ownerUserId: "someone-else" }, seat: { ...player, permissions: ["actor.read", "chat.read"] },
      snapshot: { ...input.snapshot, cardDecks: [{ ...deck, viewerUserId: "someone-else" }, { ...deck, visibility: "gm_only" }] },
    });
    const pins = ["tool:cards", "tool:tables", "tool:my-notes", "tool:sheet-actions", "tool:sheet-export", "tool:odds"];
    expect(paletteResults(restricted, "", "Tools", pins).some((item) => pins.includes(item.id))).toBe(false);
    expect(ids({ ...input, actor: { ...actor, campaignId: "different" } })).not.toContain("tool:sheet-actions");
    expect(ids({ ...input, actor: { ...actor, type: "monster" } })).not.toContain("tool:sheet-export");
  });

  it("opens the read-only player view by name or intent without changing workspaces", () => {
    const input = { ...setup(), seat: gm, openPlayerPreview: vi.fn(), scene: { ...scene, active: true } };
    const commands = paletteDestinations(input);
    for (const query of ["view as player", "preview player view", "player preview", "vision", "what can players see"]) {
      expect(filterPaletteCommands(commands, query)[0]?.id).toBe("tool:player-preview");
    }
    filterPaletteCommands(commands, "player preview")[0]!.open!();
    expect(input.openPlayerPreview).toHaveBeenCalledOnce();
    expect(input.open).not.toHaveBeenCalled();
    const delegated = { ...gm, permissions: gm.permissions.filter((grant) => grant !== "scene.update") };
    expect(ids({ ...input, seat: delegated, scene: { ...input.scene, permissions: { [userId]: ["scene.update"] } } })).toContain("tool:player-preview");
    for (const denied of [
      { canPreview: false }, { seat: player }, { seat: delegated }, { openPlayerPreview: undefined },
      { seat: { ...gm, permissions: gm.permissions.filter((grant) => grant !== "actor.readPrivate") } },
      { seat: { ...gm, permissions: gm.permissions.filter((grant) => grant !== "campaign.update") } },
      { scene: undefined }, { scene: { ...input.scene, active: false } }, { scene: { ...input.scene, campaignId: "other" } },
    ]) expect(ids({ ...input, ...denied })).not.toContain("tool:player-preview");
  });

  it("also finds the live player view by its translated name and purpose", async () => {
    await loadLocale("es");
    try {
      const commands = paletteDestinations({ ...setup(), seat: gm, openPlayerPreview: vi.fn(), scene: { ...scene, active: true } });
      for (const query of ["Ver como jugador", "vista de jugador", "qué ven los jugadores"]) {
        expect(filterPaletteCommands(commands, query)[0]?.id).toBe("tool:player-preview");
      }
    } finally {
      await loadLocale("en");
    }
  });

  it("opens the correct workspace and respects the same image and edit checks as the map tools", () => {
    const input = { ...setup(), mode: "prep" as const, seat: gm };
    const commands = paletteDestinations(input);
    for (const [query, target, mode] of [
      ["party checks", "party-rolls", "live"], ["TV", "table-display", "prep"], ["weather", "weather", "prep"],
      ["trace map", "trace-map", "prep"], ["straighten", "photo-map", "prep"], ["probability", "odds", "live"],
      ["fairness", "dice-record", "live"],
    ] as const) {
      const command = filterPaletteCommands(commands, query)[0]!;
      command.open!();
      expect(input.open).toHaveBeenLastCalledWith(target, expect.objectContaining({ mode }));
    }
    expect(ids({ ...input, map: { ...map, mimeType: "video/webm" } })).not.toContain("tool:trace-map");
    expect(ids({ ...input, map: { ...map, campaignId: "other" } })).not.toContain("tool:trace-map");
    expect(ids({ ...input, editing: true })).not.toContain("tool:photo-map");
    expect(ids({ ...input, editing: true })).not.toContain("tool:trace-map");
  });

  it("offers only the player's own party checks and omits a private threshold from their roster", () => {
    const input = setup();
    const mine = { actorId: actor.id, actorName: actor.name, userId };
    input.snapshot.partyRollRequests = [{
      ...timestamps, id: "request", campaignId, rollId: "perception", label: "Perception", instruction: "Listen for traps",
      recipients: [mine, { ...mine, userId: "someone-else" }, { ...mine, actorId: "lost" }],
      challenge: { dc: 17, rule: "all", audience: "gm_only" },
    }];
    expect(ids(input)).toContain("tool:party-rolls");
    expect(partyRollsForSeat(input.snapshot, player, false, true)).toMatchObject([{ recipients: [mine], challenge: undefined }]);
    expect(JSON.stringify(paletteDestinations(input))).not.toContain("Listen for traps");
    input.snapshot.actors = [{ ...actor, ownerUserId: "new-owner" }];
    expect(ids(input)).not.toContain("tool:party-rolls");
  });
});
