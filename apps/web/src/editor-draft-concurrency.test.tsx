import type { Actor, Campaign, Item, Encounter, JournalEntry, Scene, Token, WorldRecord, WorldRelation } from "@open-tabletop/core";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  values: [] as unknown[],
  cursor: 0,
  changed: false,
  effects: [] as (() => void)[],
  apiPost: vi.fn(),
  apiPatch: vi.fn(),
  apiGet: vi.fn()
}));

// Exercise the actual editor callbacks across stateful renders without a DOM
// dependency. Effects run after each render and state updates schedule a render.
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useId: () => "draft-input",
    useContext: () => undefined, // Standalone editor with no pending opportunity review.
    useDeferredValue: <T,>(value: T) => value,
    useCallback: <T,>(fn: T) => fn,
    useEffectEvent: <T,>(fn: T) => fn,
    useLayoutEffect: () => undefined,
    useState: <T,>(initial: T | (() => T)) => {
      const index = hooks.cursor++;
      if (!(index in hooks.values)) hooks.values[index] = typeof initial === "function" ? (initial as () => T)() : initial;
      return [hooks.values[index], (next: T | ((value: T) => T)) => {
        const value = typeof next === "function" ? (next as (value: T) => T)(hooks.values[index] as T) : next;
        if (!Object.is(value, hooks.values[index])) {
          hooks.values[index] = value;
          hooks.changed = true;
        }
      }];
    },
    useRef: <T,>(initial: T) => {
      const index = hooks.cursor++;
      if (!(index in hooks.values)) hooks.values[index] = { current: initial };
      return hooks.values[index];
    },
    useMemo: <T,>(factory: () => T) => factory(),
    useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    useEffect: (effect: () => void, deps?: unknown[]) => {
      const index = hooks.cursor++;
      const previous = hooks.values[index] as unknown[] | undefined;
      if (!deps || !previous || deps.length !== previous.length || deps.some((value, position) => !Object.is(value, previous[position]))) {
        hooks.effects.push(effect);
        hooks.values[index] = deps;
      }
    }
  };
});

vi.mock("./palette-launch.js", () => ({ usePaletteTarget: vi.fn() }));
vi.mock("react-dom", () => ({ createPortal: (children: ReactNode) => children }));

vi.mock("./api.js", async () => ({
  ...await vi.importActual<typeof import("./api.js")>("./api.js"),
  apiPost: hooks.apiPost,
  apiPatch: hooks.apiPatch,
  apiGet: hooks.apiGet
}));

import { ApiError, type CampaignMemberInfo, type CampaignSessionInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { useActorSheetPreferences } from "./actor-sheet-preferences.js";
import { CompendiumPanel } from "./compendium-panel.js";
import { CampaignRulesProfilePanel } from "./campaign-rules-profile.js";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { createDeviceDraft } from "./use-device-draft.js";
import { dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates } from "../../../packages/system-sdk/src/index.js";
import { CharacterCreatorDialog } from "./character-creator-dialog.js";
import type { CharacterPlanAccess } from "./character-plan.js";
import { suggestCharacter } from "./character-recommendations.js";
import { characterDraftKey } from "./character-draft-store.js";
import { ContentImportPanel } from "./content-import-panel.js";
import { emptyImportDraft, queueImportEntry } from "./content-import-draft.js";
import { defaultDndCustomContentDraft, DndCustomContentPanel } from "./dnd-custom-content-panel.js";
import { DndRulebooks } from "./dnd-rulebooks.js";
import { DndMonsterVariantPanel } from "./dnd-monster-variant-panel.js";
import { SheetBuilder } from "./sheet-builder.js";
import { startingPoints } from "./sheet-builder-presets.js";
import { useEncounterDraft, type EncounterDraft } from "./encounter-draft.js";
import { loreCreateAttempt, validCreateRevision, type RecoverableCreate } from "./lore-create-attempt.js";
import { HandoutEditor, HandoutLibraryPanel, type HandoutDraft, type HandoutLibraryItem } from "./handout-library-panel.js";
import { JournalEntryEditor, JournalPanel, type JournalDraft } from "./journal-panel.js";
import { JournalCanonReview } from "./journal-canon-review.js";
import { TokenNotesEditor } from "./token-notes-editor.js";
import GeometryDialog from "./map-geometry/dialog.js";
import { geometryDraft } from "./map-geometry/draft.js";
import { useGeometryHistory } from "./map-geometry/use-geometry-history.js";
import { MapSoundEditor } from "./map-sound-editor.js";
import { movementDraftKey, privatePlan, useMovementDraft } from "./movement-draft.js";
import MovementPlanner from "./movement-planner.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import { localDraftKey, readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { SessionDeskPanel, SessionEditor, sessionDraftFromSession } from "./session-desk-panel.js";
import { MarkdownDocument } from "./markdown-document.js";
import { WorldAtlasPanel, type WorldAtlasWorld } from "./world-atlas-panel.js";
import { WorldGraphPanel } from "./world-graph-panel.js";
import { RecordInputs, RelationInputs } from "./world-graph-fields.js";

interface ElementNode {
  type?: unknown;
  props: Record<string, unknown> & { children?: ReactNode };
}

function nodes(node: ReactNode): ElementNode[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object") return [];
  const element = node as ElementNode;
  return [element, ...nodes(element.props?.children)];
}

function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return node && typeof node === "object" ? text((node as ElementNode).props?.children) : "";
}

function find(root: ReactNode, predicate: (element: ElementNode) => boolean): ElementNode {
  const result = nodes(root).find(predicate);
  if (!result) throw new Error("Expected editor control was not rendered");
  return result;
}

const field = (root: ReactNode, label: string) => find(root, (node) => node.props?.["aria-label"] === label);
const button = (root: ReactNode, label: string) => find(root, (node) => node.type === "button" && text(node as ReactNode).trim() === label);
const call = (element: ElementNode, name: string, event?: unknown) => (element.props[name] as (value?: unknown) => unknown)(event);
const change = (root: ReactNode, label: string, value: string) => call(field(root, label), "onChange", { target: { value } });
const submit = (root: ReactNode, label?: string) => call(
  find(root, (node) => node.type === "form" && (!label || node.props["aria-label"] === label)),
  "onSubmit", { preventDefault() {} },
);

function render(renderEditor: () => ReactNode): ReactNode {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    hooks.cursor = 0;
    hooks.changed = false;
    hooks.effects = [];
    const result = renderEditor();
    for (const effect of hooks.effects) effect();
    if (!hooks.changed) return result;
  }
  throw new Error("Editor effects did not settle");
}

const oldRevision = "2026-09-05T12:00:00.000Z";
const newRevision = "2026-09-05T12:01:00.000Z";
const member: CampaignMemberInfo = {
  id: "seat", userId: "gm-1", user: { id: "gm-1", displayName: "GM" }, campaignId: "campaign-1", role: "gm", active: true,
  permissions: ["campaign.read", "handout.update", "handout.create", "handout.readSecret", "journal.update", "journal.readSecret"],
  createdAt: oldRevision, updatedAt: oldRevision,
};
const noop = () => undefined;
const asyncNoop = async () => undefined;

function session(): CampaignSessionInfo {
  return {
    id: "session-1", campaignId: "campaign-1", title: "Bridge session", number: 1,
    status: "planned", agenda: "Cross the old bridge", notes: "Bring rope", sceneIds: ["scene-a"], encounterIds: [],
    createdBy: "gm-1", updatedBy: "gm-1", createdAt: oldRevision, updatedAt: oldRevision
  };
}

function sessionProps(): ComponentProps<typeof SessionEditor> {
  return {
    session: session(), nextNumber: 2,
    scenes: [{ id: "scene-a", name: "Old bridge" }, { id: "scene-b", name: "Forest camp" }] as Scene[],
    encounters: [], canManage: true, canStart: true, busy: false,
    onSave: vi.fn(asyncNoop), onStart: vi.fn(asyncNoop), onComplete: asyncNoop, onDelete: asyncNoop, onCancel: noop
  };
}

it("confirms deletion only for the reviewed revision and forgets approval when a selection changes", () => {
  const onConfirm = vi.fn();
  const target = session();
  const draw = (entry?: CampaignSessionInfo, busy = false) => render(() => DeleteAction({
    confirmation: useDeleteConfirmation(entry), busy, keep: "Keep session", onConfirm,
  }));
  for (const changed of [
    { ...target, updatedAt: newRevision }, { ...target, campaignId: "another" }, { ...target, id: "another" }, undefined,
  ]) {
    call(button(draw(target), "Delete"), "onClick");
    expect(button(draw({ ...target }), "Confirm delete").props.disabled).toBe(false);
    expect(button(draw(changed), "Delete").props.disabled).toBe(!changed);
    expect(button(draw(target), "Delete").props.disabled).toBe(false);
  }
  call(button(draw(target), "Delete"), "onClick");
  expect(button(draw(target, true), "Confirm delete").props.disabled).toBe(true);
  call(button(draw(target), "Keep session"), "onClick");
  expect(onConfirm).not.toHaveBeenCalled();
  call(button(draw(target), "Delete"), "onClick");
  call(button(draw(target), "Confirm delete"), "onClick");
  expect(onConfirm).toHaveBeenCalledOnce();
});

function handout(): HandoutLibraryItem {
  return {
    id: "handout-1", campaignId: "campaign-1", title: "Bridge clue", body: "The rune points north",
    visibility: "public", visibleToUserIds: [], visibleToActorIds: [], assetIds: [], tags: [], readByUserIds: [],
    createdAt: oldRevision, updatedAt: oldRevision
  };
}

function handoutProps(): ComponentProps<typeof HandoutEditor> {
  return {
    campaignId: "campaign-1", currentUserId: "gm-1", item: handout(), worlds: [], members: [member], actors: [], assets: [],
    canManage: true, busy: false, onSave: vi.fn(async () => false), onCancel: noop
  };
}

function world(): WorldAtlasWorld {
  return { id: "world-1", campaignId: "campaign-1", name: "Ashen coast", description: "Original atlas description", createdAt: oldRevision, updatedAt: oldRevision };
}

function worldProps(): ComponentProps<typeof WorldAtlasPanel> {
  return {
    campaignId: "campaign-1", campaignUpdatedAt: oldRevision, worlds: [world()], worldRecords: [], worldRelations: [], scenes: [],
    selectedWorldId: "world-1", canCreate: true, canUpdateWorld: true, canAssignScenes: true, canDelete: true,
    onWorldsChange: vi.fn(), onWorldRecordsChange: noop, onWorldRelationsChange: noop,
    onSelectWorld: noop, onSceneUpdated: noop, onRefreshSharedState: asyncNoop, onStatus: noop
  };
}

beforeEach(() => {
  hooks.values = [];
  hooks.cursor = 0;
  hooks.effects = [];
  hooks.apiPost.mockReset();
  hooks.apiPatch.mockReset();
  hooks.apiGet.mockReset();
  const storage = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  } });
});

afterEach(() => vi.unstubAllGlobals());

