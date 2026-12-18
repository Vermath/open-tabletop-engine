import { seedState, type Scene, type SceneForegroundTile, type SceneLevelLink } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import {
  AreaRecovery, canResumeForeground, canResumePassage, editableArea, isForegroundDraft, isPassageDraft,
  storedArea, type ForegroundDraft, type PassageDraft,
} from "./scene-area-draft.js";
import { foregroundFrameValid } from "./scene-foreground-geometry.js";
import SceneLevelEditor from "./scene-level-editor.js";
import { createDeviceDraft } from "./use-device-draft.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, id: "base", foregroundTiles: [], levels: { links: [] } };
const cellar: Scene = { ...scene, id: "cellar", name: "GM map", active: false };
const seat: CampaignMemberInfo = {
  id: "seat", campaignId: scene.campaignId, userId: "gm", role: "gm", active: true,
  permissions: ["campaign.update", "scene.read", "scene.update", "token.reveal"],
  user: { id: "gm", displayName: "Host", email: "gm@example.test" }, createdAt: scene.createdAt, updatedAt: scene.createdAt,
};
const frame = { label: "Window", x: 15, y: 27, width: 80, height: 66 };
const tile: SceneForegroundTile = { ...frame, id: "roof", kind: "roof", audience: "gm", entryText: "Listen at the door." };
const area: ForegroundDraft = { revision: scene.updatedAt, existing: false, tile, placed: true };
const passage: PassageDraft = {
  id: "link", existing: false, revision: scene.updatedAt, kind: "portal", publicLink: false,
  destinationId: cellar.id, destinationCreatedAt: cellar.createdAt, destinationRevision: cellar.updatedAt,
  entry: { ...frame, label: "Trapdoor" }, exit: { ...frame, label: "Upstairs" },
};
const link: SceneLevelLink = { ...frame, id: passage.id, kind: "stairs", audience: "gm", destinationSceneId: cellar.id };
const first = { ...scene, levels: { links: [link] } };
const second = { ...cellar, levels: { links: [{ ...link, destinationSceneId: scene.id }] } };

