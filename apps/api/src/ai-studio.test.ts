import type { AiProvider, AiProviderRequest } from "@open-tabletop/ai-core";
import { createTimestamped, type Encounter, type MapAsset, type Proposal, type Scene, type Token } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAiModelChoices } from "./ai-providers.js";
import { buildApp, type ImageAssetGenerator } from "./app.js";
import { type AssetStorage, assetStorageKey } from "./asset-storage.js";
import { receiptBody } from "./receipt-body.js";
import { MemoryStateStore } from "./store.js";

const modelKeys = ["OTTE_AGENT_MODEL", "OTTE_CODEX_MODEL", "OTTE_CODEX_SOUND_MCP_SERVER"] as const;
const original = Object.fromEntries(modelKeys.map((key) => [key, process.env[key]]));
beforeEach(() => { for (const key of modelKeys) delete process.env[key]; });
afterEach(() => {
  for (const key of modelKeys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function table(output = "", painted: Promise<void> = Promise.resolve(), thinking: () => void = () => undefined) {
  const store = new MemoryStateStore();
  const requests: AiProviderRequest[] = [];
  const files = new Set<string>();
  const bodies = new Map<string, Buffer>();
  const aiProvider: AiProvider = {
    id: "studio-test", label: "Studio test",
    async *stream(input) { requests.push(input); thinking(); yield { type: "message.completed", content: output }; },
    listModels: async () => [
      { id: "flagship", name: "Flagship", description: "Most capable.", isDefault: true },
      { id: "quick", name: "Quick", description: "Faster.", isDefault: false },
    ],
  };
  const imageAssetGenerator: ImageAssetGenerator = {
    id: "studio-images", label: "Studio images",
    async generate(input) { await painted; return { body: png, mimeType: "image/png", provider: "studio-images", sourcePrompt: input.prompt }; },
  };
  const assetStorage = {
    provider: "local", async put(asset: MapAsset, data: Buffer) { files.add(asset.id); bodies.set(asset.id, data); return { provider: "local", key: assetStorageKey(asset) }; },
    async read(asset: MapAsset) { return bodies.get(asset.id); }, async delete(asset: { id: string }) { files.delete(asset.id); bodies.delete(asset.id); }, async list() { return []; },
  } as unknown as AssetStorage;
  const campaign = () => store.state.campaigns.find((item) => item.id === "camp_demo")!;
  let key = 0;
  const app = buildApp({ store, aiProvider, imageAssetGenerator, assetStorage });
  const send = async (method: "GET" | "POST" | "PATCH", path: string, body: object = {}, user = "usr_demo_gm", idempotencyKey?: string) => (await app).inject({
    method, url: `/api/v1/${path}`, headers: { "x-user-id": user, "idempotency-key": idempotencyKey ?? `studio-${++key}` },
    ...(method === "GET" ? {} : path.startsWith("assets/") ? { payload: body } : { payload: { expectedUpdatedAt: (store.state.proposals.find((item) => path.includes(item.id)) ?? campaign()).updatedAt, ...body } }),
  });
  return { app, store, requests, files, campaign, send, close: async () => (await app).close() };
}

const design = (change: object = {}) => JSON.stringify({
  name: "Bridge of Bones", summary: "Raiders hold the bridge.", difficulty: "hard", sceneName: "The Bridge", objectives: ["Cross"], complications: [],
  monsters: [{ id: "goblin-warrior", count: 3 }, { id: "ogre", count: 1 }, { id: "made-up-beast", count: 9 }], mapPrompt: "A stone bridge over a chasm", ...change,
});

interface DesignResult { proposal: Proposal; encounter: Encounter; scene: Scene; design: { mapPrompt: string }; plan: { difficulty: string } }

function drafted(result: DesignResult) {
  const data = (entity: string) => result.proposal.changesJson.filter((change) => change.entity === entity).map((change) => change.data);
  return { scenes: data("scene"), actors: data("actor"), tokens: data("token") as unknown as Token[], assets: data("asset") };
}

const audioPath = "campaigns/camp_demo/ai/generate-audio-asset";
const chime = JSON.stringify({ layers: [{ source: "metal", frequency: 740, decay: 7 }, { source: "impact", duration: .07 }] });

describe("compact Studio completion receipts", () => {
  it.each(["memory/extract", "encounter-design", "session-recap", "generate-audio-asset"])("confirms %s without caching oversized provider output or credentials", async action => {
    const sensitive = "https://example.invalid/demo?signature=not-a-real-secret";
    const output = action === "encounter-design" ? design({ extra: "x".repeat(530_000) }) :
      action === "generate-audio-asset" ? chime : "Notes " + sensitive;
    const { app, requests, campaign, store, close } = table(output);
    const payload = {
      expectedUpdatedAt: campaign().updatedAt, approvalMode: "manual",
      ...(action === "memory/extract" ? { sourceText: "The bridge fell" } : action === "session-recap" ?
        { manualNotes: "We crossed the bridge." } : action === "generate-audio-asset" ?
        { name: sensitive, prompt: "A small chime", durationSeconds: 1 } : { prompt: "A bridge" }),
    };
    const key = "compact-" + action.replace("/", "-");
    const post = async (headers: Record<string, string>) => (await app).inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/ai/" + action,
      headers: { "x-user-id": "usr_demo_gm", "idempotency-key": key, ...headers }, payload,
    });
    try {
      const started = await post({ prefer: "respond-async" });
      expect([200, 202], started.body.slice(0, 200)).toContain(started.statusCode);
      const receipt = () => store.state.idempotencyRecords.find(row => row.key === key);
      await vi.waitFor(() => expect(receipt()?.statusCode).toBe(200), { timeout: 4000 });
      const saved = receiptBody(receipt()!);
      expect(saved.length).toBeLessThan(80_000);
      expect(saved).not.toContain("not-a-real-secret");
      store.restoreDurableState();
      const replay = await post({ "x-otte-replay-only": "1" });
      expect(replay.statusCode).toBe(200);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toMatchObject({ receiptKind: "studio_summary", status: "completed" });
      if (action === "encounter-design") {
        expect(replay.json().design).toMatchObject({ mapPrompt: "A stone bridge over a chasm", objectives: ["Cross"] });
        expect(replay.json().design.monsters.length).toBeGreaterThan(0);
        expect(replay.json().scene.id).toBeTruthy();
      }
      if (action === "generate-audio-asset") expect(replay.json()).toMatchObject({ proposalStatus: "pending", assetId: expect.any(String) });
      else if (action === "memory/extract") expect(replay.json().memory.id).toBeTruthy();
      else expect(replay.json().proposal).toMatchObject({ id: expect.any(String), status: "pending" });
      expect((await post({})).json()).toEqual(replay.json());
      expect((await post({ "x-otte-replay-only": "1", "x-user-id": "usr_demo_player" })).statusCode).toBe(403);
      expect(requests).toHaveLength(1);
    } finally { await close(); }
  });
});

describe("AI Studio sound", () => {
  it("uses the campaign model without sharing private context, auto-applies once and never plays a track", async () => {
    const { store, campaign, requests, files, send, close } = table(chime);
    try {
      campaign().aiModel = "gpt-6.3-astra";
      const body = { prompt: "Ring once", name: "Watch bell", durationSeconds: 1.5, approvalMode: "auto", expectedUpdatedAt: campaign().updatedAt };
      const before = structuredClone(store.state.audioTracks);
      const first = await send("POST", audioPath, body, "usr_demo_gm", "studio-chime");
      expect(first.statusCode, first.body).toBe(200);
      const result = first.json();
      expect(result).toMatchObject({ provider: "synth", proposalStatus: "applied", changeCount: 1 });
      expect((await send("POST", audioPath, body, "usr_demo_gm", "studio-chime")).json()).toEqual(result);
      expect(files.size).toBe(1);
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        surface: "audio_design", preferredModel: "gpt-6.3-astra", tools: [],
        context: { campaignId: "camp_demo", publicSummary: "", gmSecrets: [], memory: [] },
      });
      expect(requests[0]?.messages.map((row) => row.content)).toEqual([expect.stringContaining("Ring once")]);
      expect(store.state.assets.find((asset) => asset.id === result.assetId)).toMatchObject({
        name: "Watch bell", mimeType: "audio/wav", sizeBytes: 44 + 24_000 * 4 * 1.5, folder: "audio/generated",
        tags: expect.arrayContaining(["generated", "audio", "sfx", "synth"]),
      });
      expect(store.state.audioTracks).toEqual(before);
      expect((await send("POST", `assets/${result.assetId}/delivery-url`, {}, "usr_demo_player")).statusCode).toBe(404);
      const undo = await send("POST", `proposals/${result.proposalId}/revert`);
      expect(undo.statusCode, undo.body).toBe(200);
      expect(store.state.assets.some((asset) => asset.id === result.assetId)).toBe(false);
    } finally { await close(); }
  });

  it("keeps a loop private until approved and invalidates its signed preview on rejection", async () => {
    const { store, files, send, close } = table(chime);
    try {
      const access = await send("POST", audioPath, { prompt: "Heavy rain", kind: "ambient" });
      expect(access.statusCode, access.body).toBe(200);
      const { assetId, proposalId, proposalStatus } = access.json();
      expect(proposalStatus).toBe("pending");
      expect(store.state.assets.some((asset) => asset.id === assetId)).toBe(false);
      const link = await send("POST", `assets/${assetId}/delivery-url`);
      expect(link.statusCode, link.body).toBe(200);
      const url = new URL(link.json().url, "http://table");
      const path = url.pathname.replace("/api/v1/", "") + url.search;
      const preview = await send("GET", path, {}, "nobody");
      expect(preview.statusCode).toBe(200);
      expect(preview.headers["content-type"]).toMatch(/^audio\/wav/);
      expect(preview.rawPayload.length).toBe(44 + 24_000 * 4 * 12);
      expect((await send("GET", `assets/${assetId}/blob`)).statusCode).toBe(404);
      expect((await send("POST", `assets/${assetId}/delivery-url`, {}, "usr_demo_player")).statusCode).toBe(404);
      expect((await send("POST", `proposals/${proposalId}/reject`)).statusCode).toBe(200);
      expect(files.has(assetId)).toBe(false);
      expect((await send("GET", path, {}, "nobody")).statusCode).toBe(404);
    } finally { await close(); }
  });

  it("requires permission, rejects invalid options and never fails over to another provider", async () => {
    const { requests, files, send, close, store } = table(chime);
    try {
      const input = { prompt: "An iron bell", approvalMode: "auto" };
      expect((await send("POST", audioPath, input, "usr_demo_player")).statusCode).toBe(403);
      for (const invalid of [{ prompt: "   " }, { durationSeconds: 35 }, { renderer: "anything" }, { kind: "speech" }]) {
        const result = await send("POST", audioPath, { ...input, ...invalid });
        expect(result.statusCode, result.body).toBe(400);
      }
      expect((await send("GET", "campaigns/camp_demo/ai/models")).json().audio).toEqual({ codexSound: false });
      expect((await send("POST", audioPath, { ...input, renderer: "codex-sound" })).statusCode).toBe(502);
      expect(requests).toHaveLength(0);
      expect(files.size).toBe(0);
      store.state.permissionGrants.push(createTimestamped("grant", {
        campaignId: "camp_demo", subjectType: "user" as const, subjectId: "usr_demo_player",
        permissions: ["ai.use" as const, "ai.proposeChanges" as const, "scene.create" as const],
      }));
      const manual = await send("POST", audioPath, input, "usr_demo_player");
      expect(manual.statusCode, manual.body).toBe(200);
      expect(manual.json().proposalStatus).toBe("pending");
    } finally { await close(); }
  });
});

