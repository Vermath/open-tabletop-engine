import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { playTrackCommand, previewTracks } from "./audio-cues.js";
import { hasHeroVoices, heroVoice, heroVoices, voicePreview } from "./hero-voices.js";

describe("Ember Vault voice lines", () => {
  it("keeps the voice picker out of unrelated scenes, including those with the same title", () => {
    const scene = { id: "other", campaignId: "different", metadata: {}, name: "Vault Entry" } as Scene;
    expect(hasHeroVoices()).toBe(false);
    expect(hasHeroVoices(scene)).toBe(false);
    expect(hasHeroVoices({ ...scene, metadata: { starterAdventure: "ember-vault" } })).toBe(true);
    expect(hasHeroVoices({ ...scene, id: "scn_vault_entry", campaignId: "camp_demo" })).toBe(true);
    expect(hasHeroVoices({ ...scene, id: "scn_vault_entry", metadata: { demoPresentationVersion: 1 } })).toBe(false);
  });

  it("provides one small file, transcript and private one-shot per line, with no external URL matches", () => {
    expect(new Set(heroVoices.map(line => line.url)).size).toBe(8);
    for (const line of heroVoices) {
      const bytes = readFileSync(resolve(__dirname, "../public", "." + line.url));
      expect(bytes.byteLength).toBeGreaterThan(1_000);
      expect(bytes.byteLength).toBeLessThan(40_000);
      expect(heroVoice("https://other.test" + line.url)).toBeUndefined();
      expect(heroVoice(line.url)).toBe(line);
      const track = voicePreview(line);
      expect(track.playing).toBe(false);
      const [preview] = previewTracks(playTrackCommand([], track).layers, [track], "now");
      expect(preview).toMatchObject({ id: "local:" + line.id, name: line.speaker + " · " + line.text,
        url: line.url, startedAt: "now", kind: "sfx", playing: true, loop: false });
    }
  });
});
