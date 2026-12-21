import type { CombatZone, CombatZoneReview } from "@open-tabletop/api-contracts";
import { createTimestamped, seedState, type Combat, type SceneAnnotation } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { rulingProblem } from "../area-spells/choices.js";
import { CombatZoneTable, WatchedAreas, WatchTemplate } from "./launcher.js";
import { ZoneMarks } from "./markers.js";
import { WatchTemplateForm } from "./watch.js";

const scene = seedState().scenes[0]!;
const point = { x: 425, y: 325 };
const hazard: SceneAnnotation = createTimestamped("template", {
  sceneId: scene.id, kind: "template" as const, points: [point, { x: 475, y: 325 }], radius: 50,
  templateShape: "circle" as const, visibility: "gm" as const, createdByUserId: "gm", color: "red",
  label: "Hidden fire", templateDamageFormula: "2d6", templateDamageType: "fire",
  templateSaveAbility: "dexterity", templateSaveDc: 12,
});
const combat = createTimestamped("combat", {
  campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0, combatants: [],
}) as Combat;

describe("ongoing area controls", () => {
  it("surfaces pending saves only to an active reviewer and requires typed damage and a save", () => {
    const buttons = (live: boolean, triggers: number, area = hazard) => renderToStaticMarkup(
      <CombatZoneTable.Provider value={{ live, triggers, count: 2, open: vi.fn() }}>
        <WatchedAreas /><WatchTemplate area={area} />
      </CombatZoneTable.Provider>);
    expect(buttons(false, 2)).toBe("");
    expect(buttons(true, 0)).toContain("Watched areas · 2");
    expect(buttons(true, 3)).toContain("Area saves · 3");
    expect(buttons(true, 0)).toContain("Watch area");
    expect(buttons(true, 0, { ...hazard, templateSaveDc: undefined })).not.toContain("Watch area");
    expect(buttons(true, 0, { ...hazard, templateDamageType: undefined })).not.toContain("Watch area");
  });

  it("shows timing, the saved hazard values and the import boundary before arming", () => {
    const markup = renderToStaticMarkup(<WatchTemplateForm scene={scene} area={hazard}
      combat={combat} busy={false} send={vi.fn()} />);
    expect(markup).toContain("Hidden fire");
    expect(markup).toContain("2d6 fire · DC 12 dexterity");
    expect(markup).toContain("Entry or turn end");
    expect(markup).toContain("Half damage on a successful save");
    expect(markup).toContain("Start watching");
    expect(markup).toContain("after importing");
    expect(rulingProblem({})).toBeUndefined();
    expect(rulingProblem({ damage: 0 })).toContain("GM note");
    expect(rulingProblem({ targets: [{ actorId: "hero", save: "failure" }] })).toContain("GM note");
    expect(rulingProblem({ damage: 0, note: "At the table" })).toBeUndefined();
  });

  it("renders only watch locations on the current map and never embeds private review data in the art", () => {
    const beam: CombatZone = { sceneId: scene.id, id: "beam", point };
    const gm: CombatZoneReview = {
      source: { kind: "moonbeam", casterId: "secret", itemId: "private", castRound: 1, expiresAtRound: 11, level: 4, shared: false },
      combatId: combat.id, updatedAt: scene.updatedAt, label: "Hidden spell", ability: "constitution",
      dc: 14, formula: "4d10", damageType: "radiant", half: true, pending: [],
    };
    const render = (...zones: CombatZone[]) => renderToStaticMarkup(<ZoneMarks scene={scene} zones={zones} />);
    expect(render({ ...beam, point: undefined }, { ...beam, sceneId: "other" })).toBe("");
    expect(render(beam)).toContain('cx="425" cy="325"');
    expect(render(beam)).not.toContain("stroke-dasharray");
    const mark = render({ ...beam, review: gm });
    expect(mark).toContain("stroke-dasharray");
    expect(mark).not.toMatch(/secret|private|Hidden spell|4d10|radiant/i);
  });
});