it("opens loadout only for a new available search target and lets a user navigate away", () => {
  const actor = { id: "actor", campaignId: member.campaignId, createdAt: oldRevision } as Actor;
  let view!: ReturnType<typeof useActorSheetPreferences>;
  const draw = (itemId: string, ids: string[]) => {
    render(() => {
      view = useActorSheetPreferences(member, { ...actor }, { itemId, items: ids.map((id) => ({ id, actorId: actor.id }) as Item) });
      return null;
    });
    return view;
  };
  expect(draw("sword", []).sheetView).toBe("stats");
  draw("sword", ["sword"]);
  expect(draw("sword", ["sword"]).sheetView).toBe("loadout");
  view.setSheetView("actions");
  expect(draw("sword", ["sword", "bow"]).sheetView).toBe("actions");
  draw("bow", ["sword", "bow"]);
  expect(draw("bow", ["sword", "bow"]).sheetView).toBe("loadout");
});

it("keeps the chosen system and query on compendium refresh and honors new search links", () => {
  hooks.apiGet.mockImplementation(() => new Promise(() => {}));
  const draw = (initialSearch = "Longsword") => render(() => CompendiumPanel({
    campaignId: member.campaignId, initialSystemId: "generic", initialSearch,
    systems: ["generic", "other"].map(id => ({ id, name: id })) as ComponentProps<typeof CompendiumPanel>["systems"],
    actors: [], items: [], canUpdateActor: () => false, onMutation: noop, onStatus: noop,
  }));
  const query = (root: ReactNode) => find(root, node => typeof node.props.onQuery === "function");
  change(draw(), "System", "other");
  call(query(draw()), "onQuery", "bow");
  expect(field(draw(), "System").props.value).toBe("other");
  expect(query(draw()).props.query).toBe("bow");
  expect(query(draw("Ring")).props.query).toBe("Ring");
});

it("shows a rules save confirmation for the returned revision until the next edit", async () => {
  let campaign = { id: member.campaignId, updatedAt: oldRevision } as Campaign;
  const draw = () => render(() => CampaignRulesProfilePanel({
    campaign, onSaved: updated => { campaign = updated; }, onRefresh: asyncNoop
  }));
  hooks.apiPatch.mockResolvedValue({ ...campaign, updatedAt: newRevision });
  call(button(draw(), "Save table rules"), "onClick");
  await vi.waitFor(() => expect(campaign.updatedAt).toBe(newRevision));
  expect(text(draw())).toContain("Campaign rules profile saved.");
  change(draw(), "Campaign rules version", "fresh");
  expect(text(draw())).not.toContain("Campaign rules profile saved.");
});

function blockNextRemoval() {
  vi.spyOn(window.localStorage, "removeItem").mockImplementationOnce(() => { throw new Error("Blocked"); });
}