function browser() {
  const items = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  } });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("GM map area drafts", () => {
  it("binds to the scene incarnation and full member identity after checking all editor permissions", () => {
    for (const kind of ["foreground", "passage"] as const) {
      const key = privateMapDraftKey(kind, scene, seat);
      expect(key).toContain("otte:draft:" + kind + ":v1:");
      for (const changed of [{ ...seat, id: "new" }, { ...seat, role: "owner" as const }, { ...seat, createdAt: "later" }, { ...seat, updatedAt: "reinstated" }]) {
        expect(privateMapDraftKey(kind, scene, changed)).not.toBe(key);
      }
      expect(privateMapDraftKey(kind, { ...scene, createdAt: "later" }, seat)).not.toBe(key);
      for (const changed of [undefined, { ...seat, role: "assistant_gm" as const }, { ...seat, active: false }, { ...seat, userId: "player" }, { ...seat, campaignId: "other" }]) {
        expect(privateMapDraftKey(kind, scene, changed)).toBeUndefined();
      }
      for (const permission of seat.permissions) {
        expect(privateMapDraftKey(kind, scene, { ...seat, permissions: seat.permissions.filter((entry) => entry !== permission) })).toBeUndefined();
      }
    }
  });

  it("keeps partial labels, dimensions and private notes without accepting commands or unrelated map data", () => {
    const blank = storedArea({ ...tile, x: NaN, label: "", entryText: "" });
    expect(blank.x).toBeNull();
    expect(isForegroundDraft({ ...area, tile: blank })).toBe(true);
    expect(isPassageDraft({ ...passage, exit: storedArea({ ...frame, label: "", x: NaN }) })).toBe(true);
    expect(editableArea(blank).x).toBeNaN();
    expect(foregroundFrameValid(editableArea(blank), scene)).toBe(false);
    expect(editableArea(storedArea(tile))).toEqual(tile);
    for (const invalid of [null, { ...area, remove: tile.id }, { ...area, placed: 1 }, { ...area, tile: { ...tile, tokens: [] } },
      { ...area, tile: { ...tile, kind: "image", imageAssetId: "https://example.test/file" } },
      { ...area, tile: { ...tile, kind: "cue", lifted: true } }, { ...area, tile: { ...tile, label: "X".repeat(61) } },
      { ...area, tile: { ...tile, entryText: "X".repeat(601) } }, { ...area, tile: { ...tile, x: "0" } },
    ]) expect(isForegroundDraft(invalid)).toBe(false);
    for (const invalid of [null, { ...passage, action: "travel" }, { ...passage, existing: 1 }, { ...passage, tokens: [] },
      { ...passage, activate: true }, { ...passage, entry: link }, { ...passage, publicLink: "yes" },
      { ...passage, exit: { ...frame, height: Infinity } },
    ]) expect(isPassageDraft(invalid)).toBe(false);
  });

  it("checks the original area and the revisions and reciprocal links of both floors", () => {
    const existing = { ...area, existing: true };
    const covered = { ...scene, foregroundTiles: [tile] };
    expect(canResumeForeground(scene, area)).toBe(true);
    expect(canResumeForeground(covered, area)).toBe(false);
    expect(canResumeForeground(covered, existing)).toBe(true);
    expect(canResumeForeground(scene, existing)).toBe(false);
    expect(canResumeForeground({ ...covered, updatedAt: "later" }, existing)).toBe(false);
    expect(canResumePassage(scene, [cellar], passage)).toBe(true);
    expect(canResumePassage(first, [second], passage)).toBe(false);
    const editing = { ...passage, existing: true };
    expect(canResumePassage(first, [second], editing)).toBe(true);
    expect(canResumePassage({ ...first, updatedAt: "later" }, [second], editing)).toBe(false);
    for (const other of [cellar, { ...second, updatedAt: "later" }, { ...second, createdAt: "new map" },
      { ...second, campaignId: "other" }, { ...second, levels: { links: [{ ...link, destinationSceneId: "elsewhere" }] } },
    ]) expect(canResumePassage(first, [other], editing)).toBe(false);
    expect(canResumePassage(first, [], editing)).toBe(false);
  });

  it("waits for explicit resume, never writes on open, and protects a newer edit from a late save", () => {
    const items = browser();
    const key = privateMapDraftKey("passage", scene, seat)!;
    const open = () => createDeviceDraft<PassageDraft | undefined>(key, undefined, isPassageDraft);
    const editor = open();
    expect(items.size).toBe(0);
    editor.setValue(passage);
    const resumed = open();
    expect(resumed.snapshot()).toEqual({ status: "restored", value: passage });
    const render = (other: Scene) => renderToStaticMarkup(<SceneLevelEditor draftKey={key} scene={scene} levelScenes={[scene, other]}
      actors={[]} tokens={[]} assets={[]} selectedTokenIds={[]} onClose={vi.fn()} onLevelCommand={vi.fn()} />);
    const prompt = render(cellar);
    expect(prompt).toContain("Resume passage");
    expect(prompt).not.toMatch(/Trapdoor|Upstairs|Save passage|Allow players to cross/);
    const stale = render({ ...cellar, updatedAt: "later" });
    expect(stale).toContain("Discard draft");
    expect(stale).not.toContain("Resume passage");
    resumed.setValue({ ...passage, kind: "stairs" });
    editor.reset(undefined, editor.snapshot());
    expect(editor.snapshot().status).toBe("conflict");
    expect(open().snapshot().value?.kind).toBe("stairs");
    resumed.reset(undefined, resumed.snapshot());
    expect(items.size).toBe(0);
    expect(renderToStaticMarkup(<AreaRecovery kind="area" resume={vi.fn()} discard={vi.fn()} />)).toContain("Resume area");
  });
});
