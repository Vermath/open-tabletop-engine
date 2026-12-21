import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import type { CharacterImportDialog } from "./character-import-dialog.js";
import type { CharacterCreatorDialog } from "./character-creator-dialog.js";
import { characterDraftStore } from "./character-draft-store.js";
import { newCreationKey } from "./creation-receipt.js";
import type { DraftStorage } from "./local-draft-storage.js";
import { planDraft, planEditor, sendCharacterPlan } from "./character-plan.js";
import { abilityRollFormula } from "@open-tabletop/api-contracts/character-scores";
import { useCharacterCreation } from "./use-character-creation.js";
import { useWorkspaceRequests, type RefreshWorkspace, type WorkspaceRequests } from "./use-workspace-requests.js";

// Retain the hook state when the same application opens another table.
const hooks = vi.hoisted(() => ({ index: 0, values: [] as unknown[] }));
vi.mock("react", async () => {
  const useRef = (current: unknown) => hooks.values[hooks.index++] ??= { current };
  function useState(initial: unknown) {
    const slot = useRef(initial) as { current: unknown };
    return [slot.current, (value: unknown) => { slot.current = value; }];
  }
  return { ...await vi.importActual<typeof import("react")>("react"), useState, useRef };
});

let submitImport: ComponentProps<typeof CharacterImportDialog>["onImport"];
let creator: ComponentProps<typeof CharacterCreatorDialog>;
vi.mock("./deferred-panels.js", () => ({
  DeferredPanel: ({ children }: { children: ReactNode }) => children,
  LazyCharacterCreatorDialog(props: ComponentProps<typeof CharacterCreatorDialog>) {
    creator = props;
    return null;
  },
  LazyCharacterImportDialog(props: ComponentProps<typeof CharacterImportDialog>) {
    submitImport = props.onImport;
    return null;
  }
}));

const template = { id: "fighter", name: "Traveler", systemId: "dnd-5e-srd", actorType: "character", summary: "", items: [] };
function table() {
  const snapshot = createBlankCanvasDemoSnapshot();
  snapshot.systems = [{ id: template.systemId, name: "D&D", active: true, version: "1" }];
  const deviceSeat = { ...snapshot.members[0]!, permissions: [...snapshot.members[0]!.permissions] };
  const { campaignId, userId } = deviceSeat;
  const selection = { current: { userId, campaignId, sceneId: "first" } };
  const actor = { id: "new", campaignId, name: "Kit" };
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({ actor });
  const setStatus = vi.fn();
  const refresh = vi.fn<RefreshWorkspace>(async (_campaign, _scene, options) => {
    if (options?.syncStatus !== false) setStatus("Synced");
    return snapshot;
  });
  const records = { applyActorToSnapshot: vi.fn(), applyItemToSnapshot: vi.fn() };
  let requests!: WorkspaceRequests;
  function render() {
    hooks.index = 0;
    requests = useWorkspaceRequests(selection, { current: snapshot }, refresh);
    return useCharacterCreation({
      campaignId: selection.current.campaignId, currentUserId: selection.current.userId, snapshot,
      deviceSeat, realtimeSelectionRef: selection, requests, records, refresh, setStatus,
      selectActor: vi.fn()
    });
  }
  const create = render();
  return { campaignId, userId, actor, post, setStatus, refresh, records, render, create, seat: selection.current, deviceSeat,
    abort: () => requests.abortWorkspaceRequests() };
}

afterEach(() => {
  hooks.values.length = 0;
  vi.restoreAllMocks();
});

async function playerTable() {
  const t = table();
  t.deviceSeat.role = "player";
  t.deviceSeat.permissions = ["campaign.read", "actor.read", "actor.updateOwned"];
  vi.spyOn(api, "apiGet").mockResolvedValue({});
  await t.render().openCharacterCreator(true);
  renderToStaticMarkup(t.render().renderCharacterDialogs());
  expect(creator.planning?.gm).toBe(false);
  return t;
}

function memoryStorage(): DraftStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); }
  };
}