describe("AI Studio", () => {
  it("shares the provider catalog across campaigns, retries a failed read and refreshes after a minute", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
    try {
      const listModels = vi.fn(async () => [
        { id: "flagship", name: "Flagship", description: "Default", isDefault: true },
        { id: "quick", name: "Quick", description: "Faster", isDefault: false },
      ]).mockRejectedValueOnce(new Error("Unavailable"));
      const choices = createAiModelChoices({
        id: "catalog-test", label: "Catalog", listModels, async *stream() { throw new Error("Unexpected generation"); },
      });
      await expect(choices({})).rejects.toThrow("Unavailable");
      const reads = await Promise.all([choices({ aiModel: "quick" }), choices({})]);
      expect(reads.map(result => result.activeModel)).toEqual(["quick", "flagship"]);
      clock.mockReturnValue(60_999);
      await choices({});
      expect(listModels).toHaveBeenCalledTimes(2);
      clock.mockReturnValue(61_000);
      await choices({});
      expect(listModels).toHaveBeenCalledTimes(3);
    } finally { clock.mockRestore(); }
  });

  it("follows the provider's flagship until a campaign picks another model", async () => {
    const { store, requests, campaign, send, close } = table(design());
    try {
      expect((await send("GET", "campaigns/camp_demo/ai/models")).json()).toMatchObject({ selectedModel: null, activeModel: "flagship", models: [{ id: "flagship" }, { id: "quick" }] });
      expect((await send("PATCH", "campaigns/camp_demo", { aiModel: "quick" }, "usr_demo_player")).statusCode).toBe(403);
      expect((await send("PATCH", "campaigns/camp_demo", { aiModel: "x".repeat(101) })).statusCode).toBe(400);
      expect((await send("PATCH", "campaigns/camp_demo", { aiModel: "quick" })).json()).toMatchObject({ aiModel: "quick" });
      expect((await send("GET", "campaigns/camp_demo/ai/models")).json()).toMatchObject({ selectedModel: "quick", activeModel: "quick" });
      await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" });
      expect(requests.at(-1)).toMatchObject({ preferredModel: "quick" });
      expect(requests.at(-1)!.model).toBeUndefined();

      campaign().aiModel = "retired";
      expect((await send("GET", "campaigns/camp_demo/ai/models")).json()).toMatchObject({ selectedModel: "retired", activeModel: "flagship" });
      expect((await send("PATCH", "campaigns/camp_demo", { aiModel: null })).json().aiModel).toBeUndefined();
      process.env.OTTE_CODEX_MODEL = "operator";
      expect((await send("GET", "campaigns/camp_demo/ai/models")).json()).toMatchObject({ selectedModel: null, activeModel: "operator" });
      await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" });
      expect(requests.at(-1)!.model).toBe("operator");
      store.state.members = store.state.members.filter((member) => member.userId !== "usr_demo_player");
      expect((await send("GET", "campaigns/camp_demo/ai/models", {}, "usr_demo_player")).statusCode).toBe(403);
    } finally { await close(); }
  });

  it("drafts a scene with real stat blocks, placed enemies and the party", async () => {
    const { store, requests, send, close } = table(design());
    try {
      const response = await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", difficulty: "deadly", partyActorIds: ["act_valen"] });
      expect(response.statusCode, response.body).toBe(200);
      const result = response.json() as DesignResult;
      expect(requests[0]!.messages[0]!.content).toContain("goblin-warrior|Goblin Warrior|1/4|50");
      expect(result.encounter).toMatchObject({ systemId: "dnd-5e-srd", threats: [{ id: "goblin-warrior", count: 3 }, { id: "ogre", count: 1 }], partyActorIds: ["act_valen"] });
      expect(result.plan.difficulty).toBeTruthy();
      expect(result.design.mapPrompt).toBe("A stone bridge over a chasm");
      const { actors, tokens } = drafted(result);
      expect(actors.map((actor) => actor.name)).toEqual(["Ogre", "Goblin Warrior 1", "Goblin Warrior 2", "Goblin Warrior 3"]);
      expect(actors[0]).toMatchObject({ type: "monster", data: { armorClass: 11, monster: { threatId: "ogre", statBlock: { size: "Large" } } } });
      expect(tokens.filter((token) => token.disposition === "hostile").map((token) => token.id)).toEqual(result.encounter.tokenIds);
      expect(tokens.find((token) => token.name === "Ogre")).toMatchObject({ width: 100, height: 100 });
      expect(tokens.find((token) => token.actorId === "act_valen")).toMatchObject({ disposition: "friendly" });
      for (const [index, token] of tokens.entries()) {
        expect(token.x >= 0 && token.y >= 0 && token.x + token.width <= result.scene.width && token.y + token.height <= result.scene.height).toBe(true);
        expect(token.x % 50 + token.y % 50).toBe(0);
        for (const other of tokens.slice(index + 1)) {
          expect(token.x < other.x + other.width && other.x < token.x + token.width && token.y < other.y + other.height && other.y < token.y + token.height).toBe(false);
        }
      }
      expect(store.state.scenes.some((scene) => scene.id === result.scene.id)).toBe(false);

      expect((await send("POST", `proposals/${result.proposal.id}/approve`)).statusCode).toBe(200);
      const applied = await send("POST", `proposals/${result.proposal.id}/apply`);
      expect(applied.statusCode, applied.body).toBe(200);
      expect(store.state.tokens.filter((token) => token.sceneId === result.scene.id)).toHaveLength(5);
      const reverted = await send("POST", `proposals/${result.proposal.id}/revert`);
      expect(reverted.statusCode, reverted.body).toBe(200);
      expect(store.state.tokens.some((token) => token.sceneId === result.scene.id)).toBe(false);
      expect(store.state.actors.some((actor) => actor.name === "Ogre")).toBe(false);
    } finally { await close(); }
  });

  it("tells the model only about characters its context may include", async () => {
    const { store, requests, campaign, send, close } = table(design());
    try {
      store.state.actors.find((actor) => actor.id === "act_valen")!.data.level = 17;
      const ask = async (partyActorIds?: string[]) => {
        const response = await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", ...(partyActorIds ? { partyActorIds } : {}) });
        expect(response.statusCode, response.body).toBe(200);
        return { result: response.json() as DesignResult, prompt: requests.at(-1)!.messages[0]!.content };
      };
      expect((await ask(["act_valen"])).prompt).toContain("1 characters, levels 17");
      campaign().aiPolicy = { enabled: true, status: "enabled", contextScopes: ["public"], providerTransmissionDisclosure: "Public only.", retentionDays: 30, revision: 1 };
      for (const partyActorIds of [undefined, ["act_valen"]]) {
        const { prompt } = await ask(partyActorIds);
        expect(prompt).toContain("Party: unknown");
        expect(prompt).not.toMatch(/levels .*17/);
      }
      expect(drafted((await ask(["act_valen"])).result).tokens.some((token) => token.actorId === "act_valen")).toBe(true);
    } finally { await close(); }
  });

  it("leaves out a character that lost its approval or was removed while the model worked", async () => {
    let change = () => {};
    const { store, campaign, send, close } = table(design(), undefined, () => change());
    try {
      const placed = async () => {
        const response = await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", partyActorIds: ["act_valen"] });
        expect(response.statusCode, response.body).toBe(200);
        return drafted(response.json()).tokens.some((token) => token.actorId === "act_valen");
      };
      expect(await placed()).toBe(true);
      change = () => { campaign().characterReviewPolicy = { mode: "required" } as never; };
      expect(await placed()).toBe(false);
      campaign().characterReviewPolicy = undefined;
      change = () => { store.state.actors = store.state.actors.filter((actor) => actor.id !== "act_valen"); };
      expect(await placed()).toBe(false);
    } finally { await close(); }
  });

  it("stays quick when a caller asks for an enormous scene", async () => {
    const { send, close } = table(design({ monsters: [{ id: "goblin-warrior", count: 24 }] }));
    try {
      const started = Date.now();
      const response = await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", difficulty: "deadly", sceneWidth: 1e12, sceneHeight: 1e12, gridSize: 0.001 });
      expect(response.statusCode, response.body).toBe(200);
      const result = response.json() as DesignResult;
      expect(result.scene).toMatchObject({ width: 10_000, height: 10_000, gridSize: 10 });
      expect(drafted(result).tokens).toHaveLength(24);
      expect(Date.now() - started).toBeLessThan(5_000);

      const cramped = await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", difficulty: "deadly", sceneWidth: 100, sceneHeight: 100, gridSize: 200 });
      expect(cramped.statusCode).toBe(400);
      expect(cramped.json().message).toBe("gridSize must not be larger than the scene");
      // One cell cannot hold two dozen goblins, so the scene grows until everyone it reports is on it.
      const tight = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", difficulty: "deadly", sceneWidth: 200, sceneHeight: 200, gridSize: 200 })).json() as DesignResult;
      const { tokens } = drafted(tight);
      expect(tokens).toHaveLength(24);
      expect(new Set(tokens.map((token) => `${token.x},${token.y}`)).size).toBe(24);
      expect(tokens.every((token) => Number(token.x) + 200 <= tight.scene.width && Number(token.y) + 200 <= tight.scene.height)).toBe(true);
      expect(tight.scene.width * tight.scene.height).toBeLessThanOrEqual(200 * 200 * 64);
    } finally { await close(); }
  });

  it("picks fitting monsters itself when the model names none", async () => {
    const { send, close } = table(design({ monsters: [{ id: "nonsense" }] }));
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "Skeletons rise in the crypt", difficulty: "easy" })).json() as DesignResult;
      expect(result.encounter.threats).toEqual([expect.objectContaining({ id: expect.stringContaining("skeleton") })]);
      expect(drafted(result).tokens.length).toBeGreaterThan(0);
    } finally { await close(); }
  });

  it("keeps a waiting draft usable in a restored backup and in a copy", async () => {
    const { store, send, close } = table(design());
    try {
      const { proposal, scene } = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const archive = (await send("GET", "campaigns/camp_demo/export")).json();
      const restored = await send("POST", "import/campaign", { archive });
      expect(restored.statusCode, restored.body).toBe(200);
      const copied = await send("POST", "import/campaign", { archive, regenerateIds: true });
      expect(copied.statusCode, copied.body).toBe(200);

      const copy = store.state.proposals.find((item) => item.title === proposal.title && item.campaignId !== "camp_demo")!;
      const copiedScene = copy.changesJson.find((change) => change.entity === "scene")!.data;
      expect(copiedScene.id).not.toBe(scene.id);
      for (const id of [proposal.id, copy.id]) {
        for (const action of ["approve", "apply"]) {
          const response = await send("POST", `proposals/${id}/${action}`);
          expect(response.statusCode, response.body).toBe(200);
        }
      }
      expect(store.state.tokens.filter((token) => token.sceneId === copiedScene.id).length)
        .toBe(store.state.tokens.filter((token) => token.sceneId === scene.id).length);
      expect(store.state.tokens.some((token) => token.sceneId === copiedScene.id)).toBe(true);

      // A token on a scene that neither the campaign nor the draft has is still refused.
      archive.data.proposals.find((item: Proposal) => item.id === proposal.id).changesJson.find((change: { entity: string }) => change.entity === "token").data.sceneId = "scn_nowhere";
      const broken = await send("POST", "import/campaign", { archive });
      expect(broken.statusCode).toBe(400);
      expect(broken.json().message).toContain("references missing scenes record scn_nowhere");
    } finally { await close(); }
  });

  it("applies the draft at once in auto mode, only for people who may apply AI changes", async () => {
    const { store, send, close } = table(design());
    try {
      const auto = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", approvalMode: "auto" })).json() as DesignResult & { memory: { status: string } };
      expect(auto.proposal.status).toBe("applied");
      expect(auto.memory.status).toBe("approved");
      expect(store.state.scenes.some((scene) => scene.id === auto.scene.id)).toBe(true);
      const map = await send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: auto.design.mapPrompt, proposalId: auto.proposal.id, approvalMode: "auto" });
      expect(map.statusCode, map.body).toBe(200);
      expect(map.json()).toMatchObject({ proposalStatus: "applied", sceneId: auto.scene.id });
      expect(store.state.scenes.find((scene) => scene.id === auto.scene.id)!.backgroundAssetId).toBe(map.json().assetId);
      // The map was applied on its own, so taking the encounter back means taking the map back first.
      for (const proposalId of [map.json().proposalId, auto.proposal.id]) {
        const reverted = await send("POST", `proposals/${proposalId}/revert`);
        expect(reverted.statusCode, reverted.body).toBe(200);
      }
      expect(store.state.scenes.some((scene) => scene.id === auto.scene.id)).toBe(false);

      store.state.permissionGrants.push(createTimestamped("grant", {
        campaignId: "camp_demo", subjectType: "user" as const, subjectId: "usr_demo_player",
        permissions: ["ai.use" as const, "ai.proposeChanges" as const, "combat.manage" as const, "scene.create" as const, "actor.create" as const, "token.create" as const],
      }));
      const manual = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", approvalMode: "auto" }, "usr_demo_player")).json() as DesignResult;
      expect(manual.proposal.status).toBe("pending");
    } finally { await close(); }
  });

  it("paints the map into the draft that is still waiting for review", async () => {
    const { store, files, send, close } = table(design());
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const map = await send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: result.design.mapPrompt, proposalId: result.proposal.id });
      expect(map.statusCode, map.body).toBe(200);
      expect(map.json()).toMatchObject({ proposalId: result.proposal.id, proposalStatus: "pending", sceneId: result.scene.id });
      expect(store.state.proposals).toHaveLength(1);
      expect(files).toEqual(new Set([map.json().assetId]));
      const { scenes, assets } = drafted({ ...result, proposal: store.state.proposals[0]! });
      expect(assets).toHaveLength(1);
      expect(scenes[0]).toMatchObject({ backgroundAssetId: map.json().assetId, metadata: { source: "ai_encounter_design" } });
      await send("POST", `proposals/${result.proposal.id}/approve`);
      const applied = await send("POST", `proposals/${result.proposal.id}/apply`);
      expect(applied.statusCode, applied.body).toBe(200);
      expect(store.state.scenes.find((scene) => scene.id === result.scene.id)!.backgroundAssetId).toBe(map.json().assetId);
      expect((await send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: "A bridge", proposalId: "prop_missing" })).statusCode).toBe(404);
    } finally { await close(); }
  });

  it("paints a drafted monster from its stat block, with the request AI Studio sends", async () => {
    const { store, send, close } = table(design());
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge", difficulty: "deadly" })).json() as DesignResult;
      const body = { name: "Goblin token", proposalId: result.proposal.id, threatId: "goblin-warrior", size: "1024x1024", quality: "medium", outputFormat: "png", approvalMode: "manual" };
      const art = await send("POST", "campaigns/camp_demo/ai/generate-token-asset", body);
      expect(art.statusCode, art.body).toBe(200);
      expect(art.json()).toMatchObject({ proposalId: result.proposal.id, proposalStatus: "pending", threatId: "goblin-warrior" });
      const { actors, tokens } = drafted({ ...result, proposal: store.state.proposals[0]! });
      const goblins = actors.filter((actor) => String(actor.name).startsWith("Goblin"));
      expect(goblins).toHaveLength(3);
      for (const goblin of goblins) {
        expect(goblin.imageAssetId).toBe(art.json().assetId);
        expect(tokens.find((token) => token.actorId === goblin.id)!.imageAssetId).toBe(art.json().assetId);
      }
      expect(actors.find((actor) => actor.name === "Ogre")!.imageAssetId).toBeUndefined();
      // Without a stat block to paint, somebody has to say what the picture shows.
      const vague = await send("POST", "campaigns/camp_demo/ai/generate-token-asset", { name: "Token" });
      expect(vague.statusCode).toBe(400);
      expect(vague.json().message).toBe("Prompt is required.");
    } finally { await close(); }
  });

  it("shows a drafted map to its reviewer, and only the file that belongs to it", async () => {
    const { store, send, close } = table(design());
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const { assetId } = (await send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: "A bridge", proposalId: result.proposal.id })).json() as { assetId: string };
      const link = await send("POST", `assets/${assetId}/delivery-url`);
      expect(link.statusCode, link.body).toBe(200);
      const path = new URL(link.json().url, "http://table").pathname + new URL(link.json().url, "http://table").search;
      const image = await send("GET", path.replace("/api/v1/", ""), {}, "nobody");
      expect(image.statusCode).toBe(200);
      expect(image.rawPayload.equals(png)).toBe(true);
      expect((await send("GET", `assets/${assetId}/blob`)).statusCode).toBe(404);
      expect((await send("POST", `assets/${assetId}/delivery-url`, {}, "usr_demo_player")).statusCode).toBe(404);

      const forged = store.state.proposals[0]!.changesJson.find((change) => change.entity === "asset")!.data as unknown as MapAsset;
      forged.storage = { provider: "local", key: "camp_other/secret.png" };
      expect((await send("POST", `assets/${assetId}/delivery-url`)).statusCode).toBe(404);
      expect((await send("GET", path.replace("/api/v1/", ""), {}, "nobody")).statusCode).toBe(404);
    } finally { await close(); }
  });

  it("applies the encounter and its map as one change", async () => {
    const { store, send, close } = table(design());
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const map = (await send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: "A bridge", proposalId: result.proposal.id, approvalMode: "auto" })).json();
      expect(map).toMatchObject({ proposalId: result.proposal.id, proposalStatus: "applied" });
      expect(store.state.scenes.find((scene) => scene.id === result.scene.id)).toMatchObject({ backgroundAssetId: map.assetId });
      expect((await send("POST", `proposals/${result.proposal.id}/revert`)).statusCode).toBe(200);
      expect(store.state.scenes.some((scene) => scene.id === result.scene.id)).toBe(false);
    } finally { await close(); }
  });

  it("still delivers the map when the draft is applied while it is being painted", async () => {
    let finish!: () => void;
    const { store, send, close } = table(design(), new Promise((resolve) => { finish = resolve; }));
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const painting = send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: "A bridge", proposalId: result.proposal.id });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await send("POST", `proposals/${result.proposal.id}/approve`);
      await send("POST", `proposals/${result.proposal.id}/apply`);
      finish();
      const map = (await painting).json();
      expect(map).toMatchObject({ proposalStatus: "pending", sceneId: result.scene.id });
      expect(map.proposalId).not.toBe(result.proposal.id);
      expect(store.state.proposals.find((proposal) => proposal.id === map.proposalId)!.changesJson.map((change) => change.entity)).toEqual(["asset", "scene"]);
    } finally { finish(); await close(); }
  });

  it("keeps the map with its scene when the draft is approved but not applied yet", async () => {
    let finish!: () => void;
    const { store, send, close } = table(design(), new Promise((resolve) => { finish = resolve; }));
    try {
      const result = (await send("POST", "campaigns/camp_demo/ai/encounter-design", { prompt: "A bridge" })).json() as DesignResult;
      const painting = send("POST", "campaigns/camp_demo/ai/generate-map-asset", { prompt: "A bridge", proposalId: result.proposal.id });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await send("POST", `proposals/${result.proposal.id}/approve`);
      finish();
      const map = (await painting).json();
      expect(map).toMatchObject({ proposalStatus: "pending", sceneId: result.scene.id });
      await send("POST", `proposals/${map.proposalId}/approve`);
      const early = await send("POST", `proposals/${map.proposalId}/apply`);
      expect(early.statusCode, early.body).toBeGreaterThanOrEqual(400);
      expect((await send("POST", `proposals/${result.proposal.id}/apply`)).statusCode).toBe(200);
      const applied = await send("POST", `proposals/${map.proposalId}/apply`);
      expect(applied.statusCode, applied.body).toBe(200);
      expect(store.state.scenes.find((scene) => scene.id === result.scene.id)).toMatchObject({ backgroundAssetId: map.assetId, metadata: { source: "ai_encounter_design" } });
    } finally { finish(); await close(); }
  });
});