describe("discarding device drafts", () => {
  const scene: Scene = { id: "bridge", campaignId: member.campaignId, createdAt: oldRevision, updatedAt: oldRevision,
    name: "Bridge", width: 800, height: 600, gridType: "square", gridSize: 50, active: true, sortOrder: 1,
    walls: [], lights: [], fog: [], annotations: [], metadata: {} };

  it("retains map edits and undo history until Load latest removes the reviewed copy", () => {
    const key = localDraftKeyForSeat("map-geometry", member, scene.id)!;
    const edits = { walls: [{ id: "wall", x1: 0, y1: 0, x2: 100, y2: 0, blocksVision: true }],
      lights: [{ id: "light", x: 50, y: 50, radius: 25, color: "#ffaa00" }] };
    const latest = { ...scene, updatedAt: newRevision };
    let history!: ReturnType<typeof useGeometryHistory>;
    const view = (map: Scene) => render(() => {
      history = useGeometryHistory(map, undefined, key);
      return history.notice;
    });
    view(scene);
    history.commit({ geometry: edits });
    view(latest);
    blockNextRemoval();
    expect(history.latest()).toBe(false);
    expect(text(view(latest))).toContain("Couldn’t remove the draft");
    expect(history.base).toBe(scene);
    expect(history.geometry).toEqual(edits);
    expect(history.canUndo).toBe(true);
    expect(readLocalDraft(key)).toMatchObject({ after: edits });
    expect(history.latest()).toBe(true);
    expect(text(view(latest))).toBe("");
    expect(history.base).toBe(latest);
    expect(history.canUndo).toBe(false);
    expect(readLocalDraft(key)).toBeUndefined();
  });

  it("keeps stale sound edits and the preview until a successful reload", () => {
    const deviceSeat: CampaignMemberInfo = { ...member, permissions: ["campaign.update", "scene.read", "scene.update", "token.reveal"] };
    const key = privateMapDraftKey("map-sounds", scene, deviceSeat)!;
    const draft = { revision: oldRevision, selected: 0,
      zones: [{ x: 120, y: 100, radius: 200, volume: 0.6, walls: "muffle", sound: "forge" }] };
    writeLocalDraft(key, draft);
    const endPreview = vi.fn();
    const view = () => render(() => MapSoundEditor({
      editor: { scene: { ...scene, updatedAt: newRevision }, deviceSeat, save: vi.fn() }, active: true, quiet: false,
      busy: false, run: vi.fn(), play: vi.fn(), toggle: vi.fn(), tracks: [], endPreview, preview: vi.fn(),
    }));
    blockNextRemoval();
    call(button(view(), "Reload sounds"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(readLocalDraft(key)).toEqual(draft);
    expect(endPreview).not.toHaveBeenCalled();
    call(button(view(), "Reload sounds"), "onClick");
    expect(endPreview).toHaveBeenCalledOnce();
    expect(readLocalDraft(key)).toBeUndefined();
  });

  it("allows leaving the map editor without another erase attempt when storage stays blocked", () => {
    const draftKey = localDraftKeyForSeat("map-geometry", member, scene.id)!;
    const draft = geometryDraft(scene, { walls: [], lights: [{ id: "light", x: 50, y: 50, radius: 25, color: "#ffaa00" }] });
    writeLocalDraft(draftKey, draft);
    const onClose = vi.fn(), onSave = vi.fn();
    const view = () => render(() => GeometryDialog({ scene, draftKey, tokens: [], onClose, onSave }));
    call(field(view(), "Close walls and lights"), "onClick");
    expect(text(view())).not.toContain("Close without deleting");
    blockNextRemoval();
    call(button(view(), "Discard changes"), "onClick");
    expect(onClose).not.toHaveBeenCalled();
    expect(text(view())).toContain("may lose changes");
    call(button(view(), "Close without deleting"), "onClick");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
    expect(readLocalDraft(draftKey)).toEqual(draft);
  });

  it("can leave a move with a missing follower after cancellation fails to erase the saved plan", () => {
    const tokens = ["scout", "guide"].map(id => ({ id, sceneId: scene.id, updatedAt: oldRevision } as Token));
    const deviceSeat: CampaignMemberInfo = { ...member, permissions: ["token.move"] };
    const scope = { deviceSeat, userId: member.userId, scene, eligible: [tokens[0]!], order: ["scout", "guide"], setOrder: vi.fn() };
    const key = movementDraftKey(scope)!;
    const plan = privatePlan(scene, tokens, false, { budgetText: "25", mode: "formation", dash: false, avoid: false, via: [] });
    writeLocalDraft(key, plan);
    const onClose = vi.fn(), onPersist = vi.fn();
    const view = () => render(() => MovementPlanner({
      ...scope, board: {} as HTMLDivElement, actors: new Map(), tokens: scope.eligible, arrowDelta: noop, onClose, onPersist,
    }));
    blockNextRemoval();
    call(button(view(), "Close"), "onClick");
    expect(onClose).not.toHaveBeenCalled();
    expect(text(view())).toContain("may lose changes");
    call(button(view(), "Close without deleting"), "onClick");
    expect(onClose).toHaveBeenCalledOnce();
    expect(onPersist).not.toHaveBeenCalled();
    expect(readLocalDraft(key)).toEqual(plan);
  });

  it("never activates a recovered route or switches leaders after a failed discard", () => {
    const eligible = ["scout", "guide"].map(id => ({ id, sceneId: scene.id, updatedAt: oldRevision } as Token));
    const deviceSeat: CampaignMemberInfo = { ...member, permissions: ["token.move"] };
    const scope = { deviceSeat, userId: member.userId, scene, eligible, order: ["scout"], setOrder: vi.fn() };
    const key = movementDraftKey(scope)!;
    const plan = privatePlan(scene, eligible, false, {
      budgetText: "25", mode: "single-file", dash: false, avoid: false, via: [], selected: { x: 100, y: 100 }
    });
    writeLocalDraft(key, plan);
    let movement!: ReturnType<typeof useMovementDraft>;
    const view = () => render(() => {
      movement = useMovementDraft(scope, [eligible[0]!], noop);
      return <>{movement.warning}{movement.notice(noop)}</>;
    });
    blockNextRemoval();
    call(button(view(), "Discard draft"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(movement.active).toBeUndefined();
    expect(text(view())).toContain("Resume plan");
    expect(readLocalDraft(key)).toEqual(plan);
    blockNextRemoval();
    movement.setOrder(["guide"]);
    expect(scope.setOrder).not.toHaveBeenCalled();
    view();
    movement.setOrder(["guide"]);
    expect(scope.setOrder).toHaveBeenCalledWith(["guide"]);
    expect(readLocalDraft(key)).toBeUndefined();
  });

  it("retains unsent token notes through a blocked removal and remount until retry", () => {
    Object.assign(window, { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const drafts = new Map();
    const update = vi.fn();
    const token = { id: "token", sceneId: "scene", notes: "Shared", createdAt: oldRevision, updatedAt: oldRevision } as Token;
    const seat: CampaignMemberInfo = { ...member, permissions: ["campaign.read", "token.read", "token.update"] };
    const view = () => render(() => TokenNotesEditor({ token, seat, canEdit: true, demo: false, drafts, update }));
    change(view(), "Token notes", "Still private");
    blockNextRemoval();
    call(button(view(), "Discard draft"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(drafts.size).toBe(1);
    hooks.values = [];
    expect(field(view(), "Token notes").props.value).toBe("Still private");
    call(button(view(), "Discard draft"), "onClick");
    expect(field(view(), "Token notes").props.value).toBe("Shared");
    expect(drafts.size).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it("does not claim a new journal draft was discarded until the browser removes it", () => {
    const onCreate = vi.fn();
    const view = () => render(() => JournalPanel({
      campaignId: member.campaignId, currentUserId: member.userId, journals: [], actors: [], linkTargets: [],
      members: [{ ...member, permissions: [...member.permissions, "journal.create"] }],
      canCreate: true, canUpdate: true, canDelete: false, canReadHistory: false, canCanonReview: false,
      onCreate, onUpdate: asyncNoop, onDelete: asyncNoop, onGenerateRecap: asyncNoop, onCanonReview: asyncNoop
    }));
    change(view(), "Journal body", "Unshared plans");
    blockNextRemoval();
    call(button(view(), "Discard journal draft"), "onClick");
    expect(field(view(), "Journal body").props.value).toBe("Unshared plans");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(text(view())).not.toContain("Draft discarded.");
    call(button(view(), "Discard journal draft"), "onClick");
    expect(text(view())).toContain("Draft discarded.");
    expect(field(view(), "Journal body").props.value).toBe("");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("keeps a private review note until it can safely load the new revision", () => {
    const onApply = vi.fn();
    const journal = { title: "Bridge", canonReviewNote: "Shared with managers" } as JournalEntry;
    const view = (revision: string) => render(() => JournalCanonReview({ journal, revision, storageKey: "review", busy: false, onApply }));
    change(view(oldRevision), "Canon review note for Bridge", "Unsent");
    blockNextRemoval();
    call(button(view(newRevision), "Discard draft and load latest review"), "onClick");
    expect(field(view(newRevision), "Canon review note for Bridge").props.value).toBe("Unsent");
    expect(text(view(newRevision))).toContain("Couldn’t remove the draft");
    call(button(view(newRevision), "Discard draft and load latest review"), "onClick");
    expect(field(view(newRevision), "Canon review note for Bridge").props.value).toBe(journal.canonReviewNote);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("closes the handout editor only after a successful removal", () => {
    const props = handoutProps();
    props.onCancel = vi.fn();
    const view = () => render(() => HandoutEditor(props));
    change(view(), "Handout body", "My draft");
    const key = localDraftKeyForSeat("handout", member, "handout-1")!;
    blockNextRemoval();
    call(button(view(), "Discard draft"), "onClick");
    expect(props.onCancel).not.toHaveBeenCalled();
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(readLocalDraft(key)).toMatchObject({ body: "My draft" });
    call(button(view(), "Discard draft"), "onClick");
    expect(props.onCancel).toHaveBeenCalledOnce();
    expect(readLocalDraft(key)).toBeUndefined();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("does not close a handout editor when another tab saved a newer draft", () => {
    const props = handoutProps();
    props.onCancel = vi.fn();
    const view = () => render(() => HandoutEditor(props));
    change(view(), "Handout body", "My draft");
    const key = localDraftKeyForSeat("handout", member, "handout-1")!;
    const newer = { ...readLocalDraft<HandoutDraft>(key), body: "Other tab" };
    writeLocalDraft(key, newer);
    call(button(view(), "Discard draft"), "onClick");
    expect(field(view(), "Handout body").props.value).toBe("My draft");
    expect(text(view())).toContain("device copy changed");
    expect(readLocalDraft(key)).toEqual(newer);
    expect(props.onCancel).not.toHaveBeenCalled();
    expect(props.onSave).not.toHaveBeenCalled();
  });
});

function expectSameCreateRequest() {
  const [initial, retry] = hooks.apiPost.mock.calls;
  expect(initial?.[2]?.idempotencyKey).toBeTruthy();
  expect(initial?.slice(0, 2)).toEqual(retry?.slice(0, 2));
  expect(initial?.[2]).toEqual({ idempotencyKey: retry?.[2]?.idempotencyKey, onReplay: expect.any(Function) });
  expect(retry?.[2]?.onReplay).toEqual(expect.any(Function));
}

it("retains an uncertain receipt after a replay conflict and never clears a later edit in either tab", async () => {
  type Draft = RecoverableCreate<{ title: string }>;
  const key = localDraftKeyForSeat("handout", member, "new")!;
  const editor = createDeviceDraft<Draft | undefined>(key, undefined,
    (value): value is Draft => validCreateRevision(value) && typeof (value as Draft).title === "string");
  const prepare = (enabled = true) => loreCreateAttempt(editor.snapshot().value, { title: "Map" }, editor.setValue, enabled, false);
  const stale = new ApiError("Stale", 409, { code: "stale_write" }, "");
  await expect(prepare().begin(oldRevision)!.send(async () => { throw stale; })).rejects.toBe(stale);
  expect(prepare().pending).toBe(false);
  await expect(prepare().begin(oldRevision)!.send(async () => { throw new TypeError("Offline"); })).rejects.toThrow("Offline");
  expect(prepare().pending).toBe(true);
  expect(prepare(false).begin(newRevision)).toBeUndefined();
  const retry = prepare().begin(newRevision)!;
  await expect(retry.send(async () => { throw stale; })).rejects.toBe(stale);
  expect(prepare().pending).toBe(true);
  editor.setValue({ title: "Newer in this tab" });
  retry.confirm();
  expect(editor.snapshot().value?.title).toBe("Newer in this tab");
  const latest = prepare().begin(newRevision)!;
  writeLocalDraft(key, { title: "Other tab" });
  latest.confirm();
  expect(readLocalDraft(key)).toEqual({ title: "Other tab" });
  expect(editor.snapshot().status).toBe("conflict");
  expect(validCreateRevision({ pendingCampaignRevision: "not a timestamp" })).toBe(false);
});

it("recovers the exact handout create after a lost response without inserting an obsolete receipt", async () => {
  const props: ComponentProps<typeof HandoutLibraryPanel> = {
    campaignId: member.campaignId, campaignUpdatedAt: oldRevision, currentUserId: member.userId, members: [member],
    actors: [], worlds: [], assets: [], handouts: [], canCreate: true, canUpdate: true, canDelete: true,
    onHandoutsChange: vi.fn(), onRefreshSharedState: vi.fn(asyncNoop), onStatus: vi.fn(),
  };
  const open = () => call(field(render(() => HandoutLibraryPanel(props)), "Create handout"), "onClick");
  const editor = () => render(() => HandoutEditor(find(HandoutLibraryPanel(props),
    (node) => node.type === HandoutEditor).props as ComponentProps<typeof HandoutEditor>));
  open();
  change(editor(), "Handout title", "A lost letter");
  change(editor(), "Handout visibility", "gm_only");
  hooks.apiPost.mockRejectedValueOnce(new TypeError("Connection lost")).mockResolvedValueOnce(handout());
  submit(editor());
  await vi.waitFor(() => expect(props.onStatus).toHaveBeenCalledOnce());
  const key = localDraftKeyForSeat("handout", member, "new")!;
  expect(readLocalDraft(key)).toMatchObject({ title: "A lost letter", visibility: "gm_only", pendingCampaignRevision: oldRevision });
  hooks.values = [];
  props.campaignUpdatedAt = newRevision;
  open();
  expect(field(editor(), "Handout title").props.disabled).toBe(true);
  expect(button(editor(), "Retry handout save").props.disabled).toBe(false);
  expect(hooks.apiPost).toHaveBeenCalledOnce();
  submit(editor());
  await vi.waitFor(() => expect(readLocalDraft(key)).toBeUndefined());
  expectSameCreateRequest();
  expect(hooks.apiPost.mock.calls[1]?.[1]).toMatchObject({ expectedUpdatedAt: oldRevision, title: "A lost letter" });
  expect(hooks.apiPost.mock.calls[1]?.[1]).not.toHaveProperty("pendingCampaignRevision");
  expect(props.onHandoutsChange).not.toHaveBeenCalled();
  expect(props.onRefreshSharedState).toHaveBeenCalledOnce();
});

describe("discarding unpublished builder content", () => {
  const seat: CampaignMemberInfo = { ...member, permissions: ["campaign.read", "campaign.update", "actor.create"] };
  const campaignId = seat.campaignId;
  const builder = { campaignId, seat, campaignUpdatedAt: oldRevision, onStatus: noop };
  const input = (root: ReactNode, label: string) => find(root, (node) => node.props?.label === label);

  // The public builder components use a seat-keyed editor for their hook state.
  function innerEditor(element: ReactNode) {
    const { type, props } = element as ElementNode;
    if (typeof type !== "function") throw new Error("Expected a mounted editor");
    return type(props);
  }

  it("follows a refreshed entry until typing and preserves an unchanged campaign copy", async () => {
    const entry = (name: string, updatedAt: string) => ({
      item: { id: "spell", name, updatedAt },
      draft: { ...defaultDndCustomContentDraft("spell"), name },
      entry: { type: "spell", provenance: { contentVersion: "1", license: { name: "Private" } } },
      book: { id: "book", name: "Library", edited: true },
    });
    hooks.apiGet.mockResolvedValueOnce([entry("River stone", oldRevision)])
      .mockResolvedValue([entry("River stone here", newRevision)]);
    const panel = DndCustomContentPanel({ ...builder, onMutation: noop });
    const view = () => render(() => innerEditor(panel));
    const ready = () => vi.waitFor(() => expect(button(view(), "Edit").props.disabled).toBe(false));
    const reload = () => call(find(view(), node => node.type === DndRulebooks), "reload");
    await ready();
    call(button(view(), "Edit"), "onClick");
    expect(input(view(), "Name").props.value).toBe("River stone");
    reload();
    await ready();
    expect(input(view(), "Name").props.value).toBe("River stone here");
    call(input(view(), "Name"), "onChange", "Unsaved spell");
    reload();
    await ready();
    expect(input(view(), "Name").props.value).toBe("Unsaved spell");
    expect(button(view(), "Preview").props.disabled).toBe(false);
    expect(text(view())).not.toContain("This entry changed");
  });

  it("holds a custom draft and the requested type until removal succeeds", () => {
    hooks.apiGet.mockResolvedValue([]);
    const panel = DndCustomContentPanel({ ...builder, onMutation: noop });
    const view = () => render(() => innerEditor(panel));
    call(input(view(), "Name"), "onChange", "Glass dragon");
    call(input(view(), "Content type"), "onChange", "spell");
    blockNextRemoval();
    call(button(view(), "Confirm discard"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(input(view(), "Name").props.value).toBe("Glass dragon");
    expect(input(view(), "Content type").props.value).toBe("monster");
    call(button(view(), "Confirm discard"), "onClick");
    expect(input(view(), "Content type").props.value).toBe("spell");
    expect(text(view())).not.toContain("Discard draft");
    expect(hooks.apiPost).not.toHaveBeenCalled();
  });

  it.each(["variant", "template"])("keeps the monster %s draft in the workshop for retry", async (kind) => {
    hooks.apiGet.mockResolvedValue([]);
    const panel = DndMonsterVariantPanel({ ...builder, onVariantCreated: noop, onCampaignMutation: noop });
    const view = () => render(() => innerEditor(panel));
    if (kind === "template") call(button(view(), "Manage templates"), "onClick");
    const label = kind === "template" ? "Template name" : "Variant name";
    const discard = () => call(button(view(), "Discard " + kind + " draft"), "onClick");
    await vi.waitFor(() => expect(input(view(), label)).toBeDefined());
    call(input(view(), label), "onChange", "Untamed");
    blockNextRemoval();
    discard();
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(input(view(), label).props.value).toBe("Untamed");
    discard();
    expect(input(view(), label).props.value).toBe("");
    expect(hooks.apiPost).not.toHaveBeenCalled();
  });

  it("keeps the sheet and discard confirmation after a device failure", () => {
    vi.stubGlobal("document", { body: {} });
    const key = localDraftKeyForSeat("sheet-builder", seat)!;
    const draft = startingPoints[0]!.draft;
    writeLocalDraft(key, draft);
    const panel = SheetBuilder({
      open: true, close: noop, systems: [], canManage: true, canCreate: true,
      context: { campaign: { id: campaignId, updatedAt: oldRevision }, seat, currentUserId: seat.userId,
        canRegisterSystem: false, onChanged: asyncNoop, onOpenActorSheet: noop },
    });
    const view = () => render(() => innerEditor(panel));
    call(button(view(), "Discard draft"), "onClick");
    blockNextRemoval();
    call(button(view(), "Confirm discard"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(readLocalDraft(key)).toEqual(draft);
    call(button(view(), "Confirm discard"), "onClick");
    expect(text(view())).not.toContain("Confirm discard");
    expect(readLocalDraft(key)).toBeUndefined();
  });

  it("leaves the final queued import in the editor until it can be removed", () => {
    const draftKey = localDraftKeyForSeat("content-import", seat)!;
    const draft = queueImportEntry({ ...emptyImportDraft(), name: "Hidden tower" });
    writeLocalDraft(draftKey, draft);
    const props: ComponentProps<typeof ContentImportPanel> = {
      draftKey, assets: [], assetSearch: "", setAssetSearch: noop, assetFolder: "", setAssetFolder: noop, assetTags: "",
      setAssetTags: noop, assetStatus: "", onRetryFailedAssetUpload: asyncNoop, onDismissFailedAssetUpload: noop,
      lifecycleReason: "", setLifecycleReason: noop, onUploadAsset: asyncNoop, onSetSceneBackground: asyncNoop,
      onPlaceAssetToken: asyncNoop, onUpdateAssetMetadata: asyncNoop, onUpdateAssetLifecycle: asyncNoop,
      onCreateAssetDeliveryUrl: asyncNoop, imports: [], status: "", onPreview: vi.fn(asyncNoop), onAnalyzePdf: asyncNoop,
      onApply: asyncNoop, onRollback: asyncNoop, onDelete: asyncNoop, canManage: true, canProposeAiChanges: false,
      canCreateAsset: false, canUpdateScene: false, canCreateToken: false,
    };
    const view = () => render(() => ContentImportPanel(props));
    blockNextRemoval();
    call(button(view(), "Remove"), "onClick");
    expect(text(view())).toContain("Couldn’t remove the draft");
    expect(text(view())).toContain("Hidden tower");
    expect(readLocalDraft(draftKey)).toEqual(draft);
    call(button(view(), "Remove"), "onClick");
    expect(readLocalDraft(draftKey)).toBeUndefined();
    expect(props.onPreview).not.toHaveBeenCalled();
  });

  it.each(["disconnected", "rejected", "confirmed"])("marks player sends until delivery is known, including on reload · %s", async (outcome) => {
    const player: CampaignMemberInfo = { ...seat, role: "player", permissions: ["campaign.read", "actor.read", "actor.updateOwned"] };
    const origins = dnd5eSrdCharacterOrigins();
    const templates = dnd5eSrdCharacterTemplates();
    const key = characterDraftKey(player, true)!;
    const input = suggestCharacter("wizard", origins, { name: "Juniper", ownerUserId: player.userId })!;
    writeLocalDraft(key, { templateId: "wizard", stepIndex: 3, input });
    const notice = "Your GM may already have this plan. Check Party or your shared plan before sending again.";
    const onClose = vi.fn();
    const update = vi.fn<CharacterPlanAccess["update"]>(async (_command, accept) => {
      if (outcome === "disconnected") throw new TypeError("Offline");
      if (outcome === "rejected") throw new ApiError("Rejected", 409, {}, "");
      accept?.();
    });
    const view = () => render(() => {
      const dialog = CharacterCreatorDialog({
        campaignId, currentUserId: player.userId, deviceSeat: player, members: [player],
        templates, origins, planning: { gm: false, seat: player, plans: [], update }, onClose, onCreate: asyncNoop
      });
      return typeof dialog.type === "function" ? innerEditor(dialog) : dialog;
    });
    expect(text(view())).not.toContain(notice);
    call(button(view(), "Resume saved draft"), "onClick");
    call(button(view(), "Send to GM"), "onClick");
    expect(update).toHaveBeenCalledOnce();
    expect(JSON.stringify(update.mock.calls[0]?.[0])).not.toContain("planSendUnconfirmed");
    if (outcome !== "confirmed") expect(readLocalDraft(key)).toMatchObject({ planSendUnconfirmed: true });
    await Promise.resolve();
    if (outcome === "confirmed") {
      expect(readLocalDraft(key)).toBeUndefined();
      expect(onClose).toHaveBeenCalledOnce();
      return;
    }
    const uncertain = outcome === "disconnected";
    expect(text(view()).includes(notice)).toBe(uncertain);
    expect(readLocalDraft(key)).toMatchObject({ input: { name: "Juniper" } });
    hooks.values = []; // Reopen from the device copy after reconnecting.
    expect(text(view()).includes(notice)).toBe(uncertain);
    call(button(view(), "Resume saved draft"), "onClick");
    expect(text(view()).includes(notice)).toBe(uncertain);
    expect(update).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(["failed", "conflict", "empty"])("discards character creation against the reviewed device state (%s)", (reason) => {
    const key = characterDraftKey(seat)!;
    const onClose = vi.fn();
    const onCreate = vi.fn(asyncNoop);
    const view = () => render(() => innerEditor(CharacterCreatorDialog({
      campaignId, currentUserId: seat.userId, deviceSeat: seat, members: [seat], onClose, onCreate,
      templates: [{ id: "fighter", name: "Fighter", summary: "A martial class", systemId: "dnd-5e-srd", actorType: "character", items: [] }],
    })));
    if (reason === "empty") vi.spyOn(window.localStorage, "setItem").mockImplementationOnce(() => { throw new Error("Quota"); });
    call(field(view(), "Character creator"), "onChange");
    const discard = button(view(), "Discard draft");
    const prior = window.localStorage.getItem(key);
    call(discard, "onClick");
    const confirm = find(view(), (node) => !!node.props?.onDiscard);
    expect(confirm.props.step).toBe("choose");
    expect(onClose).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(key)).toBe(prior);
    if (reason === "conflict") writeLocalDraft(key, "Other tab");
    else blockNextRemoval();
    call(confirm, "onDiscard");
    if (reason === "empty") {
      expect(prior).toBeNull();
      expect(window.localStorage.removeItem).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledOnce();
      expect(onCreate).not.toHaveBeenCalled();
      return;
    }
    expect(prior).not.toBeNull();
    if (reason === "failed") expect(window.localStorage.getItem(key)).toBe(prior);
    const prompt = find(view(), (node) => !!node.props?.onDiscard);
    expect(prompt.props.step).toBe(reason);
    expect(onClose).not.toHaveBeenCalled();
    if (reason === "failed") call(prompt, "onDiscard");
    else {
      expect(readLocalDraft(key)).toBe("Other tab");
      call(prompt, "onLeave");
    }
    expect(onClose).toHaveBeenCalledOnce();
    expect(onCreate).not.toHaveBeenCalled();
  });
});

describe("private encounter compositions", () => {
  const draftKey = localDraftKeyForSeat("encounter-builder", member, "dnd-5e-srd")!;
  const first = { name: "Watch", partyActorIds: ["rook"], threats: [{ id: "guard", count: 3 }] };
  function editor(saved?: Encounter, catalogReady = true) {
    hooks.cursor = 0;
    return useEncounterDraft({ actorIds: ["rook"], threats: [{ id: "guard" }], catalogReady,
      saved, busy: false, canSave: true, draftKey });
  }

  it("keeps an unreviewed encounter available to retry when removal fails", () => {
    writeLocalDraft(draftKey, first);
    call(button(editor().discard, "Discard draft"), "onClick");
    blockNextRemoval();
    call(button(editor().recovery, "Confirm discard"), "onClick");
    expect(text(editor().recovery)).toContain("Couldn’t remove the draft");
    expect(editor().fields).toEqual(first);
    expect(editor().ready).toBe(false);
    expect(readLocalDraft(draftKey)).toEqual(first);
    call(button(editor().recovery, "Confirm discard"), "onClick");
    expect(editor().hasLocal).toBe(false);
    expect(readLocalDraft(draftKey)).toBeUndefined();
  });

  it("keeps a separate new composition when editing a saved plan and excludes links", () => {
    expect(editor().hasLocal).toBe(false);
    expect(readLocalDraft(draftKey)).toBeUndefined();
    editor().change(first);
    const saved = { id: "a", name: "Elsewhere", threats: [{ id: "guard", count: 4 }] } as Encounter;
    editor().open(saved);
    editor(saved).change({ name: "Temporary change" });
    expect(editor(saved).fields.name).toBe("Temporary change");
    expect(readLocalDraft(draftKey)).toEqual(first);
    editor(saved).open();
    expect(editor().fields).toEqual(first);
    expect(editor().ready).toBe(false);
    editor().change({ name: "Should be locked" });
    expect(readLocalDraft(draftKey)).toEqual(first);
    call(button(editor().recovery, "Resume draft"), "onClick");
    expect(editor().ready).toBe(true);
    editor().change({ name: "https://example.test/private" });
    expect(readLocalDraft(draftKey)).toBeUndefined();
    expect(editor().fields.name).toContain("example.test");
  });

  it("requires review before discarding missing references, preserves selections and honors cross-tab edits", () => {
    const full = { ...first, partyActorIds: ["rook", "absent"], threats: [...first.threats, { id: "missing", count: 1 }] };
    writeLocalDraft(draftKey, full);
    expect(editor(undefined, false).locked).toBe(true);
    expect(editor().ready).toBe(false);
    expect(text(editor().recovery)).toContain("1 party member and 1 threat type");
    expect(readLocalDraft(draftKey)).toEqual(full);
    call(button(editor().recovery, "Use available choices"), "onClick");
    expect(editor().fields).toEqual(first);
    expect(editor().ready).toBe(true);
    call(button(editor().discard, "Discard draft"), "onClick");
    const revised = { ...first, name: "A different tab" };
    writeLocalDraft(draftKey, revised);
    call(button(editor().recovery, "Confirm discard"), "onClick");
    expect(text(editor().recovery)).toContain("device copy changed");
    expect(editor().fields).toEqual(first);
    expect(readLocalDraft(draftKey)).toEqual(revised);
  });

  it("pins both revision and ordered body across reload and leaves an edit made during recovery", async () => {
    editor().change(first);
    const create = editor().creating.begin(oldRevision)!;
    await expect(create.send(async () => { throw new TypeError("Offline"); })).rejects.toThrow("Offline");
    hooks.values = [];
    expect(editor().creating.pending).toBe(true);
    expect(editor().locked).toBe(true);
    expect(editor().fields).toMatchObject(first);
    const retry = editor().creating.begin(newRevision)!;
    expect(retry.retry).toBe(true);
    expect(await retry.send(async (revision) => revision)).toBe(oldRevision);
    call(button(editor().recovery, "Edit as new"), "onClick");
    call(button(editor().recovery, "Resume draft"), "onClick");
    editor().change({ name: "Revised" });
    retry.confirm();
    expect(readLocalDraft<EncounterDraft>(draftKey)).toEqual({ ...first, name: "Revised" });
    expect(hooks.apiPost).not.toHaveBeenCalled();
  });
});

describe("session editor revision and activation safety", () => {
  it.each([
    { lostScenes: ["gone-scene"], lostEncounters: [] },
    { lostScenes: [], lostEncounters: ["gone-encounter"] },
    { lostScenes: ["gone-scene"], lostEncounters: ["gone-encounter"] },
  ])("reviews unavailable draft links before removing only those IDs ($lostScenes, $lostEncounters)", ({ lostScenes, lostEncounters }) => {
    const props = sessionProps();
    props.session = undefined;
    props.draftKey = "new-plan";
    props.onDraftChange = vi.fn();
    props.encounters = [{ id: "watch", name: "Night watch" }] as Encounter[];
    const draft = {
      ...sessionDraftFromSession(), title: "The crossing", agenda: "Approach at dusk", notes: "Bring rope",
      scheduledFor: "2030-07-14T09:00", sceneIds: ["scene-b", ...lostScenes, "scene-a"], encounterIds: [...lostEncounters, "watch"],
    };
    const plan = { draft, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, requestKey: "a".repeat(36) };
    writeLocalDraft(props.draftKey, plan);
    const editor = () => render(() => SessionEditor(props));
    const blocked = editor();
    expect(text(blocked)).toContain("Review unavailable links");
    expect(text(blocked)).toContain("Scenes to keep · Forest camp, Old bridge");
    expect(text(blocked)).toContain("Encounters to keep · Night watch");
    expect(button(blocked, "Save").props.disabled).toBe(true);
    submit(blocked);
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onDraftChange).not.toHaveBeenCalled();
    expect(readLocalDraft(props.draftKey)).toEqual(plan);

    call(button(blocked, "Remove unavailable links"), "onClick");
    expect(props.onDraftChange).toHaveBeenCalledOnce();
    const revised = readLocalDraft<typeof plan>(props.draftKey)!;
    expect(revised.requestKey).not.toBe(plan.requestKey);
    expect(revised.draft).toEqual({ ...draft, sceneIds: ["scene-b", "scene-a"], encounterIds: ["watch"] });
    expect(props.onSave).not.toHaveBeenCalled();
    hooks.values = [];
    const reopened = editor();
    expect(text(reopened)).not.toContain("Review unavailable links");
    expect(button(reopened, "Save").props.disabled).toBe(false);
    submit(reopened);
    expect(props.onSave).toHaveBeenCalledWith(revised.draft, expect.objectContaining({ key: "session-plan:" + revised.requestKey }));
  });

  it("preserves saved links outside the picker and accepts a draft link that becomes available again", () => {
    const props = sessionProps();
    props.draftKey = "edited-plan";
    const draft = { ...sessionDraftFromSession(props.session), sceneIds: ["scene-a", "scene-b"], notes: "Keep my writing" };
    const plan = { draft, timeZone: "UTC", requestKey: "b".repeat(36) };
    writeLocalDraft(props.draftKey, plan);
    const editor = () => render(() => SessionEditor(props));
    const scenes = props.scenes;
    props.scenes = [];
    expect(text(editor())).toContain("Unavailable scenes · 1");
    props.scenes = scenes.slice(1);
    expect(text(editor())).not.toContain("Review unavailable links");
    expect(readLocalDraft(props.draftKey)).toEqual(plan);
    submit(editor());
    expect(props.onSave).toHaveBeenCalledWith(draft, expect.objectContaining({ key: "session-plan:" + plan.requestKey }));
  });

  it("restores only the current plan and carries its retry key across reloads until explicit save", async () => {
    const props = sessionProps();
    props.draftKey = localDraftKey("session-plan", "campaign-1", "gm-1", "seat", "gm", oldRevision, "session-1");
    change(render(() => SessionEditor(props)), "Session notes", "A device-only idea");
    const saved = readLocalDraft<{ draft: { notes: string }; requestKey: string }>(props.draftKey)!;
    expect(saved.draft.notes).toBe("A device-only idea");
    expect(props.onSave).not.toHaveBeenCalled();
    hooks.values = [];
    const recovered = render(() => SessionEditor(props));
    expect(field(recovered, "Session notes").props.value).toBe("A device-only idea");
    expect(button(recovered, "Start session").props.disabled).toBe(true);
    submit(recovered);
    await Promise.resolve();
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ notes: "A device-only idea" }),
      expect.objectContaining({ key: "session-plan:" + saved.requestKey }));
    expect(readLocalDraft(props.draftKey)).toEqual(saved);

    props.canManage = false;
    expect(field(render(() => SessionEditor(props)), "Session notes").props.value).toBe("Bring rope");
    props.canManage = true;
    props.session = { ...props.session!, notes: "Different saved notes", updatedAt: newRevision };
    hooks.values = [];
    const stale = render(() => SessionEditor(props));
    expect(field(stale, "Session notes").props.value).toBe("A device-only idea");
    expect(button(stale, "Save").props.disabled).toBe(true);
    call(button(stale, "Discard draft and load latest"), "onClick");
    expect(readLocalDraft(props.draftKey)).toBeUndefined();
    expect(field(render(() => SessionEditor(props)), "Session notes").props.value).toBe("Different saved notes");
  });

  it("blocks a device time zone change and rejects a draft targeting another session", () => {
    const props = sessionProps();
    props.draftKey = "session-editor-key";
    const plan = { draft: { ...sessionDraftFromSession(props.session), title: "Out of town", scheduledFor: "2030-07-14T09:00" },
      timeZone: "Other/Place", requestKey: "a".repeat(36) };
    writeLocalDraft(props.draftKey, plan);
    const view = render(() => SessionEditor(props));
    expect(button(view, "Save").props.disabled).toBe(true);
    expect(text(view)).toContain("Other/Place");
    submit(view);
    expect(props.onSave).not.toHaveBeenCalled();
    change(view, "Session scheduled time", "2030-07-14T12:00");
    expect(button(render(() => SessionEditor(props)), "Save").props.disabled).toBe(false);
    hooks.values = [];
    writeLocalDraft(props.draftKey, { ...plan, draft: { ...plan.draft, id: "different" } });
    expect(field(render(() => SessionEditor(props)), "Session title").props.value).toBe("Bridge session");
  });

  it("hydrates untouched fields when a newer session arrives", () => {
    const props = sessionProps();
    render(() => SessionEditor(props));
    props.session = { ...props.session!, title: "Fresh server title", agenda: "Fresh server agenda", notes: "Fresh server notes", updatedAt: newRevision };
    const view = render(() => SessionEditor(props));
    expect(field(view, "Session title").props.value).toBe("Fresh server title");
    expect(field(view, "Session agenda").props.value).toBe("Fresh server agenda");
    expect(field(view, "Session notes").props.value).toBe("Fresh server notes");
    submit(view);
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "Fresh server title", expectedUpdatedAt: newRevision }));
  });

  it("preserves dirty fields and blocks a stale save until latest values are explicitly loaded", () => {
    const props = sessionProps();
    change(render(() => SessionEditor(props)), "Session title", "My unsaved title");
    props.session = { ...props.session!, title: "Other GM title", agenda: "Other GM agenda", updatedAt: newRevision };
    let view = render(() => SessionEditor(props));
    expect(field(view, "Session title").props.value).toBe("My unsaved title");
    expect(field(view, "Session agenda").props.value).toBe("Cross the old bridge");
    expect(button(view, "Save").props.disabled).toBe(true);
    expect(button(view, "Start session").props.disabled).toBe(true);
    submit(view);
    expect(props.onSave).not.toHaveBeenCalled();
    expect(text(view)).toContain("Other GM agenda");
    call(button(view, "Discard draft and load latest"), "onClick");
    view = render(() => SessionEditor(props));
    expect(field(view, "Session title").props.value).toBe("Other GM title");
    submit(view);
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "Other GM title", expectedUpdatedAt: newRevision }));
  });

  it("starts only saved scene links and never reuses a removed activation selection", async () => {
    const props = sessionProps();
    const checkScene = (view: ReactNode, name: string, checked: boolean) => {
      const label = find(view, (node) => node.type === "label" && text(node as ReactNode) === name);
      call(find(label as ReactNode, (node) => node.type === "input"), "onChange", { target: { checked } });
    };
    let view = render(() => SessionEditor(props));
    checkScene(view, "Old bridge", false);
    view = render(() => SessionEditor(props));
    checkScene(view, "Forest camp", true);
    view = render(() => SessionEditor(props));
    const activation = field(view, "Scene to activate when session starts");
    expect(nodes(activation as ReactNode).filter((node) => node.type === "option").map((node) => node.props.value)).toEqual(["", "scene-a"]);
    expect(button(view, "Start session").props.disabled).toBe(true);
    call(button(view, "Start session"), "onClick");
    expect(props.onStart).not.toHaveBeenCalled();

    const saved = { ...props.session!, sceneIds: ["scene-b"], updatedAt: newRevision };
    props.onSave = vi.fn(async () => saved);
    view = render(() => SessionEditor(props));
    submit(view);
    await Promise.resolve();
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ sceneIds: ["scene-b"], expectedUpdatedAt: oldRevision }));
    props.session = saved;
    view = render(() => SessionEditor(props));
    const currentActivation = field(view, "Scene to activate when session starts");
    expect(nodes(currentActivation as ReactNode).filter((node) => node.type === "option").map((node) => node.props.value)).toEqual(["", "scene-b"]);
    expect(currentActivation.props.value).not.toBe("scene-a");
    expect(button(view, "Start session").props.disabled).toBe(false);
    call(button(view, "Start session"), "onClick");
    expect(props.onStart).toHaveBeenCalledTimes(1);
    expect(props.onStart).not.toHaveBeenCalledWith("scene-a");
  });
});

describe("legacy device drafts", () => {
  it("requires a deliberate handout recovery and starts it with a private audience", () => {
    const props = handoutProps();
    const key = localDraftKey("handout", "campaign-1", "gm-1", "handout-1");
    const target = localDraftKeyForSeat("handout", member, "handout-1")!;
    const value: HandoutDraft = {
      id: "handout-1", expectedUpdatedAt: oldRevision, title: "Unsent", body: "Review me", worldId: "", visibility: "specific_players",
      visibleToUserIds: ["other"], visibleToActorIds: [], assetIds: [], tags: "clue",
    };
    window.localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: newRevision, value }));
    const original = render(() => HandoutEditor(props));
    expect(field(original, "Handout title").props.value).toBe("Bridge clue");
    expect(readLocalDraft(target)).toBeUndefined();
    call(button(original, "Recover for review"), "onClick");
    const recovered = render(() => HandoutEditor(props));
    expect(field(recovered, "Handout title").props.value).toBe("Unsent");
    expect(readLocalDraft(target)).toEqual({ ...value, visibility: "gm_only", visibleToUserIds: [] });
    expect(readLocalDraft(key)).toBeUndefined();
    expect(props.onSave).not.toHaveBeenCalled();
    for (const revised of [{ ...member, id: "new-seat" }, { ...member, permissions: member.permissions.filter((right) => right !== "handout.readSecret") }]) {
      props.members = [revised];
      expect(field(render(() => HandoutEditor(props)), "Handout title").props.value).toBe("Bridge clue");
    }
  });

  it("does not disclose a legacy copy to a newer seat or an account lacking private read permission", () => {
    const props = handoutProps();
    const key = localDraftKey("handout", "campaign-1", "gm-1", "handout-1");
    const value = { id: "handout-1", expectedUpdatedAt: oldRevision, title: "Sensitive", body: "GM only", visibility: "gm_only",
      worldId: "", visibleToUserIds: [], visibleToActorIds: [], assetIds: [], tags: "" };
    window.localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: oldRevision, value }));
    for (const revised of [{ ...member, createdAt: newRevision }, { ...member, updatedAt: newRevision },
      { ...member, permissions: member.permissions.filter((right) => right !== "handout.readSecret") }, { ...member, active: false }]) {
      props.members = [revised];
      const view = render(() => HandoutEditor(props));
      expect(text(view)).not.toContain("Recover for review");
      expect(field(view, "Handout title").props.value).toBe("Bridge clue");
    }
    expect(readLocalDraft(key)).toEqual(value);
  });

  it("keeps the old copy if the browser cannot store the migration", () => {
    const props = handoutProps();
    const key = localDraftKey("handout", "campaign-1", "gm-1", "handout-1");
    const value = { id: "handout-1", expectedUpdatedAt: oldRevision, title: "Keep this", body: "Draft", visibility: "public",
      worldId: "", visibleToUserIds: [], visibleToActorIds: [], assetIds: [], tags: "" };
    window.localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: newRevision, value }));
    window.localStorage.setItem = () => { throw new Error("Storage full"); };
    call(button(render(() => HandoutEditor(props)), "Recover for review"), "onClick");
    expect(field(render(() => HandoutEditor(props)), "Handout title").props.value).toBe("Keep this");
    expect(readLocalDraft(key)).toEqual(value);
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("preserves a journal edit's source revision and never silently rebases after a reload", () => {
    const props: ComponentProps<typeof JournalEntryEditor> = {
      campaignId: member.campaignId, currentUserId: member.userId, folders: [], members: [member], actors: [], linkTargets: [], busy: false,
      onCancel: vi.fn(), onSaved: noop, onSave: vi.fn(async () => true),
      journal: { id: "entry", campaignId: member.campaignId, kind: "entry", title: "Original", body: "Current entry",
        visibility: "gm_only", visibleToUserIds: [], visibleToActorIds: [], tags: [], revision: 2, canonStatus: "draft",
        createdBy: member.userId, updatedBy: member.userId, createdAt: oldRevision, updatedAt: newRevision },
    };
    const key = localDraftKey("journal-edit", member.campaignId, member.userId, props.journal.id);
    const target = localDraftKeyForSeat("journal-edit", member, props.journal.id)!;
    const value: JournalDraft = { expectedUpdatedAt: oldRevision, kind: "entry", title: "Unsent", body: "An older edit",
      visibility: "public", visibleToUserIds: [], visibleToActorIds: [], tags: "clue", links: [] };
    window.localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: newRevision, value }));
    const first = render(() => JournalEntryEditor(props));
    expect(field(first, "Edit journal body").props.value).toBe("Current entry");
    call(button(first, "Recover for review"), "onClick");
    expect(readLocalDraft(target)).toEqual({ ...value, visibility: "gm_only" });
    hooks.values = [];
    const stale = render(() => JournalEntryEditor(props));
    expect(field(stale, "Edit journal body").props.value).toBe("An older edit");
    expect(button(stale, "Save changes").props.disabled).toBe(true);
    submit(stale);
    expect(props.onSave).not.toHaveBeenCalled();
    blockNextRemoval();
    call(button(stale, "Discard draft"), "onClick");
    const blocked = render(() => JournalEntryEditor(props));
    expect(props.onCancel).not.toHaveBeenCalled();
    expect(text(blocked)).toContain("Couldn’t remove the draft");
    expect(field(blocked, "Edit journal body").props.value).toBe("An older edit");
    call(button(blocked, "Discard draft and load latest"), "onClick");
    const current = render(() => JournalEntryEditor(props));
    expect(field(current, "Edit journal body").props.value).toBe("Current entry");
    submit(current);
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ expectedUpdatedAt: newRevision }));
  });
});

