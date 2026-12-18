import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");

const assets = readFileSync(resolve(__dirname, "use-table-assets.ts"), "utf8");
const soundboardSource = readFileSync(resolve(__dirname, "use-soundboard.ts"), "utf8");
const fogPresets = readFileSync(resolve(__dirname, "fog-presets.tsx"), "utf8");
const macroSource = readFileSync(resolve(__dirname, "use-dice-macros.tsx"), "utf8");
const chatSource = readFileSync(resolve(__dirname, "use-table-chat.ts"), "utf8");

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
      body("async function uploadSelectedTokenImage", "async function uploadAssetToLibrary", assets),
      body("async function uploadAiAgentReferenceAsset", "function clearAiAgentReferenceAsset"),
      body("async function uploadAssetToLibrary", "async function retryAssetUpload", assets),
      body("async function uploadAudioTrack", "async function toggleAudioTrack", soundboardSource),
    ]) expect(section).toContain("idempotencyKey:");
    expect(body("async function uploadMap", "async function uploadSelectedTokenImage", assets)).toContain("await uploadAssetToLibrary(file, true");
    expect(body("async function uploadAssetToLibrary", "async function retryAssetUpload", assets)).toContain("uploadPreparedSceneMap({ scene: currentSceneForMutation(backgroundScene)");
    const preparationSource = readFileSync(resolve(__dirname, "scene-map-preparation.tsx"), "utf8");
    expect(preparationSource).toContain("expectedUpdatedAt: scene.updatedAt");
    expect(preparationSource).toContain("idempotencyKey: input.idempotencyKey");
    expect(preparationSource).toContain('sharedMutationIdempotencyKey(`scene:map-background:${input.asset.id}`, input.scene.updatedAt, payload)');
  });

  it("guards asset metadata, lifecycle, fog presets, macros, and audio", () => {
    for (const section of [
      body("async function updateAssetMetadata", "async function setSceneBackgroundFromAsset", assets),
      body("async function updateAssetLifecycle", "async function createAssetDeliveryUrl", assets),
      body("async function saveFogPreset", "async function applyFogPreset", fogPresets),
      body("async function applyFogPreset", "async function deleteFogPreset", fogPresets),
      body("async function deleteFogPreset", "async function run(", fogPresets),
      body("async function createAudioTrack", "async function uploadAudioTrack", soundboardSource),
      body("async function toggleAudioTrack", "async function deleteAudioTrack", soundboardSource),
      body("async function deleteAudioTrack", "audioSoundboardOpen, setAudioSoundboardOpen", soundboardSource),
      body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource),
      body("async function sendRoll", "function show", macroSource),
    ]) expect(section).toContain("idempotencyKey:");
    expect(body("async function updateAssetMetadata", "async function setSceneBackgroundFromAsset", assets)).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function updateAssetLifecycle", "async function createAssetDeliveryUrl", assets)).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function saveFogPreset", "async function applyFogPreset", fogPresets)).toContain("expectedSceneUpdatedAt: reviewed");
    expect(body("async function applyFogPreset", "async function deleteFogPreset", fogPresets)).toContain("expectedPresetUpdatedAt: preset.updatedAt, expectedUpdatedAt: reviewed");
    expect(body("async function deleteFogPreset", "async function run(", fogPresets)).toContain("?expectedUpdatedAt=");
    expect(body("async function toggleAudioTrack", "async function deleteAudioTrack", soundboardSource)).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(body("async function deleteAudioTrack", "audioSoundboardOpen, setAudioSoundboardOpen", soundboardSource)).toContain("?expectedUpdatedAt=");
    expect(body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource)).toContain("expectedUpdatedAt: source.updatedAt");
    expect(body("async function saveCurrentDiceFormula", "async function sendRoll", macroSource)).toContain("?expectedUpdatedAt=");
  });

  it("keeps tray and chat posts on the same guarded outbox path", () => {
    const send = body("async function send(", "function rollDice(", chatSource);
    expect(send).toContain("runWorkspaceBoundAction(");
    expect(send).toContain('"chat:create"');
    expect(send).toContain("dice-roll:");
    expect(send).toContain("beginAppendMutation(");
    expect(send).toContain("outbox.post(action, { idempotencyKey: attempt.idempotencyKey, signal: controller.signal }");
    expect(send.indexOf("completeAppendMutation(")).toBeGreaterThan(send.indexOf("await outbox.post("));
  });

  it("binds edits, deletions and moderation to the latest revision and action", () => {
    const change = body("async function changeMessage", "async function exportChatHistory", chatSource);
    expect(change).toContain("runWorkspaceBoundAction(");
    expect(change).toContain("chat:${change.kind}:${message.id}");
    expect(change).toContain("?expectedUpdatedAt=");
    expect(change).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(change.match(/idempotencyKey: sharedMutationIdempotencyKey\(scope, latest.updatedAt,/g)).toHaveLength(2);
  });
});
