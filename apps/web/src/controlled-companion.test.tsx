import type { DndControlledCreatureActionHandoff, Scene, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { adjacentPlacement, chooseCompanion, companionChoice, companionRequest } from "./controlled-companion.js";
import { ControlledCreaturesPanel, lifecycleDraftFromHandoff } from "./controlled-creatures-panel.js";
import { loadControlledCreatureHandoff, saveControlledCreatureHandoff } from "./controlled-creature-handoff-state.js";

function fixture() {
  const form = (name: string, hp: number) => ({
    id: name.toLowerCase(), name, summary: "Cannot attack.", types: ["Fey", "Fiend"],
    data: {
      dnd5eCompanion: { kind: "familiar", formId: name.toLowerCase() }, familiarCannotAttack: true,
      monster: { statBlock: { armorClass: 12, speed: "5 ft., Fly 60 ft.", size: "Tiny", creatureType: "Fey" } },
      hp: { current: hp, max: hp }, rulesVersion: "SRD 5.2.1",
    },
  });
  const forms = [form("Bat", 1), form("Owl", 4)];
  const action = { actorId: "wizard", rollId: "spell-grant-effect", label: "Find Familiar", preparedPreviewKey: "seat-only", resolutionHash: "private" };
  const handoff: DndControlledCreatureActionHandoff = {
    version: 1, status: "supported", action: { ...action, payment: "Ritual without a spell slot" }, forms,
    prefill: {
      kind: "persistent_companion", source: {
        kind: "spell", actorId: "wizard", itemId: "grant", name: "Find Familiar", systemId: "dnd-5e-srd", rulesVersion: "SRD 5.2.1",
      },
      actor: { name: "Bat", type: "monster", data: forms[0]!.data }, originatingAction: action,
      controllerActorId: "wizard", controllerUserId: "player", ownerUserId: "player",
      duration: { mode: "persistent" }, initiative: { mode: "independent" }, command: { required: false, action: "none" },
    },
    sourcedFields: ["kind", "initiative", "duration", "actor.type", "command"], manualChoices: [],
  };
  return { forms, handoff };
}

describe("Companion placement", () => {
  it("switches statistics, preserves the chosen name and restores the spirit choice in just the preparing seat", () => {
    const { handoff, forms } = fixture();
    const draft = { ...lifecycleDraftFromHandoff(handoff), ...chooseCompanion(forms[1]!, "Fiend", "Clover") };
    expect(draft).toMatchObject({ name: "Clover", hpMax: 4, hpCurrent: 4, actorData: { monster: { statBlock: { creatureType: "Fiend" } } } });
    expect(forms[1]!.data.monster.statBlock.creatureType).toBe("Fey");
    expect(companionChoice(forms, draft)?.name).toBe("Owl");
    const message = companionRequest("[[1d20]]", "Find Familiar", draft, forms[1], handoff.action.payment);
    expect(message).toContain("Clover (Fiend Owl) · Ritual without a spell slot");
    expect(message).not.toMatch(/\[\[|seat-only|private/);
    const scope = { campaignId: "table", userId: "player" };
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) };
    saveControlledCreatureHandoff(storage, scope, handoff, draft);
    expect(loadControlledCreatureHandoff(storage, { ...scope, userId: "other" })).toBeUndefined();
    expect(loadControlledCreatureHandoff(storage, scope)?.draft).toEqual(draft);
  });

  it("offers a draft to the player, and a locked review with the authored cost to the GM", () => {
    const { handoff } = fixture();
    const render = (canPlace: boolean) => renderToStaticMarkup(
      <ControlledCreaturesPanel campaignId="table" currentUserId={canPlace ? "gm" : "player"} actors={[]} items={[]}
        scenes={[]} combats={[]} canPrepare canPlace={canPlace} handoff={handoff} onChanged={vi.fn()} onStatus={vi.fn()} onDraftRequest={vi.fn()} />,
    );
    const player = render(false);
    expect(player).toContain("Draft request to GM");
    expect(player).not.toMatch(/Preview lifecycle|Confirm reviewed lifecycle|Token X|seat-only/);
    expect(player).toContain("Spirit type");
    const gm = render(true);
    expect(gm).toContain("Companion form");
    expect(gm).toContain("Ritual without a spell slot");
    expect(gm).toMatch(/Initiative<\/span><select disabled/);
    expect(gm).toContain("Confirm reviewed lifecycle");
    expect(gm).not.toMatch(/Maximum HP|Draft request to GM/);
  });

  it("suggests only a clear adjacent footprint, with no guess for an absent or ambiguous caster", () => {
    const scene = { id: "scene", gridType: "square", width: 200, height: 200 } as Scene;
    const caster = { sceneId: scene.id, actorId: "wizard", x: 0, y: 0, width: 50, height: 50 } as Token;
    const other = { ...caster, actorId: "other", x: 50 };
    expect(adjacentPlacement(scene, [caster, other], "wizard", 100)).toEqual({ sceneId: "scene", tokenX: 0, tokenY: 50, tokenSize: 100 });
    expect(adjacentPlacement(scene, [other], "wizard", 50)).toBeUndefined();
    expect(adjacentPlacement(scene, [caster, { ...caster, x: 150 }], "wizard", 50)).toBeUndefined();
    expect(adjacentPlacement(scene, [caster], "wizard", 200)).toBeUndefined();
  });
});