describe("handout editor revision safety", () => {
  it("refreshes a clean editor with authoritative fields and their matching revision", async () => {
    const props = handoutProps();
    render(() => HandoutEditor(props));
    props.item = { ...props.item!, title: "New clue", body: "The rune now points south", updatedAt: newRevision };
    const view = render(() => HandoutEditor(props));
    expect(field(view, "Handout title").props.value).toBe("New clue");
    expect(field(view, "Handout body").props.value).toBe("The rune now points south");
    submit(view);
    await Promise.resolve();
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ body: "The rune now points south", expectedUpdatedAt: newRevision }));
  });

  it("retains a dirty draft's original revision across a realtime update", () => {
    const props = handoutProps();
    change(render(() => HandoutEditor(props)), "Handout body", "My local clue");
    props.item = { ...props.item!, body: "Another GM's clue", updatedAt: newRevision };
    const view = render(() => HandoutEditor(props));
    expect(field(view, "Handout body").props.value).toBe("My local clue");
    const stored = readLocalDraft<HandoutDraft>(localDraftKeyForSeat("handout", member, "handout-1")!);
    expect(stored).toMatchObject({ body: "My local clue", expectedUpdatedAt: oldRevision });
    expect(button(view, "Save handout").props.disabled).toBe(true);
    submit(view);
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("recovers the original baseline and requires review before replacing an older browser draft", () => {
    const props = handoutProps();
    const draftKey = localDraftKeyForSeat("handout", member, "handout-1")!;
    writeLocalDraft<HandoutDraft>(draftKey, {
      id: "handout-1", expectedUpdatedAt: oldRevision, worldId: "", title: "Recovered title", body: "Recovered unsaved body",
      visibility: "public", visibleToUserIds: [], visibleToActorIds: [], assetIds: [], tags: "clue"
    });
    props.item = { ...props.item!, body: "Latest server body", updatedAt: newRevision };
    let view = render(() => HandoutEditor(props));
    expect(field(view, "Handout body").props.value).toBe("Recovered unsaved body");
    expect(readLocalDraft<HandoutDraft>(draftKey)?.expectedUpdatedAt).toBe(oldRevision);
    expect(button(view, "Save handout").props.disabled).toBe(true);
    const review = find(view, (node) => node.type === "details" && text(node as ReactNode).includes("Review latest saved handout"));
    expect(find(review as ReactNode, (node) => node.type === MarkdownDocument).props.source).toBe("Latest server body");
    submit(view);
    expect(props.onSave).not.toHaveBeenCalled();
    call(button(view, "Discard draft and load latest"), "onClick");
    view = render(() => HandoutEditor(props));
    expect(field(view, "Handout body").props.value).toBe("Latest server body");
    expect(button(view, "Save handout").props.disabled).toBe(false);
    expect(readLocalDraft(draftKey)).toBeUndefined();
    submit(view);
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ body: "Latest server body", expectedUpdatedAt: newRevision }));
  });
});

