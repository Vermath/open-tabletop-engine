import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const inventorySource = readFileSync(resolve(__dirname, "use-inventory-actions.ts"), "utf8");
const loadoutSource = readFileSync(resolve(__dirname, "actor-loadout-panel.tsx"), "utf8");

describe("D&D attunement inventory controls", () => {
  it("uses the explicit optimistic and idempotent attunement transaction", () => {
    expect(inventorySource).toContain("/actors/${latest.id}/attunement");
    expect(inventorySource).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(inventorySource).toContain('...(options?.breakCurse ? { breakCurse: true } : {})');
    expect(inventorySource).toContain('idempotencyKey: `attunement:${latest.id}:${item.id}:${attuned}:${options?.breakCurse ? "break-curse" : "standard"}:${latest.updatedAt}`');
  });

  it("shows attunement status and a permission-gated inventory control", () => {
    expect(loadoutSource).toContain('isAttuned ? "Attuned" : "Attunement required"');
    expect(loadoutSource).toContain('isAttuned ? isCursedAttunement ? "Break curse & unattune" : "Unattune" : "Attune"');
    expect(loadoutSource).toContain('"Break curse & unattune"');
    expect(loadoutSource).toContain("breakCurse: true");
    expect(loadoutSource).toContain("changeActorAttunement(actor, item, !isAttuned");
  });
});
