import type { Actor, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { CombatSetupDialog } from "./combat-setup-dialog.js";
import { validateCombatSetup } from "./combat-setup.js";

const snapshot = createBlankCanvasDemoSnapshot();
const seat = snapshot.members[0]!;
const actor: Actor = {
  id: "aria", name: "Aria", campaignId: seat.campaignId, type: "character", systemId: "dnd-5e-srd",
  permissions: {}, data: {}, createdAt: seat.createdAt, updatedAt: seat.updatedAt
};
const token: Token = {
  id: "hero", name: actor.name, actorId: actor.id, sceneId: snapshot.scenes[0]!.id,
  x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: false, locked: false, layer: "gm",
  visionEnabled: false, visionRadius: 0, disposition: "friendly", metadata: {}, createdAt: seat.createdAt, updatedAt: seat.updatedAt
};
const input = {
  tokens: [token], actors: [actor], seat, selectedTokenIds: [token.id],
  initiativeDrafts: {}, rollNpcInitiative: true, rollCharacterInitiative: true
};

function dialog(actors: Actor[], surpriseEnabled: boolean) {
  return renderToStaticMarkup(<CombatSetupDialog
    sceneName="Bridge" tokens={input.tokens} actors={actors} seat={seat} initialSelectedTokenIds={input.selectedTokenIds}
    surpriseEnabled={surpriseEnabled} onClose={() => {}} onConfirm={async () => {}} />);
}

describe("GM character initiative", () => {
  it("offers a separate unchecked option for a readable D&D sheet and describes the roll audience", () => {
    const html = dialog([actor], true);
    const checkbox = html.match(/<input[^>]+aria-describedby="combat-character-help"[^>]*>/)?.[0];
    expect(checkbox).toContain('type="checkbox"');
    expect(checkbox).not.toContain("checked");
    expect(html).toContain("Roll for characters without totals");
    expect(html).toContain("Entered totals stay unchanged");
    expect(html).toContain("Hidden tokens and linked floors keep rolls GM-only");
    expect(html).toContain("Surprise adds disadvantage");
    expect(html).toContain("Hidden from players");
    expect(html).toContain("Enter initiative for Aria.");
    expect(dialog([actor], false)).not.toContain("Surprise adds disadvantage");
    expect(dialog([{ ...actor, systemId: "generic-fantasy" }], true)).not.toContain("Roll for characters");
    expect(dialog([], true)).not.toContain("Roll for characters");
    // The way past a missing total sits beside the message about it.
    expect(html).toMatch(/<button[^>]*>(?:(?!<\/button>).)*Roll for characters<\/button>/);
  });

  it("preserves manual totals, independent NPC rolls and per-token privacy", () => {
    const mixed = {
      ...input, selectedTokenIds: ["hero", "enemy", "torch"],
      tokens: [token, { ...token, id: "enemy", actorId: "monster" }, { ...token, id: "torch", actorId: undefined }],
      actors: [actor, { ...actor, id: "monster", type: "monster" }]
    };
    expect(validateCombatSetup({ ...mixed, initiativeDrafts: { torch: "-1" } }).submission).toMatchObject({
      characterRolls: { hero: { actorId: actor.id, hidden: true } }, manualInitiatives: { torch: -1 }
    });
    expect(validateCombatSetup(mixed).submission).toBeUndefined();
    expect(validateCombatSetup({ ...input, initiativeDrafts: { hero: "16" } }).submission?.manualInitiatives).toEqual({ hero: 16 });
    expect(validateCombatSetup({ ...input, initiativeDrafts: { hero: "1e" } }).submission).toBeUndefined();
  });

  it("requires a manual total after access, actor or system changes regardless of a previous opt-in", () => {
    const invalid = [
      { seat: undefined }, { seat: { ...seat, active: false } }, { seat: { ...seat, role: "player" as const } },
      ...["combat.manage", "dice.roll", "actor.read", "actor.readPrivate"].map((permission) => ({
        seat: { ...seat, permissions: seat.permissions.filter((value) => value !== permission) }
      })),
      { actors: [] }, { actors: [{ ...actor, redacted: true }] }, { actors: [{ ...actor, campaignId: "other" }] },
      { actors: [{ ...actor, systemId: "generic-fantasy" }] }, { tokens: [{ ...token, actorId: undefined }] }
    ];
    for (const changes of invalid) {
      expect(validateCombatSetup({ ...input, ...changes })).toEqual({ error: "Enter initiative for Aria." });
    }
  });
});
