import { openApiSpec } from "@open-tabletop/api-contracts";
import type { AiMemoryFact, Proposal } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiStudioCreate, type AiStudioCreateProps } from "./ai-studio-create.js";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useAiStudio, type AiStudio } from "./use-ai-studio.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

// Retain the hook state between renders, as the open application does.
const hooks = vi.hoisted(() => ({ index: 0, values: [] as unknown[], live: false }));
vi.mock("react", async () => {
  const react = await vi.importActual<typeof import("react")>("react");
  const useRef = (current: unknown) => hooks.live ? hooks.values[hooks.index++] ??= { current } : react.useRef(current);
  function useState(initial: unknown) {
    if (!hooks.live) return react.useState(initial);
    const slot = useRef(initial) as { current: unknown };
    return [slot.current, (value: unknown) => { slot.current = typeof value === "function" ? value(slot.current) : value; }];
  }
  return { ...react, useState, useRef };
});

const campaignId = "camp_demo";
const proposal = (status: Proposal["status"] = "pending", id = "prop_1") => ({ id, campaignId, title: "Encounter: Bridge", summary: "Trolls", status, changesJson: [], createdAt: "", updatedAt: "1" }) as unknown as Proposal;
const draft = {
  proposal: proposal(), scene: { id: "scn_new", name: "Old bridge" }, encounter: { name: "Bridge toll", summary: "A troll wants gold." },
  design: { mapPrompt: "A rope bridge", objectives: ["Cross"], monsters: [{ id: "troll", count: 2 }] }, plan: { difficulty: "hard", threats: [{ id: "troll", name: "Troll", count: 2 }] }, memory: { id: "mem_1", updatedAt: "2" },
};
const request = { prompt: "A bridge", difficulty: "standard" as const, partyActorIds: ["act_1"], withMap: true, withArt: false };

function table(options: { auto?: boolean } = {}) {
  hooks.values = [];
  const snapshot = createBlankCanvasDemoSnapshot();
  snapshot.campaigns = [{ ...snapshot.campaigns[0]!, id: campaignId, updatedAt: "first" }];
  const snapshotRef = { current: snapshot };
  const open = new Set<WorkspaceBoundRequest>();
  const handle = vi.fn<(error: unknown, resume: () => void) => boolean>(() => false);
  const announce = vi.fn();
  const setQuietStatus = vi.fn();
  const approveAndApply = vi.fn(async (item: Proposal) => { item.status = "applied"; });
  const reload = vi.fn(async () => {
    snapshotRef.current.campaigns[0]!.updatedAt = "second";
    snapshotRef.current.proposals = [draft.proposal];
  });
  const render = () => {
    hooks.index = 0;
    hooks.live = true;
    try {
      return useAiStudio({
        autoApprove: options.auto ?? false, snapshotRef, aiSignIn: { handle }, announce, setQuietStatus, approveAndApply, reload,
        begin: () => { const item = { campaignId, userId: "gm", campaignUpdatedAt: "first", controller: new AbortController() }; open.add(item); return item; },
        finish: (item) => { open.delete(item); }, isCurrent: (item) => !item.controller.signal.aborted,
      });
    } finally { hooks.live = false; }
  };
  const post = vi.spyOn(api, "apiPost");
  const sent = () => post.mock.calls.map(([path, body]) => [path.split("/ai/")[1], body] as [string, Record<string, unknown>]);
  render();
  return { render, post, sent, handle, announce, setQuietStatus, approveAndApply, reload, open, snapshotRef };
}

/** The server turns away a request that misses a field it needs, or has one it doesn't know. */
const contracts = {
  "encounter-design": openApiSpec.components.schemas.AiEncounterDesignRequest,
  "generate-map-asset": openApiSpec.components.schemas.AiGenerateMapAssetRequest,
  "generate-audio-asset": openApiSpec.components.schemas.AiGenerateAudioAssetRequest,
  "generate-token-asset": openApiSpec.components.schemas.AiGenerateTokenAssetRequest,
};
afterEach(() => {
  const calls = vi.isMockFunction(api.apiPost) ? vi.mocked(api.apiPost).mock.calls : [];
  vi.restoreAllMocks();
  draft.proposal = proposal();
  for (const [path, body] of calls) {
    const contract = contracts[path.split("/ai/")[1] as keyof typeof contracts];
    if (!contract) continue;
    const fields = Object.keys(JSON.parse(JSON.stringify(body)) as object);
    expect(contract.required.filter((field) => !fields.includes(field)), path).toEqual([]);
    expect(fields.filter((field) => !(field in contract.properties)), path).toEqual([]);
  }
});