describe("world editor revision safety", () => {
  const seat: CampaignMemberInfo = { ...member, permissions: ["campaign.read", "world.read", "world.create", "world.update"] };

  it("refreshes a replay from another editor without inserting its obsolete world", async () => {
    const props = worldProps();
    props.seat = seat;
    props.onRefreshSharedState = vi.fn(asyncNoop);
    props.onCampaignRevision = vi.fn();
    props.onSelectWorld = vi.fn();
    const atlas = () => render(() => WorldAtlasPanel(props));
    hooks.apiPost.mockImplementationOnce(async (_url, _body, options) => {
      options.onReplay();
      return { ...world(), id: "removed", campaignUpdatedAt: newRevision };
    });
    change(atlas(), "New world name", "Lakeshore");
    call(find(atlas(), (node) => node.type === "form" && !node.props["aria-label"]), "onSubmit", { preventDefault: noop });
    await vi.waitFor(() => expect(props.onRefreshSharedState).toHaveBeenCalledOnce());
    expect(props.onWorldsChange).not.toHaveBeenCalled();
    expect(props.onCampaignRevision).not.toHaveBeenCalled();
    expect(props.onSelectWorld).not.toHaveBeenCalled();
    expect(field(atlas(), "New world name").props.value).toBe("");
  });

  it("requires a fresh decision to abandon an unconfirmed save and use the newer campaign revision", async () => {
    const props = worldProps();
    props.seat = seat;
    props.onStatus = vi.fn();
    const atlas = () => render(() => WorldAtlasPanel(props));
    const create = () => call(find(atlas(), (node) => node.type === "form" && !node.props["aria-label"]), "onSubmit", { preventDefault: noop });
    change(atlas(), "New world name", "Lakeshore");
    hooks.apiPost.mockRejectedValueOnce(new TypeError("Connection lost")).mockResolvedValueOnce(world());
    create();
    await vi.waitFor(() => expect(props.onStatus).toHaveBeenCalledOnce());
    hooks.values = [];
    props.campaignUpdatedAt = newRevision;
    expect(field(atlas(), "New world name").props.disabled).toBe(true);
    expect(button(atlas(), "Retry world save").props.disabled).toBe(false);
    blockNextRemoval();
    call(button(atlas(), "Discard draft"), "onClick");
    expect(text(atlas())).toContain("Couldn’t remove the draft");
    expect(field(atlas(), "New world name").props.value).toBe("Lakeshore");
    expect(button(atlas(), "Retry world save").props.disabled).toBe(false);
    props.seat = { ...seat, id: "replacement" };
    expect(text(atlas())).not.toContain("Couldn’t remove the draft");
    expect(field(atlas(), "New world name").props.value).toBe("");
    props.seat = seat;
    call(button(atlas(), "Edit as new"), "onClick");
    expect(field(atlas(), "New world name").props.value).toBe("Lakeshore");
    expect(hooks.apiPost).toHaveBeenCalledOnce();
    change(atlas(), "New world name", "A different lake");
    create();
    await vi.waitFor(() => expect(props.onWorldsChange).toHaveBeenCalledOnce());
    expect(hooks.apiPost.mock.calls[0]?.[1]).toMatchObject({ expectedUpdatedAt: oldRevision, name: "Lakeshore" });
    expect(hooks.apiPost.mock.calls[1]?.[1]).toMatchObject({ expectedUpdatedAt: newRevision, name: "A different lake" });
    expect(hooks.apiPost.mock.calls[0]?.[2]?.idempotencyKey).not.toEqual(hooks.apiPost.mock.calls[1]?.[2]?.idempotencyKey);
  });

  it.each([false, true])("hands off the campaign revision unless a newer snapshot arrived first (%s)", async (newerSnapshot) => {
    const onCampaignRevision = vi.fn();
    const onSelectWorld = vi.fn();
    const onRefreshSharedState = vi.fn(asyncNoop);
    let props = { ...worldProps(), seat, selectedWorldId: "all", onCampaignRevision, onSelectWorld, onRefreshSharedState };
    const atlas = () => render(() => WorldAtlasPanel(props));
    const created = { ...world(), id: "world-2", name: "Gull Rock" };
    hooks.apiPost.mockResolvedValue({ ...created, campaignUpdatedAt: newRevision });
    change(atlas(), "New world name", created.name);
    submit(atlas());
    if (newerSnapshot) {
      props = { ...props, campaignUpdatedAt: "2026-09-05T12:02:00.000Z" };
      atlas();
    }
    await vi.waitFor(() => expect(onRefreshSharedState).toHaveBeenCalledOnce());
    if (newerSnapshot) {
      expect(onCampaignRevision).not.toHaveBeenCalled();
      expect(props.onWorldsChange).not.toHaveBeenCalled();
      expect(onSelectWorld).not.toHaveBeenCalled();
    } else {
      expect(onCampaignRevision).toHaveBeenCalledWith(newRevision);
      expect(props.onWorldsChange).toHaveBeenCalledWith([world(), created]);
      expect(onSelectWorld).toHaveBeenCalledWith(created.id);
    }
  });

  it.each(["seat change", "permission loss"])("keeps a delayed atlas refresh failure out of the new workspace after %s", async (changeKind) => {
    let rejectRefresh!: (error: Error) => void;
    const pending = new Promise<void>((_, reject) => { rejectRefresh = reject; });
    const onRefreshSharedState = vi.fn(() => pending);
    const onStatus = vi.fn();
    let props = { ...worldProps(), selectedWorldId: "all", seat, onRefreshSharedState, onStatus };
    const atlas = () => render(() => WorldAtlasPanel(props));
    hooks.apiPost.mockResolvedValue({ ...world(), id: "world-2", name: "Gull Rock", campaignUpdatedAt: newRevision });
    change(atlas(), "New world name", "Gull Rock");
    submit(atlas());
    await vi.waitFor(() => expect(onRefreshSharedState).toHaveBeenCalledOnce());
    expect(onStatus).toHaveBeenCalledWith("Gull Rock added to the atlas");
    props = changeKind === "seat change" ? { ...props, seat: { ...seat, id: "reassigned" } } : { ...props, canCreate: false };
    atlas();
    rejectRefresh(new Error("Disconnected"));
    await expect(pending).rejects.toThrow("Disconnected");
    expect(onStatus).toHaveBeenCalledOnce();
  });

  it("keeps edits and new worlds distinct, including after reload, concurrent changes or seat replacement", () => {
    const props = worldProps();
    props.seat = seat;
    const atlas = () => render(() => WorldAtlasPanel(props));
    change(atlas(), "New world name", "Unsent world");
    change(atlas(), "World description", "Old seat's notes");
    hooks.values = [];
    props.worlds = [{ ...world(), description: "Latest notes", updatedAt: newRevision }];
    const recovered = atlas();
    expect(field(recovered, "New world name").props.value).toBe("Unsent world");
    expect(field(recovered, "World description").props.value).toBe("Old seat's notes");
    expect(button(recovered, "Save world").props.disabled).toBe(true);
    call(button(recovered, "Discard draft and load latest"), "onClick");
    expect(field(atlas(), "World description").props.value).toBe("Latest notes");
    expect(field(atlas(), "New world name").props.value).toBe("Unsent world");
    props.seat = { ...seat, id: "reassigned" };
    expect(field(atlas(), "New world name").props.value).toBe("");
    props.seat = { ...seat, permissions: ["campaign.read", "world.read"] };
    expect(field(atlas(), "New world name").props.value).toBe("");
    expect(hooks.apiPatch).not.toHaveBeenCalled();
  });

  it("hydrates untouched world fields when an updated record arrives", () => {
    const props = worldProps();
    render(() => WorldAtlasPanel(props));
    props.worlds = [{ ...world(), name: "Silver coast", description: "Fresh server atlas", updatedAt: newRevision }];
    const view = render(() => WorldAtlasPanel(props));
    expect(field(view, "World name").props.value).toBe("Silver coast");
    expect(field(view, "World description").props.value).toBe("Fresh server atlas");
  });

  it("keeps local text, rejects stale form submission, and saves the revision explicitly reloaded", async () => {
    const props = worldProps();
    change(render(() => WorldAtlasPanel(props)), "World description", "Local atlas note");
    props.worlds = [{ ...world(), name: "Silver coast", description: "Other GM atlas note", updatedAt: newRevision }];
    let view = render(() => WorldAtlasPanel(props));
    expect(field(view, "World description").props.value).toBe("Local atlas note");
    expect(button(view, "Save world").props.disabled).toBe(true);
    expect(text(view)).toContain("Other GM atlas note");
    submit(view, "Edit world Silver coast");
    expect(hooks.apiPatch).not.toHaveBeenCalled();
    call(button(view, "Discard draft and load latest"), "onClick");
    view = render(() => WorldAtlasPanel(props));
    expect(field(view, "World description").props.value).toBe("Other GM atlas note");
    hooks.apiPatch.mockResolvedValue(props.worlds[0]);
    submit(view, "Edit world Silver coast");
    await Promise.resolve();
    expect(hooks.apiPatch).toHaveBeenCalledWith("/api/v1/worlds/world-1", {
      name: "Silver coast", description: "Other GM atlas note", expectedUpdatedAt: newRevision
    }, expect.any(Object));
  });
});

