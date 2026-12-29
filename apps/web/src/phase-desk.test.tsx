import type { AudioTrack, Scene, ScenePhase } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { PhaseDesk, phaseCommand } from "./phase-desk.js";

const createdAt = "2026-11-12T14:00:00.000Z";
const phase: ScenePhase = {
  id: "dawn", name: "Sunrise", trigger: "When the dawn horn sounds", daylight: "dusk", weather: null,
  lights: [], fog: [], mix: [{ kind: "music", trackId: "track", volume: .6 }],
};
const scene: Scene = { ...createBlankCanvasDemoSnapshot(createdAt).scenes[0]!, active: true, scenePhases: [phase] };
const track: AudioTrack = {
  id: "track", campaignId: scene.campaignId, url: "https://example.test/track.mp3", name: "First light", playing: true,
  createdAt, updatedAt: createdAt, createdBy: "gm", kind: "music", volume: .3, loop: true,
};
it("sends only the phase selector and reviewed revisions with the mix", () => {
  const command = phaseCommand(scene, [scene], [track], phase).command;
  expect(command).toEqual({
    mode: "mix", layers: [{ trackId: "track", expectedUpdatedAt: createdAt, volume: .6 }],
    expectedPlaying: [{ trackId: "track", expectedUpdatedAt: createdAt }],
    scene: { sceneId: scene.id, expectedUpdatedAt: scene.updatedAt, expectedActiveSceneId: scene.id, activate: false, phaseId: "dawn" },
  });
});
it("will not switch maps, act on stale scenes or send an incomplete mix", () => {
  const other = { ...scene, active: false };
  expect(phaseCommand(other, [other], [track], phase).command).toBeUndefined();
  expect(phaseCommand(scene, [{ ...scene, updatedAt: "later" }], [track], phase).command).toBeUndefined();
  expect(phaseCommand(scene, [scene], [], phase).command).toBeUndefined();
  expect(phaseCommand(scene, [scene], [track], { ...phase, mix: [] }).command?.layers).toEqual([]);
});
it("presents the GM trigger, private audition and live action separately", () => {
  const html = renderToStaticMarkup(<PhaseDesk scene={scene} scenes={[scene]} tracks={[track]} quiet={false} busy={false}
    play={vi.fn()} save={vi.fn()} run={vi.fn()} preview={vi.fn()} endPreview={vi.fn()} />);
  expect(html).toContain("When the dawn horn sounds");
  expect(html).toContain("Preview audio privately · Sunrise");
  expect(html).toContain("Go live · Sunrise");
  expect(html).not.toContain(track.url);
});
