import { describe, expect, it } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { changedSceneSettings, creationDraftKey, editSettings, newSceneDraft, sceneSettings, settingsDraftKey, storedSceneEdits, validNewSceneDraft, validSettingsDraft } from "./scene-settings-draft.js";

const snapshot = createBlankCanvasDemoSnapshot();
const scene = snapshot.scenes[0]!;
const member = { ...snapshot.members[0]!, active: true };

describe("scene manager device draft", () => {
  it("isolates new scenes and rejects activation and invalid map settings in restored forms", () => {
    const draft = { ...newSceneDraft(), backgroundAssetId: "map", gridType: "hex-flat", width: 960, customSize: true };
    expect(validNewSceneDraft(draft)).toBe(true);
    expect(creationDraftKey(scene.campaignId, member)).toContain("otte:draft:scene-create:v1:");
    expect(creationDraftKey(scene.campaignId, { ...member, permissions: ["scene.update"] })).toBeUndefined();
    expect(creationDraftKey("elsewhere", member)).toBeUndefined();
    expect(creationDraftKey(scene.campaignId, { ...member, userId: "elsewhere" })).toBeUndefined();
    for (const patch of [{ active: true }, { extra: 2 }, { customSize: 1 }, { gridType: "bad" }, { width: Infinity }, { backgroundAssetId: [] }]) {
      expect(validNewSceneDraft({ ...draft, ...patch })).toBe(false);
    }
  });

  it("isolates the current campaign, account, membership, role and creation times", () => {
    const key = settingsDraftKey(scene, member);
    expect(key).toContain("otte:draft:scene-settings:v1:");
    expect(settingsDraftKey(scene, { ...member, active: false })).toBeUndefined();
    expect(settingsDraftKey(scene, { ...member, permissions: [] })).toBeUndefined();
    expect(settingsDraftKey(scene, { ...member, userId: "other" })).toBeUndefined();
    expect(settingsDraftKey(scene, { ...member, campaignId: "other" })).toBeUndefined();
    expect(settingsDraftKey(scene, { ...member, id: "new-seat" })).not.toEqual(key);
    expect(settingsDraftKey(scene, { ...member, role: "player" })).not.toEqual(key);
    expect(settingsDraftKey(scene, { ...member, createdAt: "new-seat" })).not.toEqual(key);
    const reappointed = { ...member, updatedAt: "new-grant" };
    expect(settingsDraftKey(scene, reappointed)).not.toEqual(key);
    expect(creationDraftKey(scene.campaignId, reappointed)).not.toEqual(creationDraftKey(scene.campaignId, member));
    expect(settingsDraftKey({ ...scene, createdAt: "new-scene" }, member)).not.toEqual(key);
  });

  it("requires fresh activation while still flagging a change in the currently active map", () => {
    const privateScene = { ...scene, active: false };
    const draft = editSettings(privateScene, { active: true, name: "Waiting room" })!;
    expect(validSettingsDraft(draft, scene.id)).toBe(false);
    const saved = storedSceneEdits(draft)!;
    expect(saved.changes).toEqual({ name: "Waiting room" });
    expect(validSettingsDraft(saved, scene.id)).toBe(true);
    expect(draft.changes.active).toBe(true);
    expect(changedSceneSettings({ ...scene, updatedAt: "activated" }, saved)).toEqual(["active scene"]);
    expect(storedSceneEdits(editSettings(privateScene, { active: true }))).toBeUndefined();
  });

  it("replays just the edited keys and clears the draft when the user reverts them", () => {
    const draft = editSettings(scene, { name: "Late shift", width: 815 })!;
    expect(validSettingsDraft(draft, scene.id)).toBe(true);
    expect(editSettings(scene, { name: scene.name }, draft)?.changes).toEqual({ width: 815 });
    expect(editSettings(scene, { name: scene.name, width: scene.width }, draft)).toBeNull();
    const update = { ...scene, updatedAt: "new", folder: "New folder", width: 942 };
    expect(changedSceneSettings(update, draft)).toEqual(["folder", "width"]);
    expect(changedSceneSettings({ ...scene, updatedAt: "unrelated" }, draft)).toEqual([]);
    const rebased = editSettings(update, draft.changes)!;
    expect({ ...sceneSettings(update), ...rebased.changes }).toMatchObject({ folder: "New folder", width: 815, name: "Late shift" });
    expect(changedSceneSettings(update, rebased)).toEqual([]);
    expect(editSettings({ ...scene, id: "elsewhere" }, { folder: "New" }, draft)?.changes).toEqual({ folder: "New" });
  });

  it("rejects malformed data, foreign scene ids and fields that are outside scene settings", () => {
    const draft = editSettings(scene, { folder: "Dawn" })!;
    expect(validSettingsDraft(draft, "other")).toBe(false);
    expect(validSettingsDraft({ ...draft, before: { name: scene.name } }, scene.id)).toBe(false);
    for (const changes of [{}, "invalid", null, { width: Infinity }, { name: [] }, { active: 1 }, { gridType: "unknown" }, { visibilityMode: "private" }, { walls: [] }]) {
      expect(validSettingsDraft({ ...draft, changes }, scene.id)).toBe(false);
    }
  });
});