describe("world graph drafts and revision safety", () => {
  const base = {
    campaignId: "campaign-1", createdAt: oldRevision, updatedAt: oldRevision, createdByUserId: member.userId, updatedByUserId: member.userId,
  };
  const npc: WorldRecord = { ...base, id: "npc", kind: "npc", name: "Secret agent", summary: "A double agent", description: "Recorded",
    tags: [], metadata: {}, visibility: "gm_only", lifecycle: "active" };
  const inn: WorldRecord = { ...npc, id: "inn", name: "The old inn", kind: "location", summary: "", visibility: "public" };
  const tie: WorldRelation = { ...base, id: "link", sourceRecordId: npc.id, targetRecordId: inn.id, type: "located_in",
    label: "Spies on", notes: "Only at night", visibility: "gm_only" };
  function graphProps(): ComponentProps<typeof WorldGraphPanel> {
    return { campaignId: base.campaignId, campaignUpdatedAt: oldRevision, selectedWorldId: "all",
      seat: { ...member, permissions: ["campaign.read", "world.read", "world.create", "world.update"] },
      canCreate: true, canUpdate: true, canDelete: true, records: [npc, inn], relations: [tie],
      onRecordsChange: vi.fn(), onRelationsChange: vi.fn(), onStatus: noop, onRefreshSharedState: asyncNoop };
  }
  const openSecret = (view: ReactNode) => call(find(view, (row) => row.props.className === "world-record-card"), "onClick");
  const openTie = (view: ReactNode) => call(find(view, (row) => row.type === "button" && text(row as ReactNode).includes("Spies on")), "onClick");
  const inputs = (view: ReactNode, form: string, component: unknown) =>
    find(field(view, form) as ReactNode, (node) => node.type === component);

  it.each(["record", "relation"] as const)("retries a new world %s with the original body, revision and key", async (kind) => {
    const props = graphProps();
    props.onStatus = vi.fn();
    props.onRefreshSharedState = vi.fn(asyncNoop);
    const graph = () => render(() => WorldGraphPanel(props));
    const form = "New world " + kind;
    const record = kind === "record";
    const control = () => inputs(graph(), form, record ? RecordInputs : RelationInputs);
    const create = () => call(field(graph(), form), "onSubmit", { preventDefault: noop });
    call(control(), "update", record ? { name: "Blackbird" } : { notes: "A sealed path" });
    hooks.apiPost.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce(record ? npc : tie);
    create();
    await vi.waitFor(() => expect(props.onStatus).toHaveBeenCalledOnce());
    hooks.values = [];
    props.campaignUpdatedAt = newRevision;
    expect(control().props.disabled).toBe(true);
    expect(text(graph())).toContain("Save unconfirmed");
    props.canUpdate = props.canCreate = false;
    expect(text(graph())).not.toContain("Save unconfirmed");
    props.canUpdate = props.canCreate = true;
    expect(control().props.disabled).toBe(true);
    expect(hooks.apiPost).toHaveBeenCalledOnce();
    create();
    await vi.waitFor(() => expect(props.onRefreshSharedState).toHaveBeenCalledOnce());
    expectSameCreateRequest();
    expect(hooks.apiPost.mock.calls[1]?.[1]).toMatchObject({ expectedCampaignUpdatedAt: oldRevision });
    expect(hooks.apiPost.mock.calls[1]?.[1]).not.toHaveProperty("pendingCampaignRevision");
    expect(props.onRecordsChange).not.toHaveBeenCalled();
    expect(props.onRelationsChange).not.toHaveBeenCalled();
    expect(text(graph())).not.toContain("Save unconfirmed");
  });

  it("keeps old record drafts tied to the version they started on and hides their contents on loss of access", () => {
    const props = graphProps();
    const graph = () => render(() => WorldGraphPanel(props));
    openSecret(graph());
    const editor = () => inputs(graph(), "Edit world record Secret agent", RecordInputs);
    call(editor(), "update", { description: "New secret" });
    expect(find(graph(), (node) => node.type === "select" && node.props.value === "active").props.disabled).toBe(true);
    hooks.values = [];
    props.records = [{ ...npc, description: "Updated elsewhere", updatedAt: newRevision }, inn];
    openSecret(graph());
    expect(editor().props.fields).toMatchObject({ description: "New secret" });
    expect(button(graph(), "Save record").props.disabled).toBe(true);
    expect(text(graph())).toContain("Updated elsewhere");
    submit(graph());
    expect(hooks.apiPatch).not.toHaveBeenCalled();
    props.canUpdate = props.canCreate = false;
    props.seat = { ...member, role: "player", permissions: ["campaign.read", "world.read"] };
    expect(text(graph())).not.toContain("Secret agent");
    expect(nodes(graph()).some((node) => node.type === RecordInputs)).toBe(false);
  });

  it("keeps new records in their destination and never reassigns saved notes to a replacement endpoint", () => {
    const props = graphProps();
    const graph = () => render(() => WorldGraphPanel(props));
    const record = () => inputs(graph(), "New world record", RecordInputs);
    const relation = () => inputs(graph(), "New world relation", RelationInputs);
    call(record(), "update", { name: "Private draft" });
    call(relation(), "update", { notes: "Do not post this to a different record" });
    props.selectedWorldId = "other";
    expect(record().props.fields).toMatchObject({ name: "" });
    props.selectedWorldId = "all";
    props.records = [npc, { ...inn, id: "replacement" }];
    expect(record().props.fields).toMatchObject({ name: "Private draft" });
    expect(relation().props.fields).toMatchObject({ sourceId: npc.id, targetId: inn.id, notes: "Do not post this to a different record" });
    expect(button(graph(), "Create relation").props.disabled).toBe(true);
  });

  it("blocks stale connection writes and explicitly clears removed labels and notes after reloading", async () => {
    const props = graphProps();
    const graph = () => render(() => WorldGraphPanel(props));
    const form = "Edit selected world relation";
    const changeConnection = (patch: object) => call(inputs(graph(), form, RelationInputs), "update", patch);
    const save = () => call(field(graph(), form), "onSubmit", { preventDefault() {} });
    openTie(graph());
    changeConnection({ notes: "New notes" });
    props.relations = [{ ...tie, notes: "Updated elsewhere", updatedAt: newRevision }];
    expect(text(graph())).toContain("Updated elsewhere");
    save();
    expect(hooks.apiPatch).not.toHaveBeenCalled();
    call(button(graph(), "Discard draft and load latest"), "onClick");
    changeConnection({ label: "", notes: "" });
    hooks.apiPatch.mockResolvedValue({ ...tie, updatedAt: newRevision, label: undefined, notes: undefined });
    save();
    await vi.waitFor(() => expect(props.onRelationsChange).toHaveBeenCalledTimes(1));
    expect(hooks.apiPatch).toHaveBeenCalledWith("/api/v1/world-relations/link",
      expect.objectContaining({ label: "", notes: "", expectedUpdatedAt: newRevision }), expect.anything());
    expect(readLocalDraft(localDraftKeyForSeat("world-relation", props.seat, "edit", tie.id)!)).toBeUndefined();
  });
});



