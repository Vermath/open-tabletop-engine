import type { Actor, Scene, Token } from "@open-tabletop/core";
import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInterfaceSoundPlayer, defaultInterfaceSounds, interfaceTurnKey, useInterfaceSounds } from "./interface-sounds.js";

describe("interface sounds", () => {
  it("tracks owned health while muted without rescanning unchanged placements", () => {
    const readScene = vi.fn(() => "map");
    const tokens = [{ get sceneId() { return readScene(); }, actorId: "hero", layer: "map" } as Token];
    const actors: Actor[] = [{ id: "hero", ownerUserId: "player", campaignId: "camp", name: "Hero",
      type: "character", systemId: "generic-fantasy", createdAt: "", updatedAt: "", permissions: {}, data: { hp: { current: 4, max: 5 } } }];
    const reads: number[] = [];
    function Probe() {
      const [step, advance] = useState(0);
      useInterfaceSounds({ preferences: undefined, muted: step === 0, masterVolume: 1,
        actors, tokens, userId: "player", scene: { id: step < 2 ? "map" : "other" } as Scene, onSettingsChange: vi.fn() });
      reads.push(readScene.mock.calls.length);
      if (step < 2) advance(step + 1);
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(reads).toEqual([1, 1, 2]);
  });

  it("defaults to a quiet enabled setting", () => {
    expect(defaultInterfaceSounds.enabled).toBe(true);
    expect(defaultInterfaceSounds.volume).toBeLessThan(0.3);
  });
  it("leaves the audio context unopened when a cue is muted or gesture-gated", () => {
    const create = vi.fn(() => { throw new Error("unexpected audio context"); });
    const player = createInterfaceSoundPlayer(create);
    player.play("ping", 0.2, false);
    player.play("dice", 0, true);
    expect(create).not.toHaveBeenCalled();
  });
  it("recognizes a new player turn without replaying cues on roster reindexing", () => {
    const before = { id: "combat", round: 2, turnIndex: 1 };
    const reindexed = { ...before, turnIndex: 0 };
    const combatant = { id: "current-player" };
    expect(interfaceTurnKey(reindexed, combatant)).toBe(interfaceTurnKey(before, combatant));
    expect(interfaceTurnKey({ ...reindexed, round: 3 }, combatant)).not.toBe(interfaceTurnKey(before, combatant));
    expect(interfaceTurnKey(reindexed, { id: "next-player" })).not.toBe(interfaceTurnKey(before, combatant));
  });
});