function holdRefresh(t: ReturnType<typeof table>) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  t.refresh.mockImplementationOnce(async () => { await held; return createBlankCanvasDemoSnapshot(); });
  return release;
}

it.each(["quota", "other tab", "disabled", "blocked removal", "unconfirmed"])("retires an older GM draft if saving the pending marker fails · %s", async (change) => {
  const t = table();
  t.deviceSeat.permissions = ["campaign.read", "actor.create"];
  vi.spyOn(api, "apiGet").mockResolvedValue({});
  await t.create.openCharacterCreator();
  renderToStaticMarkup(t.render().renderCharacterDialogs());
  const storage = memoryStorage();
  const open = () => characterDraftStore(t.deviceSeat, storage);
  const draft = planDraft({ templateId: template.id, name: t.actor.name }, t.userId);
  const newer = planDraft({ templateId: template.id, name: "Marigold" }, t.userId);
  if (change === "disabled") vi.spyOn(storage, "getItem").mockImplementation(() => { throw new Error("Disabled"); });
  const local = open();
  if (change !== "disabled") expect(local.change(draft)).toBe("saved");
  vi.spyOn(storage, "setItem").mockImplementationOnce(() => { throw new Error("Quota"); });
  if (change === "blocked removal") vi.spyOn(storage, "removeItem").mockImplementation(() => { throw new Error("Denied"); });
  const pending = { systemId: template.systemId, idempotencyKey: "create:dfb7a503-96ad-4b82-9c76-a1818cc1041b" };
  expect(local.change({ ...draft, pending })).toBe("failed");
  const prior = open().initial;
  const release = holdRefresh(t);
  t.post.mockResolvedValueOnce({ actor: { ...t.actor, systemId: template.systemId } });
  const created = creator.onCreate(template, draft.input,
    { idempotencyKey: pending.idempotencyKey, replayOnly: change === "unconfirmed" }, undefined, local.clearSubmitted);
  expect(open().initial).toEqual(prior);
  if (change === "unconfirmed") {
    await expect(created).rejects.toThrow("Could not confirm");
    expect(open().initial).toEqual(prior);
    expect(t.refresh).not.toHaveBeenCalled();
    return;
  }
  if (change === "other tab") expect(open().change(newer)).toBe("saved");
  await vi.waitFor(() => expect(t.refresh).toHaveBeenCalledOnce());
  if (change === "quota") {
    expect(open().initial.status).toBe("missing");
    expect(open().change(newer)).toBe("saved");
  }
  release();
  await created;
  if (change === "quota" || change === "other tab") expect(open().initial).toMatchObject({ status: "ready", value: newer });
  else expect(open().initial).toEqual(prior);
  if (change !== "quota") expect(t.setStatus).toHaveBeenCalledWith(expect.stringContaining("Check the party"));
  expect(t.post).toHaveBeenCalledOnce();
});

it.each(["saved", "other tab", "failed", "changed seat"])("retires only the acknowledged player draft before the next snapshot · %s", async (change) => {
  const t = await playerTable();
  const storage = memoryStorage();
  const open = () => characterDraftStore(t.deviceSeat, storage, true);
  const submitted = { templateId: template.id, name: "Juniper" };
  const newer = planDraft({ ...submitted, name: "Hazel" }, t.userId);
  const local = open();
  expect(local.change(planDraft(submitted, t.userId))).toBe("saved");
  const saved = open().initial;
  if (change === "failed") t.post.mockRejectedValueOnce(new Error("Offline"));
  else t.post.mockResolvedValueOnce({ updated: true });

  const release = holdRefresh(t);
  const sent = sendCharacterPlan(planEditor(creator.planning!), submitted, local.clearSubmitted);
  expect(open().initial).toEqual(saved);
  if (change === "changed seat") t.seat.userId = "other";
  if (change === "failed" || change === "changed seat") {
    await expect(sent).rejects.toThrow(change === "failed" ? "Offline" : "Reopen character plans");
    expect(t.refresh).not.toHaveBeenCalled();
    expect(open().initial).toEqual(saved);
    return;
  }
  if (change === "other tab") expect(open().change(newer)).toBe("saved");
  await vi.waitFor(() => expect(t.refresh).toHaveBeenCalledOnce());
  if (change === "saved") {
    expect(open().initial.status).toBe("missing");
    expect(open().change(newer)).toBe("saved");
  }
  expect(open().initial).toMatchObject({ status: "ready", value: newer });
  release();
  await sent;
  expect(open().initial).toMatchObject({ status: "ready", value: newer });
  expect(t.post).toHaveBeenCalledOnce();
});