describe("session save response handling", () => {
  it("refreshes confirmed saves, reports and old starts without selecting stale records or scenes", async () => {
    const original = session();
    const props: ComponentProps<typeof SessionDeskPanel> = {
      campaignId: "campaign-1", sessions: [original], scenes: [], encounters: [], canManage: true, canStart: true,
      onSessionsChange: vi.fn(), onSceneActivated: vi.fn(), onStatus: vi.fn(), onRefreshSharedState: vi.fn(asyncNoop),
      canCreateReport: true, onJournalCreated: vi.fn(),
    };
    hooks.apiPost.mockImplementation(async (_url, _body, options) => {
      options.onReplay();
      return original;
    });
    const panel = () => render(() => SessionDeskPanel(props));
    const editor = () => find(panel(), (node) => node.type === SessionEditor);
    call(field(panel(), "Plan session"), "onClick");
    await call(editor(), "onSave", { ...sessionDraftFromSession(original), id: undefined });
    expect(props.onRefreshSharedState).toHaveBeenCalledOnce();
    call(find(panel(), (node) => node.type === "button" && text(node as ReactNode).includes("Bridge session")), "onClick");
    await call(editor(), "onStart", "previous-scene");
    expect(props.onRefreshSharedState).toHaveBeenCalledTimes(2);
    call(field(panel(), "Create GM-only session report for " + original.title), "onClick");
    await vi.waitFor(() => expect(props.onRefreshSharedState).toHaveBeenCalledTimes(3));
    expect(props.onSceneActivated).not.toHaveBeenCalled();
    expect(props.onSessionsChange).not.toHaveBeenCalled();
    expect(props.onJournalCreated).not.toHaveBeenCalled();
  });

  it("refreshes a conflicting session without offering a retry that overwrites the newer revision", async () => {
    const original = session();
    const newest = { ...original, title: "Another GM's session", notes: "Server notes to preserve", updatedAt: newRevision };
    const props: ComponentProps<typeof SessionDeskPanel> = {
      campaignId: "campaign-1", sessions: [original], scenes: [], encounters: [], canManage: true, canStart: true,
      onSessionsChange: vi.fn(), onSceneActivated: noop, onStatus: vi.fn()
    };
    let view = render(() => SessionDeskPanel(props));
    const row = find(view, (node) => node.type === "button" && text(node as ReactNode).includes("Bridge session"));
    call(row, "onClick");
    view = render(() => SessionDeskPanel(props));
    const editor = find(view, (node) => node.type === SessionEditor);
    const dirty = { ...sessionDraftFromSession(original), notes: "My unsaved notes" };
    hooks.apiPatch.mockRejectedValue(new ApiError("Stale session", 409, { current: newest }, ""));
    hooks.apiGet.mockResolvedValue(newest);

    await call(editor, "onSave", dirty);

    expect(hooks.apiPatch).toHaveBeenCalledTimes(1);
    expect(hooks.apiPatch).toHaveBeenCalledWith("/api/v1/campaign-sessions/session-1", expect.objectContaining({
      notes: "My unsaved notes", expectedUpdatedAt: oldRevision
    }), expect.any(Object));
    expect(hooks.apiGet).toHaveBeenCalledWith("/api/v1/campaign-sessions/session-1");
    expect(props.onSessionsChange).toHaveBeenCalledWith([newest]);
    props.sessions = [newest];
    view = render(() => SessionDeskPanel(props));
    expect(find(view, (node) => node.type === SessionEditor).props.session).toEqual(newest);
    expect(text(view)).not.toContain("Retry session save");
    expect(props.onStatus).toHaveBeenCalledWith(expect.stringContaining("Your draft is preserved"));
    await Promise.resolve();
    expect(hooks.apiPatch).toHaveBeenCalledTimes(1);
    expect(dirty).toMatchObject({ notes: "My unsaved notes", expectedUpdatedAt: oldRevision });
  });

  it("uses the newly saved session revision on the next edit without reopening the editor", async () => {
    const props = sessionProps();
    const saved = { ...props.session!, title: "Saved first edit", updatedAt: newRevision };
    props.onSave = vi.fn(async () => saved);
    change(render(() => SessionEditor(props)), "Session title", "Saved first edit");
    submit(render(() => SessionEditor(props)));
    await Promise.resolve();
    expect(props.onSave).toHaveBeenNthCalledWith(1, expect.objectContaining({ title: "Saved first edit", expectedUpdatedAt: oldRevision }));

    props.session = saved;
    let view = render(() => SessionEditor(props));
    expect(button(view, "Start session").props.disabled).toBe(false);
    change(view, "Session notes", "Second edit after saving");
    view = render(() => SessionEditor(props));
    expect(button(view, "Save").props.disabled).toBe(false);
    submit(view);
    await Promise.resolve();
    expect(props.onSave).toHaveBeenNthCalledWith(2, expect.objectContaining({
      title: "Saved first edit", notes: "Second edit after saving", expectedUpdatedAt: newRevision
    }));
  });
});


