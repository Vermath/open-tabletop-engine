import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HpBar, resolveHitPointEdit } from "./hp-bar.js";
import { readUiSource } from "./source-text.js";

const actorPanelSource = readUiSource(resolve(__dirname, "actor-panel.tsx"), "utf8").replace(/\r\n/g, "\n");
const actionsSource = readUiSource(resolve(__dirname, "use-actor-actions.ts"), "utf8").replace(/\r\n/g, "\n");
const sheetSource = readUiSource(resolve(__dirname, "use-actor-sheet.ts"), "utf8").replace(/\r\n/g, "\n");

describe("authoritative Hit Point controls", () => {
  it("routes D&D damage to reviewed typed damage instead of rendering unsafe generic damage steppers", () => {
    const html = renderToStaticMarkup(createElement(HpBar, {
      current: 12,
      max: 20,
      canEdit: true,
      damageRequiresReview: true,
      onAdjust: () => undefined,
      onReviewDamage: () => undefined,
    }));

    expect(html).toContain('title="Review damage with resistances, temporary HP, and death saves included"');
    expect(html).not.toContain('role="note"');
    expect(html).toContain('aria-label="Open reviewed typed damage"');
    expect(html).toContain("Review damage");
    expect(html).toContain('role="meter" aria-label="Hit points" aria-valuemin="0" aria-valuemax="20" aria-valuenow="12"');
    expect(html).not.toContain('aria-label="Take 5 damage"');
    expect(html).not.toContain('aria-label="Take 1 damage"');
    expect(html).toContain('aria-label="Heal 1"');
    expect(html).toContain('aria-label="Heal 5"');
  });

  it("does not expose a meaningless zero-length meter for an unknown health pool", () => {
    const html = renderToStaticMarkup(<HpBar canEdit={false} onAdjust={() => undefined} />);
    expect(html).toContain('role="img" aria-label="Hit points unknown"');
    expect(html).toContain("<strong>? / ?</strong>");
    expect(html).not.toContain('role="meter"');
  });

  it("keeps generic-system damage steppers available", () => {
    const html = renderToStaticMarkup(createElement(HpBar, {
      current: 12,
      max: 20,
      canEdit: true,
      onAdjust: () => undefined,
    }));

    expect(html).toContain('aria-label="Take 5 damage"');
    expect(html).toContain('aria-label="Take 1 damage"');
    expect(html).not.toContain("Reviewed typed damage");
  });

  it("restores the authoritative value for rejected D&D reductions and commits only healing", () => {
    expect(resolveHitPointEdit(12, 20, 5, true)).toEqual({ kind: "review-damage", value: 12, amount: 7 });
    expect(resolveHitPointEdit(12, 20, -2, true)).toEqual({ kind: "review-damage", value: 12, amount: 12 });
    expect(resolveHitPointEdit(12, 20, 11.9, true)).toEqual({ kind: "review-damage", value: 12, amount: 1 });
    expect(resolveHitPointEdit(12, 20, 16.9, true)).toEqual({ kind: "commit", value: 16 });
    expect(resolveHitPointEdit(12, 20, Number.NaN, true)).toEqual({ kind: "reset", value: 12 });
    expect(resolveHitPointEdit(12, 20, 25, true)).toEqual({ kind: "commit", value: 20 });
    expect(resolveHitPointEdit(12, 20, 5, false)).toEqual({ kind: "commit", value: 5 });
  });

  it("explains the separate healing and review paths, resets blank entries, and updates every HP view", () => {
    expect(actorPanelSource).toContain('damageRequiresReview ? "Target HP"');
    expect(actorPanelSource).toContain("Higher HP heals immediately. Lower HP opens a damage review for the difference before defenses.");
    expect(actorPanelSource).toContain("input.valueAsNumber");
    expect(actorPanelSource).toContain("input.value = String(decision.value);");
    expect(actorPanelSource).toContain('decision.kind === "review-damage"');
    expect(actorPanelSource).toContain('aria-label="Reviewed typed damage"');
    expect(sheetSource).toContain('if (actor.systemId === "dnd-5e-srd" && delta < 0)');
    expect(actionsSource).toContain("for (const actor of result.actors) applyActorToSnapshot(actor);");
    expect(actionsSource).toContain("if (result.combat) applyCombatToSnapshot(result.combat);");
  });
});
