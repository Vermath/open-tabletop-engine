import type { CombatZone, CombatZoneReview } from "@open-tabletop/api-contracts";
import { createTimestamped, seedState, type Combat, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { rulingProblem } from "../area-spells/choices.js";
import { CombatZoneTable, WatchedAreas, WatchTemplate } from "./launcher.js";
import { ZoneMarks } from "./markers.js";
import { summonGlyphs } from "./summons.js";
import { ZoneArt } from "./zone-art.js";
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

  it("draws every lingering spell the same way each time, and only dashes one that players cannot see", () => {
    const square = { ...scene, gridType: "square" as const, walls: [] };
    const spells = ["web", "entangle", "grease", "cloudkill", "insect-plague", "ice-storm"];
    const pictures = spells.map(id => renderToStaticMarkup(<ZoneArt scene={square} spell={{ id }} point={point} />).replace(/_R[^"_)]*_/g, ""));
    expect(new Set(pictures).size).toBe(spells.length);
    pictures.forEach((picture, i) => {
      expect(picture).toContain('data-spell-zone="' + spells[i] + '"');
      expect(picture).not.toMatch(/NaN|undefined|Infinity/);
      expect(renderToStaticMarkup(<ZoneArt scene={square} spell={{ id: spells[i]! }} point={point} />).replace(/_R[^"_)]*_/g, "")).toBe(picture);
    });
    const wall = { id: "wall-of-fire", end: { x: point.x + 300, y: point.y } };
    expect(renderToStaticMarkup(<ZoneArt scene={square} spell={wall} point={point} />)).not.toContain('stroke-dasharray="7 4"');
    expect(renderToStaticMarkup(<ZoneArt scene={square} spell={wall} point={point} shared={false} />)).toContain('stroke-dasharray="7 4"');
    expect(renderToStaticMarkup(<ZoneArt scene={square} spell={{ id: "wall-of-fire", ring: true }} point={point} />)).toContain("<circle");
  });

  it("keeps an area on the piece it follows, and draws nothing when this seat cannot see that piece", () => {
    const piece = { id: "pack", sceneId: scene.id, x: 100, y: 100, width: 100, height: 100 } as Token;
    const zone: CombatZone = { sceneId: scene.id, id: "zone", point, spell: { id: "conjure-animals", anchorTokenId: piece.id } };
    const render = (tokens: Token[], frame?: () => Token) => renderToStaticMarkup(<ZoneMarks scene={scene} zones={[zone]} tokens={tokens} frame={frame} />);
    expect(render([piece])).toContain('cx="150" cy="150"');
    expect(render([piece], () => ({ ...piece, x: 300 }))).toContain('cx="350" cy="150"');
    expect(render([])).not.toContain("data-spell-zone");
    expect([...summonGlyphs([zone, { ...zone, id: "w", spell: { id: "spiritual-weapon", anchorTokenId: "blade" } },
      { ...zone, id: "g", spell: { id: "spirit-guardians", anchorTokenId: "cleric" } }])]).toEqual([["pack", "paw"], ["blade", "sword"]]);
  });
});
