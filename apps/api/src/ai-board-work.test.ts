import type { AiProvider, AiProviderEvent, AiProviderRequest } from "@open-tabletop/ai-core";
import type { MapAsset, Token } from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type ImageAssetGenerator } from "./app.js";
import { type AssetStorage, assetStorageKey } from "./asset-storage.js";
import { lookAtScene } from "./ai-encounter-tools.js";
import { groundUnder, savedMapReading } from "./map-reading.js";
import { MemoryStateStore } from "./store.js";

type Work = (execute: (name: string, input: object) => Promise<Record<string, unknown>>, request: AiProviderRequest) => Promise<string>;
const close: Array<() => Promise<void>> = [];
afterEach(async () => { while (close.length) await close.pop()!(); });

/** A river down the middle fifth of any map, with one row of bridge. */
function riverMap(prompt: string) {
  const [, columns, rows] = /divided into (\d+) columns .* and (\d+) rows/.exec(prompt)!.map(Number);
  const wet = (column: number) => column >= Math.floor(columns! * 0.4) && column < Math.ceil(columns! * 0.6);
  const middle = Math.floor(rows! / 2);
  return JSON.stringify({
    rows: Array.from({ length: rows! }, (_, row) => Array.from({ length: columns! }, (_, column) => wet(column) && row !== middle ? "~" : ".").join("")),
    party: { column: 3, row: middle }, enemies: { column: columns! - 4, row: middle },
  });
}