describe("AI Studio jobs", () => {
  it.each([false, true])("submits the sound design once and respects auto approval %s", async (auto) => {
    const studio = table({ auto });
    studio.post.mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: auto ? "applied" : "pending" });
    const input = { prompt: "Light rain", name: "Storm", kind: "ambient" as const, renderer: "synth" as const, durationSeconds: 8 };
    await studio.render().generateSound(input);
    expect(studio.sent()).toEqual([["generate-audio-asset", { ...input, approvalMode: auto ? "auto" : "manual", expectedUpdatedAt: "first" }]]);
    expect(studio.render().runs[0]).toMatchObject({ title: "Storm", task: "sound", status: "done", proposalIds: ["prop_1"] });
    expect(studio.approveAndApply).not.toHaveBeenCalled();
    expect(studio.announce).toHaveBeenLastCalledWith(auto ? "Saved to your library" : "The sound is ready to review");
  });

  it.each([false, true])("uses a single confirmation when the sound result is in view (%s)", async visible => {
    const studio = table({ auto: true });
    studio.post.mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "applied" });
    const view = studio.render();
    const badge = {
      getBoundingClientRect: () => ({ x: 20, y: 120, width: 60, height: 30 }),
      ownerDocument: { elementFromPoint: () => visible ? badge : null },
      contains: (element: unknown) => element === badge
    };
    view.soundProgress.current = badge as unknown as HTMLSpanElement;
    await view.generateSound({ prompt: "Bell", kind: "sfx", renderer: "synth", durationSeconds: 3 });
    expect(studio.setQuietStatus).toHaveBeenCalledTimes(visible ? 1 : 0);
    expect(studio.announce).toHaveBeenCalledTimes(visible ? 0 : 1);
    expect(visible ? studio.setQuietStatus : studio.announce).toHaveBeenCalledWith("Saved to your library");
  });

  it("does not generate another sound if the result refresh fails", async () => {
    const studio = table();
    studio.post.mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "pending" });
    studio.reload.mockRejectedValueOnce(new Error("Offline"));
    await studio.render().generateSound({ prompt: "Metal strike", kind: "sfx", renderer: "codex-sound", durationSeconds: 2 });
    expect(studio.render().runs[0]).toMatchObject({ status: "failed", soundRenderer: "codex-sound" });
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    expect(studio.post).toHaveBeenCalledOnce();
    expect(studio.reload).toHaveBeenCalledTimes(2);
  });

  it("shows each step, then the finished encounter with its map in the same draft", async () => {
    const studio = table();
    let finishMap!: (value: unknown) => void;
    studio.post.mockResolvedValueOnce(draft).mockReturnValueOnce(new Promise((resolve) => { finishMap = resolve; }));
    const work = studio.render().draftEncounter(request);
    expect(studio.render().runs[0]).toMatchObject({ status: "running", steps: [{ id: "design", state: "active" }, { id: "map", state: "waiting" }] });
    await vi.waitFor(() => expect(studio.render().runs[0]!.steps[1]!.state).toBe("active"));
    expect(studio.render().runs[0]).toMatchObject({ title: "Bridge toll", steps: [{ state: "done", detail: "2 enemies placed" }, {}], encounter: { sceneId: "scn_new", difficulty: "hard", monsters: [{ name: "Troll", count: 2 }] } });
    finishMap({ proposalId: "prop_1", proposalStatus: "pending" });
    await work;
    expect(studio.sent()).toEqual([
      ["encounter-design", expect.objectContaining({ approvalMode: "manual", difficulty: "standard", partyActorIds: ["act_1"], expectedUpdatedAt: "first" })],
      ["generate-map-asset", expect.objectContaining({ approvalMode: "manual", prompt: "A rope bridge", proposalId: "prop_1", expectedUpdatedAt: "second" })],
    ]);
    expect(studio.render().runs[0]).toMatchObject({ status: "done", proposalIds: ["prop_1"], steps: [{ state: "done" }, { state: "done" }] });
    expect(studio.announce).toHaveBeenLastCalledWith("Bridge toll is ready to review");
    expect(studio.open.size).toBe(0);
  });

  it("applies the encounter and map together in automatic mode, and keeps the plot hook", async () => {
    const studio = table({ auto: true });
    studio.post.mockResolvedValueOnce(draft).mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "pending" }).mockResolvedValueOnce({});
    await studio.render().draftEncounter(request);
    expect(studio.sent().map(([path, body]) => [path, body.approvalMode])).toEqual([["encounter-design", "manual"], ["generate-map-asset", "manual"], ["memory/mem_1/approve", undefined]]);
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.announce).toHaveBeenLastCalledWith("Bridge toll is ready on its own scene");
  });

  it.each(["approved", "applied", "rejected"] as const)("finishes only this job's separate art after another GM has %s the encounter", async (status) => {
    const studio = table({ auto: true });
    const map = proposal("pending", "map");
    const portrait = proposal("pending", "portrait");
    const other = proposal("pending", "unrelated");
    studio.post.mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({ proposalId: map.id, proposalStatus: "pending" })
      .mockResolvedValueOnce({ proposalId: portrait.id, proposalStatus: "pending" })
      .mockResolvedValueOnce({});
    const changed = [other, proposal(status), map, portrait];
    studio.reload.mockImplementationOnce(async () => { studio.snapshotRef.current.proposals = [draft.proposal]; })
      .mockImplementation(async () => { studio.snapshotRef.current.proposals = changed; });
    await studio.render().draftEncounter({ ...request, withArt: true });
    const ids = studio.approveAndApply.mock.calls.map(([item]) => item.id);
    expect(ids).toEqual(status === "rejected" ? [] : [...(status === "approved" ? ["prop_1"] : []), "map", "portrait"]);
    expect(studio.render().runs[0]?.proposalIds).toEqual(["prop_1", "map", "portrait"]);
    expect(studio.sent().some(([path]) => path === "memory/mem_1/approve")).toBe(status !== "rejected");
    expect(other.status).toBe("pending");
  });

  it("checks current consent again between adding an encounter and its separate art", async () => {
    const mode = { auto: true };
    const studio = table(mode);
    const pending = [proposal("approved"), proposal("pending", "map")];
    studio.post.mockResolvedValueOnce(draft).mockResolvedValueOnce({ proposalId: "map", proposalStatus: "pending" });
    studio.reload.mockImplementation(async () => { studio.snapshotRef.current.proposals = pending; });
    studio.approveAndApply.mockImplementationOnce(async (item) => {
      item.status = "applied";
      mode.auto = false;
      studio.render();
    });
    await studio.render().draftEncounter(request);
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(pending[1]?.status).toBe("pending");
    expect(studio.post).toHaveBeenCalledTimes(2);
    expect(studio.announce).toHaveBeenLastCalledWith("Bridge toll is ready to review");
  });

  it.each([true, false])("does not apply a draft when approval changes from %s during painting", async (auto) => {
    const mode = { auto };
    const studio = table(mode);
    let finishPainting!: () => void;
    const painting = new Promise<void>((resolve) => { finishPainting = resolve; });
    studio.post.mockResolvedValueOnce(draft).mockReturnValueOnce(painting.then(() => ({ proposalId: "prop_1", proposalStatus: "pending" })));
    const job = studio.render().draftEncounter(request);
    await vi.waitFor(() => expect(studio.post).toHaveBeenCalledTimes(2));
    mode.auto = !auto;
    expect(studio.render().runs[0]?.autoApprove).toBe(auto);
    finishPainting();
    await job;
    expect(studio.approveAndApply).not.toHaveBeenCalled();
    expect(studio.post).toHaveBeenCalledTimes(2);
  });

  it("finishes an automatic encounter after a failed post-art refresh without repainting", async () => {
    const studio = table({ auto: true });
    studio.post.mockResolvedValueOnce(draft).mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "pending" }).mockResolvedValueOnce({});
    studio.reload.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    await studio.render().draftEncounter(request);
    expect(studio.render().runs[0]).toMatchObject({ status: "failed" });
    expect(studio.approveAndApply).not.toHaveBeenCalled();
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.sent().map(([path]) => path)).toEqual(["encounter-design", "generate-map-asset", "memory/mem_1/approve"]);
  });

  it("keeps a manual draft manual when retrying a missing map in automatic mode", async () => {
    const mode = { auto: false };
    const studio = table(mode);
    studio.post.mockResolvedValueOnce(draft).mockRejectedValueOnce(new Error("missing")).mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "pending" });
    await studio.render().draftEncounter(request);
    mode.auto = true;
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]).toMatchObject({ status: "done", autoApprove: false }));
    expect(studio.approveAndApply).not.toHaveBeenCalled();
    expect(studio.sent().map(([path]) => path)).toEqual(["encounter-design", "generate-map-asset", "generate-map-asset"]);
  });

  it("does not approve the plot hook when an automatic encounter cannot be applied", async () => {
    const studio = table({ auto: true });
    studio.post.mockResolvedValueOnce(draft).mockResolvedValueOnce({ proposalId: "prop_1", proposalStatus: "pending" });
    studio.approveAndApply.mockRejectedValueOnce(new Error("conflict"));
    await studio.render().draftEncounter(request);
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.sent().map(([path]) => path)).toEqual(["encounter-design", "generate-map-asset"]);
    expect(studio.announce).toHaveBeenLastCalledWith("Bridge toll is ready to review");
  });

  it("shows how the fight went against the party, and that the numbers were changed", async () => {
    const studio = table({});
    const simulation = { fights: 300, winRate: 0.97, someoneFellRate: 0.4, averageRounds: 3.2, withoutAttacks: 0 };
    studio.post.mockResolvedValueOnce({ ...draft, design: { ...draft.design, rehearsal: { simulation, verdict: "fair" }, monstersBefore: [{ id: "troll", count: 5 }] } }).mockResolvedValue({ proposalId: "prop_1", proposalStatus: "pending" });
    await studio.render().draftEncounter(request);
    expect(studio.render().runs[0]!.encounter).toMatchObject({ trial: simulation, adjusted: true });
  });

  it("finishes a compact encounter receipt once, even when the provider plan could not be retained", async () => {
    const studio = table({ auto: true });
    const receipt = { receiptKind: "studio_summary", status: "completed" };
    const art = { ...receipt, proposalId: "prop_1", proposalStatus: "pending" };
    studio.post.mockResolvedValueOnce({
      ...receipt, proposal: { id: "prop_1", status: "pending", updatedAt: "1" },
      scene: draft.scene, encounter: draft.encounter, design: draft.design,
    }).mockResolvedValueOnce(art).mockResolvedValueOnce(art);
    await studio.render().draftEncounter({ ...request, withArt: true });
    expect(studio.sent()).toEqual([
      ["encounter-design", expect.anything()],
      ["generate-map-asset", expect.objectContaining({ prompt: draft.design.mapPrompt, proposalId: "prop_1" })],
      ["generate-token-asset", expect.objectContaining({ threatId: "troll", proposalId: "prop_1" })],
    ]);
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.render().runs[0]).toMatchObject({ status: "done", proposalIds: ["prop_1"] });
    expect(studio.announce).toHaveBeenLastCalledWith("Bridge toll is ready on its own scene");
  });

  it("paints the map and every kind of monster side by side, then applies all of it once", async () => {
    const studio = table({ auto: true });
    const two = { ...draft, design: { ...draft.design, monsters: [{ id: "troll", count: 2 }, { id: "wolf", count: 3 }] }, plan: { difficulty: "hard", threats: [{ id: "troll", name: "Troll", count: 2 }, { id: "wolf", name: "Wolf", count: 3 }] }, memory: undefined };
    const waiting: Array<() => void> = [];
    studio.post.mockResolvedValueOnce(two).mockImplementation(() => new Promise((resolve) => waiting.push(() => resolve({ proposalId: "prop_1", proposalStatus: "pending" }))));
    const work = studio.render().draftEncounter({ ...request, withArt: true });
    await vi.waitFor(() => expect(waiting).toHaveLength(3));
    expect(studio.sent().slice(1)).toEqual([
      ["generate-map-asset", expect.objectContaining({ approvalMode: "manual", proposalId: "prop_1" })],
      ["generate-token-asset", expect.objectContaining({ approvalMode: "manual", proposalId: "prop_1", threatId: "troll", name: "Troll token" })],
      ["generate-token-asset", expect.objectContaining({ approvalMode: "manual", proposalId: "prop_1", threatId: "wolf" })],
    ]);
    waiting[1]!();
    await vi.waitFor(() => expect(studio.render().runs[0]!.steps[2]).toMatchObject({ state: "active", detail: "1 of 2" }));
    expect(studio.approveAndApply).not.toHaveBeenCalled();
    for (const finish of waiting) finish();
    await work;
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.render().runs[0]).toMatchObject({ status: "done", proposalIds: ["prop_1"], steps: [{ state: "done" }, { state: "done" }, { state: "done", detail: "2 of 2" }] });
  });

  it("delivers the encounter when one portrait fails, then paints only that one", async () => {
    const studio = table({ auto: true });
    studio.post.mockImplementation(async (path) => {
      if (path.endsWith("encounter-design")) return { ...draft, memory: undefined };
      if (path.endsWith("generate-token-asset") && studio.sent().filter(([sent]) => sent === "generate-token-asset").length === 1) throw new Error("No picture came back");
      return { proposalId: "prop_1", proposalStatus: "pending" };
    });
    await studio.render().draftEncounter({ ...request, withArt: true });
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.render().runs[0]).toMatchObject({ status: "failed", error: "No picture came back", steps: [{ state: "done" }, { state: "done" }, { state: "failed" }] });
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    // The encounter is on the table by now, so the late portrait goes straight there too.
    expect(studio.sent().map(([path, body]) => [path, body.approvalMode])).toEqual([["encounter-design", "manual"], ["generate-map-asset", "manual"], ["generate-token-asset", "manual"], ["generate-token-asset", "auto"]]);
  });

  it("keeps the encounter when the map fails, and paints only the map on the next try", async () => {
    const studio = table({ auto: true });
    studio.post.mockResolvedValueOnce(draft).mockRejectedValueOnce(new Error("No image came back")).mockResolvedValue({ proposalId: "prop_2", proposalStatus: "applied" });
    await studio.render().draftEncounter(request);
    expect(studio.approveAndApply).toHaveBeenCalledOnce();
    expect(studio.render().runs[0]).toMatchObject({ status: "failed", error: "No image came back", steps: [{ state: "done" }, { state: "failed" }], encounter: { name: "Bridge toll" } });
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    expect(studio.sent().filter(([path]) => path === "encounter-design")).toHaveLength(1);
    expect(studio.render().runs).toHaveLength(1);
    expect(studio.render().runs[0]!.proposalIds).toEqual(["prop_1", "prop_2"]);
  });

  it("never pays twice for a double click, and frees the task when it is stopped", async () => {
    const studio = table();
    studio.post.mockImplementation((_path, _body, options) => new Promise((_, reject) => options!.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    const first = studio.render().draftEncounter(request);
    await studio.render().draftEncounter(request);
    expect(studio.post).toHaveBeenCalledOnce();
    studio.render().stop(studio.render().runs[0]!.id);
    await first;
    expect(studio.render().runs[0]).toMatchObject({ status: "stopped", error: undefined });
    expect(studio.announce).not.toHaveBeenCalled();
    void studio.render().draftEncounter(request);
    expect(studio.post).toHaveBeenCalledTimes(2);
  });

  it("waits for the OpenAI sign-in and carries on in the same result", async () => {
    const studio = table();
    studio.handle.mockReturnValueOnce(true);
    studio.post.mockRejectedValueOnce(new Error("Sign in")).mockResolvedValue({ proposal: proposal("applied"), memories: [] });
    await studio.render().recapSession();
    expect(studio.render().runs[0]).toMatchObject({ status: "waiting" });
    studio.handle.mock.calls[0]![1]();
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    expect(studio.render().runs).toHaveLength(1);
  });

  it("paints only the missing portraits after a failure", async () => {
    const studio = table();
    const tokens = [{ id: "t1", name: "Kit" }, { id: "t2", name: "Wolf" }];
    studio.post.mockResolvedValueOnce({ proposalId: "prop_1" }).mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce({ proposalId: "prop_2" });
    await studio.render().paintTokens({ prompt: "", tokens });
    expect(studio.render().runs[0]).toMatchObject({ status: "failed", proposalIds: ["prop_1"] });
    studio.render().retry(studio.render().runs[0]!.id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    expect(studio.sent().map(([, body]) => body.tokenId)).toEqual(["t1", "t2", "t2"]);
  });

  it("recovers the exact original receipt across a lost response, revision change and approval switch", async () => {
    const scene = { id: "scn_new", name: "Old bridge" };
    for (const [result, begin] of [
      [{ proposalId: "prop_1", proposalStatus: "applied" }, (studio: AiStudio) => studio.paintMap({ prompt: "Gate", scene })],
      [{ proposalId: "prop_1", proposalStatus: "applied" }, (studio: AiStudio) => studio.paintTokens({ prompt: "Wolf", tokens: [{ id: "t1", name: "Wolf" }] })],
      [{ proposalId: "prop_1", proposalStatus: "applied" }, (studio: AiStudio) => studio.generateSound({ kind: "sfx", prompt: "Rain", renderer: "synth", durationSeconds: 1 })],
      [{ proposal: proposal("applied"), memories: [] }, (studio: AiStudio) => studio.recapSession("session")],
      [{ memory: { id: "mem_1", approvedByUserId: "gm" } }, (studio: AiStudio) => studio.extractMemory("Notes")],
      [{ ...draft, proposal: proposal("applied") }, (studio: AiStudio) => studio.draftEncounter({ ...request, withMap: false })],
    ] as const) {
      const mode = { auto: true };
      const studio = table(mode);
      studio.post.mockClear().mockRejectedValueOnce(new TypeError("Connection lost")).mockResolvedValueOnce(result);
      await begin(studio.render());
      const failed = studio.render().runs[0]!;
      expect(failed.error).toContain("without starting another generation");
      mode.auto = false;
      studio.snapshotRef.current.campaigns[0]!.updatedAt = "changed";
      studio.render().retry(failed.id);
      await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
      const [initial, replay] = studio.post.mock.calls;
      expect(studio.post).toHaveBeenCalledTimes(2);
      expect(initial![1]).toMatchObject({ expectedUpdatedAt: "first", approvalMode: "auto" });
      expect(replay!.slice(0, 2)).toEqual(initial!.slice(0, 2));
      expect(replay![2]).toMatchObject({ idempotencyKey: initial![2]!.idempotencyKey, generation: true, replayOnly: true });
      expect(studio.approveAndApply).not.toHaveBeenCalled();
    }
  });

  it("isolates uncertain token receipts and never launches a replacement after an inconclusive check", async () => {
    const studio = table();
    const tokens = [{ id: "t1", name: "Kit" }, { id: "t2", name: "Wolf" }];
    studio.post.mockResolvedValueOnce({ proposalId: "prop_1" })
      .mockRejectedValueOnce(new TypeError("Network"))
      .mockRejectedValueOnce(new api.ApiError("Check the library", 409, { error: "generation_unconfirmed" }, ""))
      .mockResolvedValueOnce({ proposalId: "prop_2" });
    await studio.render().paintTokens({ prompt: "", tokens });
    const id = studio.render().runs[0]!.id;
    studio.render().retry(id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.error).toBe("Check the library"));
    studio.render().retry(id);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    const options = studio.post.mock.calls.map(call => call[2]!);
    expect(options[0]!.idempotencyKey).not.toBe(options[1]!.idempotencyKey);
    expect(options.slice(1).every(item => item.idempotencyKey === options[1]!.idempotencyKey)).toBe(true);
    expect(options.map(item => item.replayOnly)).toEqual([false, false, true, true]);
    expect(studio.render().runs[0]!.proposalIds).toEqual(["prop_1", "prop_2"]);
  });

  it("only refreshes when the work succeeded but the refresh failed", async () => {
    const scene = { id: "scn_new", name: "Old bridge" };
    for (const [result, reloadFailsAt, begin] of [
      [{ proposalId: "prop_1", proposalStatus: "applied" }, 1, (studio: AiStudio) => studio.paintMap({ prompt: "", scene })],
      [{ proposalId: "prop_1", proposalStatus: "applied" }, 1, (studio: AiStudio) => studio.paintTokens({ prompt: "", tokens: [{ id: "t1", name: "Kit" }] })],
      [{ proposal: proposal("applied"), memories: [] }, 1, (studio: AiStudio) => studio.recapSession()],
      [{ memory: { id: "mem_1", approvedByUserId: "gm" } }, 1, (studio: AiStudio) => studio.extractMemory("Notes")],
      // The first refresh shows the draft, the second one the finished map.
      [{ ...draft, proposalId: "prop_1", proposalStatus: "applied" }, 2, (studio: AiStudio) => studio.draftEncounter(request)],
    ] as const) {
      const studio = table();
      studio.post.mockClear();
      studio.post.mockResolvedValue(result);
      for (let good = 1; good < reloadFailsAt; good++) studio.reload.mockResolvedValueOnce(undefined);
      studio.reload.mockRejectedValueOnce(new Error("offline"));
      await begin(studio.render());
      expect(studio.render().runs[0]).toMatchObject({ status: "failed", error: "offline" });
      const paid = studio.post.mock.calls.length;
      studio.render().retry(studio.render().runs[0]!.id);
      await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
      expect(studio.post).toHaveBeenCalledTimes(paid);
      expect(studio.announce.mock.lastCall![0]).toBeTruthy();
    }
  });

  it("releases completed and evicted retries but keeps waiting and visible failed jobs", async () => {
    const studio = table();
    studio.handle.mockReturnValueOnce(true);
    studio.post.mockRejectedValueOnce(new Error("Sign in"));
    await studio.render().recapSession();
    const waiting = studio.render().runs[0]!.id;
    studio.post.mockRejectedValueOnce(new Error("busy"));
    await studio.render().paintMap({ prompt: "Fog", scene: { id: "scn", name: "Gate" } });
    const evicted = studio.render().runs[0]!.id;
    studio.post.mockResolvedValue({ memory: { id: "mem" } });
    for (let i = 0; i < 12; i++) await studio.render().extractMemory("Text");
    const done = studio.render().runs[0]!.id;
    expect(studio.render().runs.some(run => run.id === evicted)).toBe(false);
    expect(studio.render().runs.find(run => run.id === waiting)?.status).toBe("waiting");
    const paid = studio.post.mock.calls.length;
    studio.render().retry(done);
    studio.render().retry(evicted);
    expect(studio.post).toHaveBeenCalledTimes(paid);
    studio.post.mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce({ proposalId: "fresh" });
    await studio.render().paintMap({ prompt: "Rain", scene: { id: "scn", name: "Gate" } });
    const failed = studio.render().runs[0]!.id;
    studio.render().retry(failed);
    await vi.waitFor(() => expect(studio.render().runs[0]!.status).toBe("done"));
    studio.render().dismiss(waiting);
    studio.handle.mock.calls[0]![1]();
    expect(studio.post).toHaveBeenCalledTimes(paid + 2);
  });

  it("keeps a slow job in the list while newer ones finish", async () => {
    const studio = table();
    let finish!: (value: unknown) => void;
    studio.post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const slow = studio.render().paintMap({ prompt: "", scene: { id: "scn_new", name: "Old bridge" } });
    studio.post.mockResolvedValue({ memory: { id: "mem_1" } });
    for (let count = 0; count < 10; count++) await studio.render().extractMemory("Notes");
    expect(studio.render().runs.filter((run) => run.task === "memory")).toHaveLength(8);
    expect(studio.render().runs.find((run) => run.task === "map")).toMatchObject({ status: "running" });
    finish({ proposalId: "prop_1", proposalStatus: "pending" });
    await slow;
    expect(studio.render().runs.find((run) => run.task === "map")).toMatchObject({ status: "done", proposalIds: ["prop_1"] });
  });

  it("drops results that arrive after the campaign changed", async () => {
    const studio = table();
    let finish!: (value: unknown) => void;
    studio.post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const work = studio.render().recapSession();
    for (const item of studio.open) item.controller.abort();
    studio.render().reset();
    finish({ proposal: proposal(), memories: [] });
    await work;
    expect(studio.render().runs).toEqual([]);
    expect(studio.announce).not.toHaveBeenCalled();
  });
});