it.each(["account", "abort", "current"])("only lets a confirmed plan close its own editor after a refresh · %s", async (change) => {
  const t = await playerTable();
  t.post.mockResolvedValueOnce({ updated: true });
  t.refresh.mockImplementationOnce(async () => {
    if (change === "account") {
      t.seat.userId = "other";
      return createBlankCanvasDemoSnapshot();
    }
    if (change === "abort") t.abort();
    throw new Error("Offline");
  });
  const pending = creator.planning!.update({ action: "withdraw", id: "sent", expectedUpdatedAt: "earlier" });
  if (change === "current") {
    await expect(pending).resolves.toBeUndefined();
    expect(t.setStatus).toHaveBeenCalledWith("Character plan withdrawn. Reload for the latest plans.");
  } else {
    await expect(pending).rejects.toThrow("Reopen character plans");
    expect(t.setStatus).not.toHaveBeenCalled();
  }
  expect(t.post).toHaveBeenCalledTimes(1);
  expect(t.refresh).toHaveBeenCalledTimes(1);
});

it("only posts a requested roll and reuses a private, seat-bound request until that attempt succeeds", async () => {
  const { deviceSeat, post, create, render, seat } = table();
  const { campaignId, userId, id, role, createdAt } = deviceSeat;
  const dice = Array.from({ length: 6 }, () => [3, 2, 6, 1]);
  vi.spyOn(api, "apiGet").mockResolvedValue({});
  await create.openCharacterCreator();
  renderToStaticMarkup(render().renderCharacterDialogs());
  expect(post).not.toHaveBeenCalled();
  const receipt = { campaignId, userId, id: "roll", visibility: "whisper", formula: abilityRollFormula, terms: dice.map((results) => ({ results })) };
  const draw = creator.onRollScores!;
  const key = newCreationKey();
  post.mockRejectedValueOnce(new Error("No connection")).mockResolvedValue(receipt);
  await expect(draw(key)).rejects.toThrow("No connection");
  await expect(draw(key)).resolves.toEqual({ rollId: "roll", dice });
  const first = post.mock.calls[0]!;
  expect(first[0]).toBe("/api/v1/dice/roll");
  expect(first[1]).toMatchObject({ campaignId, expectedSeat: { id, role, createdAt }, expectedUserId: userId, visibility: "whisper", formula: abilityRollFormula });
  expect(first[2]?.idempotencyKey).toBe(key);
  expect(first[1]).not.toHaveProperty("pendingRollKey");
  expect(post.mock.calls[1]![2]?.idempotencyKey).toBe(first[2]?.idempotencyKey);
  const pending = draw(newCreationKey());
  seat.campaignId = "elsewhere";
  await expect(pending).rejects.toThrow("Check the roll");
  expect(post.mock.calls[2]![2]?.idempotencyKey).not.toBe(first[2]?.idempotencyKey);
  await expect(draw(newCreationKey())).rejects.toThrow("seat changed");
  expect(post).toHaveBeenCalledTimes(3);
});

it("bounds the wait for an ability roll without starting a second request", async () => {
  const { post, create, render } = table();
  vi.spyOn(api, "apiGet").mockResolvedValue({});
  await create.openCharacterCreator();
  renderToStaticMarkup(render().renderCharacterDialogs());
  const key = newCreationKey();
  vi.useFakeTimers();
  try {
    post.mockImplementationOnce((_path, _body, options) => new Promise((_resolve, reject) => {
      const signal = options!.signal!;
      signal.addEventListener("abort", () => reject(signal.reason));
    }));
    const check = expect(creator.onRollScores!(key)).rejects.toThrow("Retry the score roll");
    await vi.advanceTimersByTimeAsync(30_000);
    await check;
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[2]?.idempotencyKey).toBe(key);
  } finally {
    vi.useRealTimers();
  }
});