describe("editor refreshes while a save response is pending", () => {
  it("recognizes a matching parent retry result as saved and advances the next edit's revision", () => {
    let props = sessionProps();
    change(render(() => SessionEditor(props)), "Session title", "Saved by the parent retry");
    expect(button(render(() => SessionEditor(props)), "Start session").props.disabled).toBe(true);

    props = { ...props, session: { ...props.session!, title: "Saved by the parent retry", updatedAt: newRevision } };
    let view = render(() => SessionEditor(props));
    expect(field(view, "Session title").props.value).toBe("Saved by the parent retry");
    expect(button(view, "Start session").props.disabled).toBe(false);
    expect(text(view)).not.toContain("Discard draft and load latest");
    change(view, "Session notes", "Continue editing after retry");
    view = render(() => SessionEditor(props));
    submit(view);
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({
      title: "Saved by the parent retry", notes: "Continue editing after retry", expectedUpdatedAt: newRevision
    }));
  });

  it("merges a delayed session save into the latest list without rolling back either row", async () => {
    const original = session();
    const other = { ...session(), id: "session-2", title: "Second session", number: 2 };
    const latestRevision = "2026-09-05T12:02:00.000Z";
    const newest = { ...original, title: "Newest shared title", notes: "Newest shared notes", updatedAt: latestRevision };
    const otherNewest = { ...other, notes: "Another GM updated this row", updatedAt: latestRevision };
    const onSessionsChange = vi.fn();
    let props: ComponentProps<typeof SessionDeskPanel> = {
      campaignId: "campaign-1", sessions: [original, other], scenes: [], encounters: [], canManage: true, canStart: true,
      onSessionsChange, onSceneActivated: noop, onStatus: noop
    };
    let view = render(() => SessionDeskPanel(props));
    call(find(view, (node) => node.type === "button" && text(node as ReactNode).includes("Bridge session")), "onClick");
    view = render(() => SessionDeskPanel(props));
    let resolveResponse!: (saved: CampaignSessionInfo) => void;
    hooks.apiPatch.mockReturnValue(new Promise<CampaignSessionInfo>((resolve) => { resolveResponse = resolve; }));
    const request = call(find(view, (node) => node.type === SessionEditor), "onSave", {
      ...sessionDraftFromSession(original), notes: "Saved notes from the pending request"
    });
    expect(hooks.apiPatch).toHaveBeenCalledTimes(1);

    // Each render receives a new props object, so the pending callback still
    // captures its original props just as a real React render would.
    props = { ...props, sessions: [newest, otherNewest] };
    render(() => SessionDeskPanel(props));
    resolveResponse({ ...original, notes: "Saved notes from the pending request", updatedAt: newRevision });
    await request;

    expect(onSessionsChange).toHaveBeenCalledTimes(1);
    expect(onSessionsChange).toHaveBeenLastCalledWith([newest, otherNewest]);
  });

  it("merges a delayed world save into the latest atlas without rolling back newer worlds", async () => {
    const original = world();
    const other = { ...world(), id: "world-2", name: "Birch valley" };
    const latestRevision = "2026-09-05T12:02:00.000Z";
    const newest = { ...original, description: "Newest shared atlas description", updatedAt: latestRevision };
    const otherNewest = { ...other, description: "Another GM's updated valley", updatedAt: latestRevision };
    const onWorldsChange = vi.fn();
    let props = { ...worldProps(), worlds: [original, other], onWorldsChange };
    change(render(() => WorldAtlasPanel(props)), "World description", "Saved atlas description from pending request");
    let resolveResponse!: (saved: WorldAtlasWorld) => void;
    hooks.apiPatch.mockReturnValue(new Promise<WorldAtlasWorld>((resolve) => { resolveResponse = resolve; }));
    submit(render(() => WorldAtlasPanel(props)), "Edit world " + original.name);
    expect(hooks.apiPatch).toHaveBeenCalledTimes(1);

    props = { ...props, worlds: [newest, otherNewest] };
    render(() => WorldAtlasPanel(props));
    resolveResponse({ ...original, description: "Saved atlas description from pending request", updatedAt: newRevision });
    await vi.waitFor(() => expect(onWorldsChange).toHaveBeenCalledTimes(1));

    expect(onWorldsChange).toHaveBeenLastCalledWith([newest, otherNewest]);
  });
});