describe("AI Studio results", () => {
  const show = (studio: Partial<AiStudio>, props: Partial<AiStudioCreateProps> = {}) => renderToStaticMarkup(<AiStudioCreate
    studio={{ runs: [], draft: { task: "encounter", encounter: "A bridge", difficulty: "standard", withParty: true, withMap: true, withArt: true, map: "", token: "", sound: "", soundName: "", soundKind: "sfx", soundSeconds: "3", soundRenderer: "synth", memory: "" }, ...studio } as AiStudio}
    ready autoApprove={false} tokens={[]} tokensWithoutArt={[]} selectToken={() => {}} party={[]} can={{ encounter: true, map: true, token: true, sound: true, recap: true, memory: true }}
    playback={{ files: true, muted: false, masterVolume: .8 }}
    proposals={[]} memory={[]} canApply canRevert approveAndApply={() => {}} rejectProposal={() => {}} revertProposal={async () => {}} approveMemory={() => {}} openScene={() => {}} {...props} />);
  const run = { id: "run", autoApprove: false, task: "encounter" as const, title: "Bridge toll", startedAt: 0, finishedAt: 61_000, status: "done" as const, steps: [{ id: "map", label: "Painting the map", state: "done" as const }], proposalIds: ["prop_1"], memoryIds: [],
    encounter: { name: "Bridge toll", summary: "A troll wants gold.", sceneId: "scn_new", sceneName: "Old bridge", monsters: [{ name: "Troll", count: 2 }], objectives: [], difficulty: "hard" } };
  const button = (html: string, name: string) => new RegExp(`<button[^>]*?( disabled="")?[^>]*>(?:<svg(?:(?!</svg>).)*</svg>)? ?${name}</button>`).exec(html);

  it("only offers a configured Sound tool and disables an unavailable selection", () => {
    const sound = { ...table().render().draft, task: "sound" as const, sound: "A bell" };
    expect(show({ draft: sound })).not.toContain("Codex Sound tool");
    expect(show({ draft: sound }, { codexSound: true })).toContain("Codex Sound tool");
    expect(button(show({ draft: { ...sound, soundRenderer: "codex-sound" } }), "Generate Sound")![0]).toContain("disabled");
    expect(button(show({ draft: { ...sound, soundSeconds: "31" } }), "Generate Sound")![0]).toContain("disabled");
    expect(button(show({ draft: sound }), "Generate Sound")![0]).not.toContain("disabled");
  });

  it.each([["failed", "Try again"], ["waiting", "Continue"]] as const)("checks today's permissions and the original sound source for a %s job", (status, label) => {
    const sound = { ...run, task: "sound" as const, status, soundRenderer: "codex-sound" as const, encounter: undefined, proposalIds: [] };
    const retry = (props: Partial<AiStudioCreateProps>) => button(show({ runs: [sound] }, { codexSound: true, ...props }), label)![0];
    expect(retry({})).not.toContain("disabled");
    expect(retry({ ready: false })).toContain("disabled");
    expect(retry({ can: { encounter: true, map: true, token: true, sound: false, recap: true, memory: true } })).toContain("disabled");
    expect(retry({ codexSound: false })).toContain("disabled");
    expect(button(show({ runs: [{ ...sound, soundRenderer: "synth" }] }), label)![0]).not.toContain("disabled");
    expect(button(show({ runs: [{ ...sound, id: "other", status: "running" }, sound] }, { codexSound: true }), label)![0]).toContain("disabled");
  });

  it("keeps manual approval available with disabled files, muted playback or zero volume", () => {
    const result = proposal();
    result.changesJson = [{ entity: "asset", action: "create", data: {
      id: "asset_bell", campaignId, name: "Bell", mimeType: "audio/wav", sizeBytes: 28900, url: "/api/v1/assets/asset_bell/blob"
    } }] as Proposal["changesJson"];
    const runs = [{ ...run, task: "sound" as const, encounter: undefined }];
    const active = { files: true, muted: false, masterVolume: .8 };
    for (const update of [{ files: false }, { muted: true }, { masterVolume: 0 }]) {
      const html = show({ runs }, { proposals: [result], playback: { ...active, ...update } });
      expect(html).toContain(update.files === false ? "Enable audio files" : "Audio muted on this device");
      expect(html).not.toMatch(/<audio|Preparing preview|Load audio preview/);
      expect(button(html, "Save to library")![0]).not.toContain("disabled");
      expect(button(html, "Discard")![0]).not.toContain("disabled");
    }
    expect(show({ runs }, { proposals: [result] })).toContain("Preparing preview");
  });

  it("only offers a track for an applied, active library asset in the current campaign", () => {
    const asset = {
      id: "asset_bell", campaignId, name: "Bell", mimeType: "audio/wav", sizeBytes: 28900,
      url: "/api/v1/assets/asset_bell/blob", createdAt: "now", updatedAt: "now"
    };
    const result = proposal("applied");
    result.changesJson = [{ entity: "asset", action: "create", data: { ...asset } }];
    const runs = [{ ...run, task: "sound" as const, encounter: undefined }];
    const add = vi.fn();
    const library = { assets: [asset], tracks: [], add };
    const card = (audioLibrary?: AiStudioCreateProps["audioLibrary"], item = result) =>
      show({ runs }, { proposals: [item], audioLibrary });
    expect(button(card(library), "Add to Tracks")).toBeTruthy();
    // Returning to Create mounts a fresh card without the previous request's local state.
    const reopened = card({ ...library, tracks: [{
      id: "bell", campaignId, name: "Bell", url: asset.url, createdBy: "gm", kind: "sfx",
      playing: false, loop: false, volume: .5, createdAt: "now", updatedAt: "now"
    }] });
    expect(button(reopened, "Add to Tracks")).toBeNull();
    expect(reopened).toContain("Added to Tracks");
    expect(button(card(), "Add to Tracks")).toBeNull();
    expect(button(card(library, { ...result, status: "pending" }), "Add to Tracks")).toBeNull();
    expect(button(card(library, { ...result, status: "reverted" }), "Add to Tracks")).toBeNull();
    for (const update of [{ campaignId: "other" }, { lifecycle: { status: "archived" as const } },
      { lifecycle: { status: "active" as const, expiresAt: "2000-01-01" } }, { url: "https://invalid.test/bell.wav" }]) {
      expect(button(card({ ...library, assets: [{ ...asset, ...update }] }), "Add to Tracks")).toBeNull();
    }
    expect(add).not.toHaveBeenCalled();
  });

  it("offers the next decision beside the result", () => {
    const review = show({ runs: [run] }, { proposals: [proposal()] });
    expect(review).toContain("Ready to review");
    expect(review).toContain("<b>2×</b> Troll");
    expect(review).toContain("1:01");
    expect(button(review, "Add to table and open")).toBeTruthy();
    const applied = show({ runs: [run] }, { proposals: [{ ...proposal("applied"), inverseChangesJson: [{}], revertGuardsJson: [{}] } as unknown as Proposal] });
    expect(applied).toContain("On your table");
    expect(button(applied, "Open scene")).toBeTruthy();
    expect(button(applied, "Undo")).toBeTruthy();
    expect(show({ runs: [{ ...run, status: "failed", error: "No image came back", steps: [{ ...run.steps[0]!, state: "failed" }] }] }, { proposals: [proposal()] })).toMatch(/No image came back.*Add to table and open.*Paint the map again/);
  });

  it("lets a job go on after the sign-in screen was closed", () => {
    expect(button(show({ runs: [{ ...run, status: "waiting", encounter: undefined, proposalIds: [] }] }), "Continue")).toBeTruthy();
    expect(button(show({ runs: [run] }, { proposals: [proposal()] }), "Continue")).toBeNull();
  });

  it("only starts work that is set up, allowed and not already running", () => {
    expect(button(show({}), "Draft Encounter")![1]).toBeUndefined();
    expect(button(show({}, { ready: false }), "Draft Encounter")![0]).toContain("disabled");
    expect(button(show({}, { can: { encounter: false, map: true, token: true, sound: true, recap: true, memory: true } }), "Draft Encounter")![0]).toContain("disabled");
    expect(button(show({ runs: [{ ...run, status: "running" }] }), "Working…")![0]).toContain("disabled");
  });

  it("lets a candidate memory be kept from its result", () => {
    const fact = { id: "mem_1", text: "The key is under the fountain." } as AiMemoryFact;
    expect(show({ runs: [{ ...run, task: "memory", encounter: undefined, proposalIds: [], memoryIds: ["mem_1"] }] }, { memory: [fact] })).toMatch(/fountain.*Remember this/);
  });
});
