import type { AiProvider, AiProviderEvent } from "@open-tabletop/ai-core";
import { CodexAppServerWebSocketTransport } from "@open-tabletop/codex-app-server-provider";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPlayableWave } from "./ai-audio-provider.js";
import { renderSoundDesign } from "./ai-audio-render.js";
import { buildApp } from "./app.js";
import { type AssetStorage, assetStorageKey } from "./asset-storage.js";
import { MemoryStateStore } from "./store.js";

const design = (layers: object[]) => JSON.stringify({ layers });
const wind = design([{ source: "wind", frequency: 270, pan: .7 }, { source: "noise", frequency: 1300, pan: -.7 }]);

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("bounded audio renderer", () => {
  it("produces deterministic, non-silent, headroom-limited stereo WAV with a smooth loop join", async () => {
    const clip = await renderSoundDesign(wind, 1, true);
    expect(clip.equals(await renderSoundDesign(wind, 1, true))).toBe(true);
    expect(isPlayableWave(clip)).toBe(true);
    expect(clip.readUInt32LE(24)).toBe(24_000);
    expect(clip.readUInt16LE(22)).toBe(2);
    expect(clip.readUInt16LE(34)).toBe(16);
    expect(clip.readUInt32LE(40)).toBe(clip.length - 44);
    let peak = 0, stereo = 0, largestStep = 0;
    for (let i = 44; i < clip.length; i += 4) {
      peak = Math.max(peak, Math.abs(clip.readInt16LE(i)));
      stereo += Math.abs(clip.readInt16LE(i) - clip.readInt16LE(i + 2));
      if (i > 44) largestStep = Math.max(largestStep, Math.abs(clip.readInt16LE(i) - clip.readInt16LE(i - 4)));
    }
    expect(peak).toBeGreaterThan(1_000);
    expect(peak).toBeLessThan(27_000);
    expect(stereo).toBeGreaterThan(0);
    expect(Math.abs(clip.readInt16LE(44) - clip.readInt16LE(clip.length - 4))).toBeLessThanOrEqual(largestStep);
  });

  it.each(["tone", "metal", "impact", "drips", "crackle", "wind", "noise"])("shapes a one-shot %s without clicks at the ends", async (source) => {
    const clip = await renderSoundDesign(design([{ source, attack: .001, frequency: 650 }]), .5, false);
    expect(clip.length).toBe(48_044);
    expect(clip.readInt32LE(44)).toBe(0);
    expect(clip.readInt32LE(clip.length - 4)).toBe(0);
    expect(isPlayableWave(clip)).toBe(true);
    expect(isPlayableWave(clip.subarray(0, -4))).toBe(false);
  });

  it.each([
    ["external URL", "https://example.invalid/private.wav"],
    ["echoed example", `Example format ${wind}`],
    ["trailing prose", `${wind}\nThis is just an example.`],
    ["empty design", design([])],
    ["unknown source", design([{ source: "command" }])],
    ["start after the last frame", design([{ source: "metal", start: 1 }])],
    ["non-numeric pitch", design([{ source: "tone", frequency: "loud" }])],
    ["silent mix", design([{ source: "wind", gain: 0 }])],
    ["too many layers", design(Array(13).fill({ source: "tone" }))],
  ] as const)("rejects an invalid design (%s)", async (_name, answer) => {
    for (const loop of [false, true]) {
      // Keep a failed assertion readable even when a whole WAV was returned.
      await expect(renderSoundDesign(answer, 1, loop).then(clip => clip.length)).rejects.toThrow("unusable sound design");
    }
  });

  it("rejects unsafe durations, cancellation and corrupt WAV headers", async () => {
    for (const seconds of [NaN, -.5, .1, 30.5, Infinity]) await expect(renderSoundDesign(wind, seconds, true)).rejects.toThrow();
    await expect(renderSoundDesign(wind, 1, true, AbortSignal.abort())).rejects.toThrow();
    const clip = await renderSoundDesign(wind, .5, false);
    const tooLong = Buffer.alloc(44 + 24_000 * 4 * 31);
    clip.copy(tooLong);
    tooLong.writeUInt32LE(tooLong.length - 8, 4);
    tooLong.writeUInt32LE(tooLong.length - 44, 40);
    expect(isPlayableWave(tooLong)).toBe(false);
    for (const offset of [0, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
      const invalid = Buffer.from(clip);
      invalid.writeUInt32LE(0, offset);
      expect(isPlayableWave(invalid)).toBe(false);
    }
  });
});

function audioTable(options: { maxAssetBytes?: number; disableOnPut?: boolean; badAnswer?: boolean; wait?: Promise<void> } = {}) {
  const store = new MemoryStateStore();
  const campaign = store.state.campaigns.find((item) => item.id === "camp_demo")!;
  const files = new Map<string, Buffer>();
  const assetStorage: AssetStorage = {
    provider: "local",
    async put(asset, data) {
      files.set(asset.id, data);
      if (options.disableOnPut) vi.stubEnv("OTTE_AI_ENABLED", "false");
      return { provider: "local", key: assetStorageKey(asset) };
    },
    async read(asset) { return files.get(asset.id); },
    async delete(asset) { return files.delete(asset.id); },
  };
  const outputs: unknown[] = [];
  const surfaces: (string | undefined)[] = [];
  const aiProvider: AiProvider = {
    id: "test-sound", label: "Test sound", executesToolsInTurn: true,
    async *stream(input): AsyncIterable<AiProviderEvent> {
      surfaces.push(input.surface);
      if (input.surface === "audio_design") {
        if (options.wait) await options.wait;
        if (options.badAnswer) { yield { type: "message.completed", content: "Not a sound" }; return; }
        yield { type: "message.delta", delta: wind.slice(0, 10) };
        yield { type: "message.delta", delta: wind.slice(10) };
        yield { type: "message.completed", content: wind };
        return;
      }
      const toolName = "generate_audio_asset";
      if (!input.executeTool || !input.tools.some((tool) => tool.name === toolName)) throw new Error("Missing audio tool");
      const request = { prompt: "Wind at the entrance", kind: "ambient", durationSeconds: 1 };
      yield { type: "tool.started", toolName, input: request };
      const output = await input.executeTool(toolName, request);
      outputs.push(output);
      yield { type: "tool.completed", toolName, output };
      yield { type: "message.completed", content: "Ready in the sound library." };
    },
  };
  const app = buildApp({ store, assetStorage, aiProvider, maxAssetBytes: options.maxAssetBytes });
  const headers = { "x-user-id": "usr_demo_gm", "idempotency-key": "audio-test" };
  const post = async (route: string, body: object, extraHeaders: Record<string, string> = {}) => (await app).inject({
    method: "POST", url: `/api/v1/campaigns/${campaign.id}/ai/${route}`, headers: { ...headers, ...extraHeaders },
    payload: { expectedUpdatedAt: campaign.updatedAt, prompt: "A blustery wind", ...body },
  });
  return { store, files, post, outputs, surfaces, close: async () => (await app).close() };
}

describe("audio generation controls", () => {
  it.each(["manual", "auto"])("acknowledges a pending %s sound and replays one result after a lost response", async approvalMode => {
    let finish!: () => void;
    const table = audioTable({ wait: new Promise<void>(resolve => { finish = resolve; }) });
    const route = "generate-audio-asset";
    const payload = { approvalMode, durationSeconds: 1 };
    const lookup = { "x-otte-replay-only": "1" };
    const submit = { prefer: "respond-async" };
    const before = table.store.state.proposals.length;
    try {
      const absent = await table.post(route, payload, lookup);
      expect(absent.statusCode).toBe(409);
      expect(absent.json().error).toBe("generation_unconfirmed");
      const response = await table.post(route, payload, submit);
      expect(response.statusCode, response.body).toBe(202);
      expect(response.json()).toEqual({ status: "running" });
      expect(table.store.state.idempotencyRecords.find(row => row.key === "audio-test")?.statusCode).toBe(202);
      expect((await table.post(route, payload, lookup)).statusCode).toBe(202);
      expect((await table.post(route, { ...payload, prompt: "Different" }, lookup)).statusCode).toBe(409);
      expect((await table.post(route, payload, { ...lookup, "x-user-id": "usr_demo_player" })).statusCode).toBe(403);
      finish();
      await vi.waitFor(() => expect(table.store.state.idempotencyRecords.find(row => row.key === "audio-test")?.statusCode).toBe(200));
      const result = await table.post(route, payload, lookup);
      expect(result.statusCode, result.body).toBe(200);
      expect(result.headers["idempotency-replayed"]).toBe("true");
      expect(result.json().proposalStatus).toBe(approvalMode === "auto" ? "applied" : "pending");
      const replay = await table.post(route, payload, submit);
      expect(replay.json()).toEqual(result.json());
      expect(table.store.state.proposals.length - before).toBe(1);
      expect(table.surfaces).toEqual(["audio_design"]);
      // Manual mode stages the generated file privately until its proposal is applied.
      expect(table.files.size).toBe(1);
      expect(table.store.state.assets.some(asset => asset.id === result.json().assetId)).toBe(approvalMode === "auto");
    } finally { finish(); await table.close(); }
  });

  it("does not launch work when cancelling or checking an interrupted generation", async () => {
    let finish!: () => void;
    const table = audioTable({ wait: new Promise<void>(resolve => { finish = resolve; }) });
    const route = "generate-audio-asset";
    const payload = { approvalMode: "auto", durationSeconds: 1 };
    const cancel = { "x-otte-cancel-generation": "1" };
    const lookup = { "x-otte-replay-only": "1" };
    try {
      expect((await table.post(route, payload, cancel)).statusCode).toBe(409);
      expect((await table.post(route, payload, { prefer: "respond-async" })).statusCode).toBe(202);
      const restarted = await buildApp({ store: new MemoryStateStore(structuredClone(table.store.state)) });
      try {
        const check = await restarted.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/ai/" + route,
          headers: { ...lookup, "x-user-id": "usr_demo_gm", "idempotency-key": "audio-test" }, payload: {
            ...payload, prompt: "A blustery wind", expectedUpdatedAt: table.store.state.campaigns.find(c => c.id === "camp_demo")!.updatedAt,
          } });
        expect(check.statusCode).toBe(409);
        expect(check.json().error).toBe("generation_unconfirmed");
      } finally { await restarted.close(); }
      expect((await table.post(route, payload, cancel)).statusCode).toBe(202);
      finish();
      await vi.waitFor(() => expect(table.store.state.idempotencyRecords.find(row => row.key === "audio-test")?.statusCode).toBe(499));
      const stopped = await table.post(route, payload, lookup);
      expect(stopped.statusCode, stopped.body).toBe(499);
      expect(stopped.json().error).toBe("ai_turn_cancelled");
      expect(table.surfaces).toEqual(["audio_design"]);
      expect(table.files.size).toBe(0);
    } finally { finish(); await table.close(); }
  });

  it("lets the Agent call the tool under auto approval with no extra board review, external tool or playback", async () => {
    vi.stubEnv("OTTE_AI_PROVIDER", "codex-app-server");
    vi.stubEnv("OTTE_CODEX_SOUND_MCP_SERVER", "configured");
    const external = vi.spyOn(CodexAppServerWebSocketTransport.prototype, "generateSound").mockRejectedValue(new Error("Unexpected tool"));
    const table = audioTable();
    try {
      const response = await table.post("threads", { surface: "agent_panel", approvalMode: "auto" });
      expect(response.statusCode, response.body).toBe(200);
      expect(table.outputs).toMatchObject([{ autoApplied: true, approvalRequired: false, provider: "synth", autoAppliedProposal: { boardStateChanged: false } }]);
      expect(table.surfaces).toEqual(["agent_panel", "audio_design"]);
      expect(table.files.size).toBe(1);
      expect(external).not.toHaveBeenCalled();
    } finally { await table.close(); }
  });

  it("uses the explicitly selected Sound tool and saves its original WAV bytes", async () => {
    vi.stubEnv("OTTE_AI_PROVIDER", "codex-app-server");
    vi.stubEnv("OTTE_CODEX_SOUND_MCP_SERVER", "configured");
    vi.stubEnv("OTTE_CODEX_SOUND_MCP_TOOL", "sound_generate_audio");
    const wav = await renderSoundDesign(wind, 2, true);
    const external = vi.spyOn(CodexAppServerWebSocketTransport.prototype, "generateSound").mockResolvedValue({
      base64: wav.toString("base64"), mimeType: "audio/wav",
    });
    const table = audioTable();
    try {
      const response = await table.post("generate-audio-asset", { renderer: "codex-sound", durationSeconds: 2, kind: "ambient" });
      expect(response.statusCode, response.body).toBe(200);
      expect(external).toHaveBeenCalledWith(expect.objectContaining({
        server: "configured", tool: "sound_generate_audio", seconds: 2, description: "Seamlessly looping ambience. A blustery wind",
      }));
      expect(table.files.get(response.json().assetId)?.equals(wav)).toBe(true);
      expect(table.surfaces).toEqual([]);
    } finally { await table.close(); }
  });

  it.each([
    [{ badAnswer: true }, 502],
    [{ maxAssetBytes: 100 }, 413],
    [{ disableOnPut: true }, 403],
  ] as const)("cleans up on invalid designs, limits and changes to permission %#", async (options, status) => {
    const table = audioTable(options);
    try {
      const before = table.store.state.proposals.length;
      const result = await table.post("generate-audio-asset", { durationSeconds: .5, approvalMode: "auto" });
      expect(result.statusCode, result.body).toBe(status);
      expect(table.files.size).toBe(0);
      expect(table.store.state.proposals).toHaveLength(before);
    } finally { await table.close(); }
  });
});
