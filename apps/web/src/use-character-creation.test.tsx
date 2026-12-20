import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import type { CharacterImportDialog } from "./character-import-dialog.js";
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
vi.mock("./deferred-panels.js", () => ({
  DeferredPanel: ({ children }: { children: ReactNode }) => children,
  LazyCharacterImportDialog(props: ComponentProps<typeof CharacterImportDialog>) {
    submitImport = props.onImport;
    return null;
  }
}));

const template = { id: "fighter", name: "Traveler", systemId: "dnd-5e-srd", actorType: "character", summary: "", items: [] };
function table() {
  const snapshot = createBlankCanvasDemoSnapshot();
  snapshot.systems = [{ id: template.systemId, name: "D&D", active: true, version: "1" }];
  const { campaignId, userId } = snapshot.members[0]!;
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
      realtimeSelectionRef: selection, requests, records, refresh, setStatus,
      selectActor: vi.fn(), selectInspectorTab: vi.fn()
    });
  }
  const create = render();
  return { campaignId, userId, actor, post, setStatus, refresh, records, render, create, seat: selection.current,
    abort: () => requests.abortWorkspaceRequests() };
}

afterEach(() => {
  hooks.values.length = 0;
  vi.restoreAllMocks();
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
