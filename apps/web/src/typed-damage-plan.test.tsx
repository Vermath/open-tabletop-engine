import type { Actor, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import { TypedDamageCard } from "./typed-damage-card.js";
import {
  concentrationCheck, damageCatalog, freezeDamageRoll, marksChanged, newDamageDraft, planDamage, reviewConcentration,
  type DamageDraft, type DamagePlan, type DamageScope
} from "./typed-damage-plan.js";
import { DamageReview, damageBreakdown } from "./typed-damage-review.js";

function sheet(id: string, owner = "gm", name = id): Actor {
  return { id, name, ownerUserId: owner, systemId: "dnd-5e-srd", campaignId: "table",
    type: "character", data: { hp: { current: 999, max: 999 } }, permissions: {}, createdAt: "", updatedAt: "" };
}
const primary = sheet("archer", "player");
const first = sheet("fox-shared", "player", "Scout");
const second = sheet("owl-shared", "player", "Scout");
const privateActor = sheet("secret");
const manual = sheet("manual", "player");
const actors = [primary, first, second, manual, privateActor, { ...sheet("other"), campaignId: "other" }, { ...sheet("generic"), systemId: "generic-fantasy" }];

function piece(id: string, override: Partial<Token> = {}): Token {
  return { id, name: "Scout", sceneId: "scene", actorId: id, width: 50, height: 50, x: 100, y: 50,
    rotation: 0, hidden: false, locked: false, disposition: "neutral", visionEnabled: false, visionRadius: 0,
    targetedByUserIds: ["player"], metadata: {}, createdAt: "", updatedAt: "", ...override };
}
const scope: DamageScope = { viewerId: "player", sceneId: "scene", manageAll: false,
  tokens: [piece(first.id), piece("other-fox", { actorId: first.id }), piece(second.id), piece("unlinked"), piece(privateActor.id)] };
const catalog = damageCatalog(primary, actors, scope);
const draft = (): DamageDraft => ({ ...newDamageDraft(primary.id), amount: "7", recipients: catalog.marked, copiedMarks: catalog.marked });
function checked(damage: DamageDraft): DamagePlan {
  const result = planDamage(damage, catalog);
  expect(typeof result, String(result)).toBe("object");
  return result as DamagePlan;
}

describe("damage recipient selection", () => {
  it("uses only this seat's map marks, excludes inaccessible sheets and preserves eligible off-board choices", () => {
    expect(catalog.marked).toEqual([first.id, second.id]);
    expect(catalog.ignored).toBe(2);
    expect(catalog.duplicateMarks).toBe(1);
    expect([...catalog.entries.keys()]).toEqual([primary.id, first.id, second.id, manual.id]);
    expect(catalog.entries.get(first.id)?.label).not.toBe(catalog.entries.get(second.id)?.label);
    expect(catalog.entries.get(manual.id)?.onMap).toBe(false);
    const gm = damageCatalog(primary, actors, { ...scope, viewerId: "gm", manageAll: true });
    expect(gm.marked).toEqual([]);
    expect(gm.entries.has(privateActor.id)).toBe(true);
    expect(gm.entries.has("other")).toBe(false);
    expect(gm.entries.has("generic")).toBe(false);
    const redacted = { ...privateActor, redacted: true };
    expect(damageCatalog(primary, [redacted], { ...scope, manageAll: true }).entries.has(redacted.id)).toBe(false);
  });

  it("does not let any concealed or other-scene token influence a preview or mark count", () => {
    const filtered = damageCatalog(primary, actors, {
      ...scope, tokens: [...scope.tokens, piece(primary.id, { hidden: true }), piece("private", { actorId: primary.id, layer: "gm" }),
        piece("backdrop", { actorId: manual.id, layer: "map" }), piece(manual.id, { sceneId: "elsewhere" })]
    });
    expect(filtered).toEqual(catalog);
    const html = renderToStaticMarkup(<TypedDamageCard campaignId="table" actor={primary} actors={actors} scope={scope}
      canApply onApplied={vi.fn()} />);
    expect(html).toContain("Use my marks · 2");
    expect(html).toContain("manual");
    expect(html).not.toContain("secret");
    const denied = renderToStaticMarkup(<TypedDamageCard campaignId="table" actor={primary} actors={actors} scope={scope}
      canApply={false} onApplied={vi.fn()} />);
    expect(denied).not.toMatch(/Scout|Typed damage amount|Use my marks/);
  });

  it("keeps the source by default, replaces it explicitly, and never applies twice to a linked sheet", () => {
    expect(checked(newDamageDraft(primary.id))).toMatchObject({ actorId: primary.id, request: { targetActorIds: [] } });
    const plan = checked({ ...draft(), recipients: [second.id, first.id, second.id], rulings: { [first.id]: "half" } });
    expect(plan).toEqual({ actorId: second.id, skipped: [], request: {
      operation: "typed-damage", prepare: true, amount: 7, damageType: "fire",
      targetActorIds: [first.id], targetDamages: [{ actorId: first.id, amount: 3 }]
    } });
    expect(JSON.stringify(plan)).not.toContain(primary.id);
    const skipped = checked({ ...draft(), rulings: { [first.id]: "none" } });
    expect(skipped).toMatchObject({ actorId: second.id, skipped: [first.id], request: { targetActorIds: [] } });
    expect(JSON.stringify(skipped.request)).not.toContain(first.id);
    expect(checked({ ...draft(), amount: "1", rulings: { [second.id]: "half" } }).skipped).toEqual([second.id]);
  });

  it("requires renewed review after marks change, with no dependence on their display order", () => {
    expect(marksChanged(draft(), { ...catalog, marked: [...catalog.marked].reverse() })).toBe(false);
    expect(planDamage(draft(), { ...catalog, marked: [first.id] })).toMatch(/changed/);
    expect(planDamage({ ...draft(), recipients: [privateActor.id] }, catalog)).toMatch(/available/);
    expect(planDamage({ ...draft(), recipients: [] }, catalog)).toMatch(/at least one/);
    expect(planDamage({ ...draft(), recipients: Array.from({ length: 51 }, (_, i) => String(i)) }, catalog)).toMatch(/50/);
  });

  it("sends one formula or independent components with no unrelated amount or type", () => {
    const mixed = checked({ ...draft(), mode: "components", criticalHit: true });
    expect(mixed.request).toEqual({ operation: "typed-damage", prepare: true, criticalHit: true, targetActorIds: [second.id],
      components: [{ amount: 1, damageType: "slashing" }, { amount: 1, damageType: "fire" }] });
    expect(checked({ ...draft(), mode: "formula", formula: " 2d6 + 3 " }).request)
      .toEqual({ operation: "typed-damage", prepare: true, formula: "2d6 + 3", damageType: "fire", targetActorIds: [second.id] });
    for (const amount of ["", " ", "-1", "0", "1.25", "1e50"]) expect(typeof planDamage({ ...draft(), amount }, catalog)).toBe("string");
    expect(planDamage({ ...draft(), mode: "formula", formula: "" }, catalog)).toMatch(/formula/);
  });

  it("never promotes a skipped or half-damage recipient to full when changing input modes", () => {
    for (const mode of ["components", "formula"] as const) {
      const plan = checked({ ...draft(), mode, rulings: { [first.id]: "none" } });
      expect(plan).toMatchObject({ actorId: second.id, skipped: [first.id], request: { targetActorIds: [] } });
      expect(planDamage({ ...draft(), mode, rulings: { [first.id]: "half" } }, catalog)).toMatch(/fixed amount/);
    }
  });
});

describe("exact damage review", () => {
  it("keeps one server total through multiple concentration checks, including a separate failed save", () => {
    const plan = checked({ ...draft(), mode: "formula", formula: "4d6" });
    const check = { actorId: first.id, expectedActorUpdatedAt: "first-revision", damage: 10, dc: 10 };
    const pending = {
      actorId: first.id, actorName: first.name,
      preview: { blockers: [{ code: "rules.save_required", message: "Check save" }],
        details: { amount: 21, concentrationCheck: { ...check, passed: false } } }
    };
    const other = {
      actorId: second.id, actorName: second.name,
      preview: { details: { amount: 21, concentrationCheck: { ...check, actorId: second.id, damage: 21, passed: false } } }
    };
    const preview: PreparedTypedDamageResponse = { status: "blocked", blockers: [], batch: { targets: [pending, other] } };
    const rolled = freezeDamageRoll(plan, preview);
    expect(rolled.rolled).toEqual({ formula: "4d6", total: 21 });
    expect(rolled.request.amount).toBe(21);
    expect(rolled.request.formula).toBeUndefined();
    const success = reviewConcentration(rolled, pending, "pass");
    expect(success.reason).toBeUndefined();
    expect(success.next.request.successfulConcentrationSaves).toEqual([check]);
    const failure = reviewConcentration(success.next, other, "fail");
    expect(failure.reason).toBe("Failed DC 10 Constitution save after 21 damage");
    expect(failure.next.request).toEqual(success.next.request);
    expect(failure.next.ended).toEqual([second.id]);
    expect(rolled.request.successfulConcentrationSaves).toBeUndefined();
    const html = renderToStaticMarkup(<DamageReview preview={preview} plan={rolled} catalog={catalog} onSave={vi.fn()} canEnd />);
    expect(html).toContain("4d6 = 21 fire");
    expect(html).toContain("DC 10 Constitution save");
    expect(html).toContain("Record success");
    expect(html).toContain("Review failed save");
    expect(html).not.toContain("Check save");
    expect(html).not.toContain("undefined");
    expect(concentrationCheck({ ...pending, actorId: second.id })).toBeUndefined();
    expect(() => reviewConcentration(plan, pending, "pass")).toThrow(/rolled total/);
    expect(() => reviewConcentration(rolled, { ...pending, actorId: second.id }, "fail")).toThrow(/pending Constitution/);
  });

  it("offers separate cleanup only for linked effects and keeps controlled creatures in their workflow", () => {
    const plan = checked(draft());
    const target = { actorId: first.id, actorName: first.name, preview: { details: { concentrationCleanup: "linked-effects" } } };
    const preview: PreparedTypedDamageResponse = { status: "blocked", blockers: [], batch: { targets: [target] } };
    const render = () => renderToStaticMarkup(<DamageReview preview={preview} plan={plan} catalog={catalog} onSave={vi.fn()} canEnd />);
    expect(render()).toContain("Review linked effects");
    expect(render()).not.toContain("Record success");
    expect(reviewConcentration(plan, target, "end").next.ended).toEqual([first.id]);
    target.preview.details.concentrationCleanup = "controlled-creatures";
    expect(render()).not.toContain("Review linked effects");
    expect(() => reviewConcentration(plan, target, "end")).toThrow(/effects need to end/);
  });
  it("reports authoritative defenses, HP, temporary HP, death saves and exact changes without looking up local HP", () => {
    const plan = checked({ ...draft(), rulings: { [second.id]: "none" } });
    const preview: PreparedTypedDamageResponse = {
      status: "ready", blockers: [], batch: { targets: [{ actorId: first.id, actorName: first.name, preview: {
        changes: [{ path: "/hp/current", operation: "replace", before: 4, after: 0 },
          { path: "/temporaryHitPoints/current", operation: "replace", before: 10, after: 0 },
          { path: "/lifeState", operation: "replace", before: "conscious", after: "unconscious" }],
        proposedData: { hp: { current: 0 }, deathSaves: { successes: 1, failures: 2 } },
        details: { amount: 7, damageType: "fire", effects: [{ targetActorId: first.id, type: "damage", amount: 14, vulnerability: ["fire"] }] },
      } }] }
    };
    expect(damageBreakdown(preview.batch.targets[0]!)).toEqual([{ amount: 7, damageType: "fire", adjustedAmount: 14, defense: "vulnerability" }]);
    const html = renderToStaticMarkup(<DamageReview plan={plan} preview={preview} catalog={catalog} />);
    expect(html).toContain("Fire · vulnerability");
    expect(html).toContain("HP 4 → 0");
    expect(html).toContain("10 → 0");
    expect(html).toContain("Unconscious");
    expect(html).toContain("Death saves · 1 passed · 2 failed");
    expect(html).toContain("Exact changes · 3");
    expect(html).toContain("Skipped at zero");
    expect(html).not.toContain("999");
  });
});