it("offers no dice action to a seat without dice.roll, and cancels superseded calculation requests", async () => {
  const { deviceSeat, post, create, render } = table();
  deviceSeat.permissions = deviceSeat.permissions.filter((grant) => grant !== "dice.roll");
  vi.spyOn(api, "apiGet").mockResolvedValue({});
  await create.openCharacterCreator();
  renderToStaticMarkup(render().renderCharacterDialogs());
  expect(creator.onRollScores).toBeUndefined();
  const controller = new AbortController();
  post.mockResolvedValueOnce({ preview: { ok: false, issues: [] } });
  await creator.onPreview!(template, { creationMode: "level-one-srd" }, controller.signal);
  expect(post.mock.calls[0]?.[2]?.signal).toBe(controller.signal);
  expect(post).toHaveBeenCalledTimes(1);
});

it("retains named confirmations and refreshes the currently viewed scene after both quick creates", async () => {
  const t = table();
  const pending = t.create.createCharacterFromTemplate(template);
  t.seat.sceneId = "next";
  await pending;
  expect(t.setStatus).toHaveBeenLastCalledWith("Kit created");
  await t.create.createSystemMonster();
  expect(t.setStatus).toHaveBeenLastCalledWith("Kit monster created");
  expect(t.refresh.mock.calls).toEqual(Array(2).fill([t.campaignId, "next", { syncStatus: false }]));
  const path = `/api/v1/campaigns/${t.campaignId}/systems/${template.systemId}`;
  expect(t.post.mock.calls.map(([url, body]) => [url, body])).toEqual([
    [path + "/characters", { name: template.name, templateId: template.id, ownerUserId: t.userId }],
    [path + "/monsters", { threatId: "goblin-minion" }]
  ]);
  expect(t.render().createdMonster).toEqual(t.actor);
  t.seat.userId = "guest";
  expect(t.render().createdMonster).toBeUndefined();
});

it.each(["campaignId", "userId"] as const)("ignores late responses and old callbacks after a change of %s", async (key) => {
  const t = table();
  const character = t.create.createCharacterFromTemplate(template);
  const monster = t.create.createSystemMonster();
  t.seat[key] = "other";
  await Promise.all([character, monster]);
  await t.create.createSystemMonster();
  expect(t.post).toHaveBeenCalledTimes(2);
  expect(t.refresh).not.toHaveBeenCalled();
  expect(t.setStatus).not.toHaveBeenCalled();
  t.seat[key] = t[key];
  expect(t.render().createdMonster).toBeUndefined();
});

it("ignores an abandoned monster response even after returning to the original table", async () => {
  const t = table();
  const pending = t.create.createSystemMonster();
  t.abort();
  await pending;
  expect(t.render().createdMonster).toBeUndefined();
  expect(t.setStatus).not.toHaveBeenCalled();
  expect(t.refresh).not.toHaveBeenCalled();
});

it("keeps import warnings through refresh and the import result on its own table", async () => {
  const t = table();
  t.create.setCharacterImportOpen(true);
  renderToStaticMarkup(t.render().renderCharacterDialogs());
  t.post.mockResolvedValueOnce({ actor: t.actor, items: [], import: { warnings: ["Normalized"] } });
  const input = { name: "Kit", data: {}, items: [], conditions: [], calculated: {}, ownerUserId: t.userId, reviewHash: "review" };
  await submitImport(input);
  expect(t.records.applyActorToSnapshot).toHaveBeenCalledWith(t.actor);
  expect(t.refresh).toHaveBeenCalledWith(t.campaignId, "first", { syncStatus: false });
  expect(t.setStatus).toHaveBeenLastCalledWith("Kit imported with 1 normalization warning");
  expect(t.render().importedActor).toEqual(t.actor);
  t.seat.campaignId = "other";
  expect(t.render().importedActor).toBeUndefined();
  await expect(submitImport(input)).rejects.toThrow("table changed");
  expect(t.post).toHaveBeenCalledOnce();
});
