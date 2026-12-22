import type { DiceFairnessReport } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { actorActionConsequenceReview } from "./actor-action-review.js";
import { FairnessReport } from "./dice-fairness-dialog.js";

const at = "2026-12-20T18:00:00.000Z";
const review = {
  id: "one", campaignId: "camp", actorId: "hero", actorName: "Wren", purpose: "action" as const, status: "held" as const, reviewCount: 3,
  createdAt: at, updatedAt: at, reviews: [{ at, userId: "player", label: "Longsword", rolls: [{ formula: "1d20+5", total: 8 }] }],
};
const report: DiceFairnessReport = {
  reviews: [review, { ...review, id: "two", status: "used", returned: 1, reviewCount: 2 }],
  rerolls: [{ id: "roll", at, userId: "player", actorName: "Wren", label: "Stealth", before: 6, after: 19 }],
  overrides: [{ id: "log", at, userId: "gone", kind: "save", subject: "Wren", detail: "Fireball · Ogre: failure" }],
  people: { player: "Sam" },
};
const render = (value: DiceFairnessReport) => renderToStaticMarkup(<FairnessReport report={value} busy={false} onRelease={() => {}} />);

describe("dice record", () => {
  it("explains repeated reviews, rerolls and manual results", () => {
    const html = render(report);
    expect(html).toContain("Reviewed 3 times, not used yet");
    expect(html).toContain("Reviewed 2 times, then used. Undo returned these dice once");
    expect(html).toContain("1d20+5 = 8");
    expect(html).toContain("6 → 19 · Heroic Inspiration · Wren");
    expect(html).toContain("Fireball · Ogre: failure · Former member");
    expect(html.match(/Release dice/g)).toHaveLength(1);
  });

  it("has a useful empty state", () => {
    expect(render({ reviews: [], rerolls: [], overrides: [], people: {} })).toContain("Nothing to check");
  });

  it("tells the player when a review shows earlier dice", () => {
    const resolution = { action: { kind: "action", label: "Longsword" } } as Parameters<typeof actorActionConsequenceReview>[1]["resolution"];
    const rolls = [{ formula: "1d20+5", total: 8 }];
    expect(JSON.stringify(actorActionConsequenceReview("Wren", { rolls, resolution }))).not.toContain("Same dice");
    expect(JSON.stringify(actorActionConsequenceReview("Wren", { rolls, resolution, heldDice: { reviews: 2 } }))).toContain("Kept from your earlier review");
  });
});
