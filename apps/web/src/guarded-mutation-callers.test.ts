import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");

const soundboardSource = readFileSync(resolve(__dirname, "use-soundboard.ts"), "utf8");
const sceneToolsSource = readFileSync(resolve(__dirname, "use-scene-tools.tsx"), "utf8");
const macroSource = readFileSync(resolve(__dirname, "use-dice-macros.tsx"), "utf8");

function body(start: string, end: string, module = source): string {
  const from = module.indexOf(start);
  const to = module.indexOf(end, from);
  expect(from).toBeGreaterThanOrEqual(0);
  expect(to).toBeGreaterThan(from);
  return module.slice(from, to);
}

describe("guarded tabletop mutation callers", () => {
  it("guards every asset upload and background assignment", () => {
    for (const section of [
      body("async function uploadMap", "async function uploadSelectedTokenImage"),
      body("async function uploadSelectedTokenImage", "async function uploadAiAgentReferenceAsset"),
      body("async function uploadAiAgentReferenceAsset", "function clearAiAgentReferenceAsset"),
      body("async function uploadAssetToLibrary", "async function retryAssetUpload"),
      body("async function uploadAudioTrack", "async function toggleAudioTrack", soundboardSource),
    ]) expect(section).toContain("idempotencyKey:");
    expect(body("async function uploadMap", "async function uploadSelectedTokenImage")).toContain("uploadPreparedSceneMap({ scene: latestScene");
    expect(body("async function uploadAssetToLibrary", "async function retryAssetUpload")).toContain("uploadPreparedSceneMap({ scene: currentSceneForMutation(backgroundScene)");
    const preparationSource = readFileSync(resolve(__dirname, "scene-map-preparation.tsx"), "utf8");
    expect(preparationSource).toContain("expectedUpdatedAt: scene.updatedAt");
    expect(preparationSource).toContain("idempotencyKey: input.idempotencyKey");
    expect(preparationSource).toContain('sharedMutationIdempotencyKey(`scene:map-background:${input.asset.id}`, input.scene.updatedAt, payload)');
  });

  it("guards asset metadata, lifecycle, fog presets, macros, and audio", () => {
    for (const section of [
      body("async function updateAssetMetadata", "async function setSceneBackgroundFromAsset"),
      body("async function updateAssetLifecycle", "async function createAssetDeliveryUrl"),
      body("async function saveFogPreset", "async function applyFogPreset", sceneToolsSource),
      body("async function deleteFogPreset", "function renderFogPanel", sceneToolsSource),
      body("async function createAudioTrack", "async function uploadAudioTrack", soundboardSource),
      body("async function toggleAudioTrack", "async function deleteAudioTrack", soundboardSource),
      body("async function deleteAudioTrack", "audioSoundboardOpen, setAudioSoundboardOpen", soundboardSource),
      body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource),
      body("async function sendRoll", "function show", macroSource),
    ]) expect(section).toContain("idempotencyKey:");
    expect(body("async function updateAssetMetadata", "async function setSceneBackgroundFromAsset")).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function updateAssetLifecycle", "async function createAssetDeliveryUrl")).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function deleteFogPreset", "function renderFogPanel", sceneToolsSource)).toContain("?expectedUpdatedAt=");
    expect(body("async function toggleAudioTrack", "async function deleteAudioTrack", soundboardSource)).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function deleteAudioTrack", "audioSoundboardOpen, setAudioSoundboardOpen", soundboardSource)).toContain("?expectedUpdatedAt=");
    expect(body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource)).toContain("expectedUpdatedAt: source.updatedAt");
    expect(body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource)).toContain("?expectedUpdatedAt=");
  });

  it("guards chat create, edit, delete, and moderation", () => {
    const submit = body("async function submitChatCommand", "async function editChatMessage");
    const edit = body("async function editChatMessage", "async function deleteChatMessage");
    const remove = body("async function deleteChatMessage", "async function moderateChatMessage");
    const moderate = body("async function moderateChatMessage", "async function exportChatHistory");
    expect(submit).toContain('attemptScope = "chat:create"');
    expect(submit).toContain("idempotencyKey: attempt.idempotencyKey");
    expect(edit).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(edit).toContain("idempotencyKey:");
    expect(remove).toContain("?expectedUpdatedAt=");
    expect(remove).toContain("idempotencyKey:");
    expect(moderate).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(moderate).toContain("idempotencyKey:");
  });
});