/** An agent whose turns do what the test says, looking at maps with working eyes. */
async function table(turns: Work[], options: { noPictures?: boolean } = {}) {
  const store = new MemoryStateStore();
  const map = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#446644" } }).png().toBuffer();
  const files = new Set<string>();
  const asked: AiProviderRequest[] = [];
  const painted: string[] = [];
  const aiProvider: AiProvider = {
    id: "worker", label: "Worker", executesToolsInTurn: true,
    async *stream(request): AsyncIterable<AiProviderEvent> {
      if (request.surface === "map_reading") {
        yield { type: "message.completed", content: riverMap(String(request.messages[0]!.content)) };
        return;
      }
      asked.push({ ...request, messages: [...request.messages] });
      const events: AiProviderEvent[] = [];
      const answer = await (turns[asked.length - 1] ?? (async () => "All set."))(async (toolName, input) => {
        const output = await request.executeTool!(toolName, input) as Record<string, unknown>;
        events.push({ type: "tool.started", toolName, input }, { type: "tool.completed", toolName, output });
        return output;
      }, request);
      yield* events;
      yield { type: "message.completed", content: answer };
    },
  };
  const imageAssetGenerator: ImageAssetGenerator = {
    id: "painter", label: "Painter",
    async generate(input) {
      painted.push(input.kind);
      if (options.noPictures) throw new Error("The painter is out");
      return { body: map, mimeType: "image/png", provider: "painter", sourcePrompt: input.prompt };
    },
  };
  const assetStorage = {
    provider: "local", async put(asset: MapAsset) { files.add(asset.id); return { provider: "local", key: assetStorageKey(asset) }; },
    async read(asset: MapAsset) { return files.has(asset.id) ? map : undefined; }, async delete(asset: { id: string }) { files.delete(asset.id); }, async list() { return []; },
  } as unknown as AssetStorage;
  const app = await buildApp({ store, aiProvider, imageAssetGenerator, assetStorage, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const before = new Set(store.state.scenes.map((scene) => scene.id));
  const ask = (prompt: string, approvalMode = "auto") => app.inject({
    method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads", headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "work-" + prompt },
    payload: { prompt, surface: "agent_panel", approvalMode, expectedUpdatedAt: store.state.campaigns.find((row) => row.id === "camp_demo")!.updatedAt },
  });
  /** The scene the agent made, and what is wrong with it. */
  function result() {
    const scene = store.state.scenes.find((row) => !before.has(row.id))!;
    const tokens = store.state.tokens.filter((token) => token.sceneId === scene?.id);
    const reading = scene && savedMapReading(scene);
    const art = (token: Token) => token.imageAssetId ?? store.state.actors.find((row) => row.id === token.actorId)?.imageAssetId;
    return {
      scene, tokens, reading, foes: tokens.filter((token) => token.disposition === "hostile"),
      withoutArt: tokens.filter((token) => token.disposition === "hostile" && !art(token)).map((token) => token.name),
      inTheRiver: reading ? tokens.filter((token) => groundUnder(scene, reading, token) !== "clear").map((token) => token.name) : ["nobody looked"],
    };
  }
  return { store, asked, painted, ask, result };
}

const bridge = { name: "Rope Bridge", summary: "Goblins wait at a rope bridge over a river.", monsters: [{ id: "goblin-warrior", count: 4 }, { id: "goblin-boss", count: 1 }], exactMonsters: true };

describe("scene inspection", () => {
  it("preserves the first actor picture lookup, token art priority, ordering and 99-token limit", async () => {
    const { state } = new MemoryStateStore();
    const scene = state.scenes.find((s) => s.campaignId === "camp_demo")!;
    const actor = state.actors[0]!;
    state.actors = [{ ...actor, imageAssetId: undefined }, { ...actor, imageAssetId: "later" }, { ...actor, id: "painted", imageAssetId: "first" }];
    state.tokens = Array.from({ length: 101 }, (_, index) => ({
      ...state.tokens[0]!, id: "token-" + index, sceneId: scene.id, actorId: index === 2 ? "painted" : actor.id,
      imageAssetId: index === 1 ? "token-art" : undefined,
    }));
    const unused = async (): Promise<never> => { throw new Error("No writes or AI tools during inspection"); };
    const result = await lookAtScene({
      campaignId: scene.campaignId, userId: "usr_demo_gm", state, permissions: [],
      createProposal: unused, generateImageAsset: unused, createMemory: unused, rollDice: unused, useActorAction: unused,
    }, scene);
    const tokens = result.tokens as Array<{ tokenId: string; hasArt: boolean }>;
    expect(tokens.map((token) => token.tokenId)).toEqual(state.tokens.slice(0, 99).map((row) => row.id));
    expect(tokens.slice(0, 4).map((token) => token.hasArt)).toEqual([false, true, true, false]);
  });
});

describe("an agent in automatic mode", () => {
  it("advertises proposal tools without telling the agent to wait for GM approval", async () => {
    const t = await table([]);
    expect((await t.ask("What can you do?")).statusCode).toBe(200);
    const tools = t.asked[0]!.tools;
    expect(tools.find((tool) => tool.name === "create_proposal")?.description).toContain("approval mode");
    expect(JSON.stringify(tools)).not.toMatch(/(?:for|will require) GM approval|(?:draft|create) a pending/i);
  });

  it("builds the whole rope bridge from one request: map, painted goblins, and nobody in the river", async () => {
    const t = await table([async (use) => { await use("draft_encounter", bridge); return "The bridge is ready."; }]);
    const response = await t.ask("Goblins at a rope bridge");
    expect(response.statusCode).toBe(200);
    const { scene, foes, tokens, withoutArt, inTheRiver, reading } = t.result();
    expect(scene.backgroundAssetId).toBeTruthy();
    expect(foes).toHaveLength(5);
    expect(tokens.length).toBeGreaterThan(5);
    expect({ withoutArt, inTheRiver }).toEqual({ withoutArt: [], inTheRiver: [] });
    // Four warriors share a portrait. The boss has another.
    expect(new Set(foes.map((token) => token.imageAssetId)).size).toBe(2);
    expect(t.painted.sort()).toEqual(["map", "token", "token"]);
    // The two sides start on their own banks.
    const middle = reading!.rows[0]!.indexOf("~") * scene.gridSize;
    expect(tokens.filter((token) => token.disposition === "friendly").every((token) => token.x < middle)).toBe(true);
    expect(foes.every((token) => token.x > middle)).toBe(true);
    // It saw the finished table once before the turn ended.
    expect(t.asked).toHaveLength(2);
    expect(t.asked[1]!.messages.at(-1)).toMatchObject({ role: "user", origin: "board_check", content: expect.stringContaining("you have not looked at the result"), parts: [{ type: "image_url", mimeType: "image/png" }] });
  });

  it("sends a lazy agent back for the art, the map and the people in the water", async () => {
    let sceneId = "";
    const lazy: Work = async (use) => {
      const scene = await use("draft_scene", { name: "Bridge", width: 1500, height: 1000, gridSize: 50 });
      sceneId = String(scene.sceneId);
      await use("draft_actor_token_roster", { title: "Goblins", sceneId, generateArt: false, actors: [0, 1].map((index) => ({ ref: "g" + index, name: "Goblin " + (index + 1), systemId: "dnd-5e-srd", type: "monster", token: { centerX: 725, centerY: 125 + index * 100, disposition: "hostile" } })) });
      return "Done!";
    };
    const t = await table([lazy, async (use, request) => {
      const told = String(request.messages.at(-1)!.content);
      expect(told).toContain("no art yet for Goblin 1");
      expect(told).toContain("no map has been painted");
      await use("generate_map_asset", { prompt: "A rope bridge", sceneId });
      for (const token of t.result().tokens) await use("generate_token_asset", { prompt: "A goblin", tokenId: token.id, reuseKey: "goblin" });
      return "Painted the map and the goblins.";
    }]);
    expect((await t.ask("Make a bridge")).statusCode).toBe(200);
    expect(t.result()).toMatchObject({ withoutArt: [], inTheRiver: [] });
    expect(t.asked.length).toBeLessThanOrEqual(3);
  });

  it("sends back a fight the party would lose, with numbers it can win", async () => {
    const outputs: Array<Record<string, unknown>> = [];
    const t = await table([async (use) => {
      outputs.push(await use("draft_encounter", { ...bridge, exactMonsters: false }));
      outputs.push(await use("draft_encounter", { ...bridge, exactMonsters: false, monsters: outputs[0]!.fairMonsters }));
      return "The bridge is ready.";
    }]);
    expect((await t.ask("Goblins at a rope bridge")).statusCode).toBe(200);
    expect(outputs[0]).toMatchObject({ error: "too_hard_for_party", monsters: bridge.monsters });
    expect(outputs[1]).toMatchObject({ proposalId: expect.any(String) });
    const foes = t.result().foes.length;
    expect(foes).toBeGreaterThan(0);
    expect(foes).toBeLessThan(5);
  });

  it("tries line-ups against the party without drafting anything", async () => {
    const outputs: Array<Record<string, unknown>> = [];
    const t = await table([async (use) => {
      for (const monsters of [[{ id: "goblin-warrior", count: 1 }], [{ id: "ogre", count: 4 }], [{ id: "ogre" }, { id: "jabberwock" }]]) outputs.push(await use("simulate_encounter", { monsters }));
      return "They would lose to four ogres.";
    }]);
    const before = structuredClone([t.store.state.actors, t.store.state.proposals, t.store.state.rolls]);
    expect((await t.ask("Could they beat four ogres?", "manual")).statusCode).toBe(200);
    expect(outputs[0]).toMatchObject({ monsters: [{ id: "goblin-warrior", count: 1 }], simulation: { fights: 300, winRate: expect.any(Number) } });
    expect(outputs[0]!.simulation).not.toHaveProperty("characters");
    expect(outputs[1]).toMatchObject({ verdict: "too_hard" });
    expect(outputs[2]).toMatchObject({ error: "unknown_monsters", unknown: ["jabberwock"] });
    expect([t.store.state.actors, t.store.state.proposals, t.store.state.rolls]).toEqual(before);
  });

  it("does not nag about art that cannot be painted, and says what is missing", async () => {
    let output: Record<string, unknown> = {};
    const t = await table([async (use) => { output = await use("draft_encounter", bridge); return "Built it."; }], { noPictures: true });
    expect((await t.ask("Goblins again")).statusCode).toBe(200);
    expect(output).toMatchObject({ mapPainted: false, missingArt: expect.arrayContaining(["Goblin Warrior"]) });
    expect(t.result().foes).toHaveLength(5);
    expect(t.asked.length).toBeLessThanOrEqual(3);
  });

  it("goes round no more than twice for an agent that ignores it", async () => {
    const t = await table([async (use) => { await use("draft_scene", { name: "Empty", width: 1000, height: 1000, gridSize: 50 }); return "Done."; }, async () => "Fine.", async () => "Fine.", async () => "Fine."]);
    expect((await t.ask("A scene")).statusCode).toBe(200);
    expect(t.asked.length).toBeLessThanOrEqual(3);
  });

  it("leaves a reviewed draft alone", async () => {
    const t = await table([async (use) => { await use("draft_encounter", bridge); return "Ready for review."; }]);
    expect((await t.ask("Review this", "manual")).statusCode).toBe(200);
    expect(t.result().scene).toBeUndefined();
    expect(t.asked).toHaveLength(1);
  });
});
