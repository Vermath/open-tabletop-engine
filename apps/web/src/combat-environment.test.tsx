import type { Combat, CombatEnvironmentMechanic } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { CombatEnvironment, EnvironmentReminder } from "./combat-environment.js";
import { environmentDraft, environmentDraftKey, environmentPayload, floodExample, isEnvironmentDraft } from "./combat-environment-draft.js";
import { EnvironmentEditor } from "./combat-environment-editor.js";
import { newDamageDraft } from "./typed-damage-plan.js";

const seat = {
  userId: "gm", user: { id: "gm" }, id: "seat", role: "gm", active: true, campaignId: "camp", permissions: ["combat.manage"],
  createdAt: "joined", updatedAt: "granted",
} as CampaignMemberInfo;
const rule: CombatEnvironmentMechanic = {
  id: "geyser", name: "Boiling pool", description: "Choose a vent", visibility: "public", enabled: true,
  kind: "lair_action", schedule: { timing: "initiative_count", initiativeCount: 10, startsAtRound: 2, intervalRounds: 2 },
  options: [{ id: "steam", name: "Steam jet", description: "Check line of sight.", damage: { formula: "1d8", damageType: "fire" } }],
  triggerCount: 0, createdAt: "then", updatedAt: "today",
};
const combat: Combat = {
  id: "fight", campaignId: seat.campaignId, createdAt: "then", updatedAt: "latest", combatants: [],
  active: true, round: 4, turnIndex: 1, environmentMechanics: [rule],
  turnPresentation: { environmentActions: [{ mechanicId: rule.id, when: "after" }] },
};

describe("lair and regional choices", () => {
  it("only resumes work at the same encounter with the same active, authorized GM seat", () => {
    const key = environmentDraftKey(combat, seat);
    expect(key).toBeTruthy();
    expect(environmentDraftKey({ ...combat, updatedAt: "later", round: 5 }, seat)).toEqual(key);
    expect(environmentDraftKey({ ...combat, createdAt: "new" }, seat)).not.toEqual(key);
    expect(environmentDraftKey(combat, { ...seat, updatedAt: "reissued" })).not.toEqual(key);
    expect(environmentDraftKey(combat, { ...seat, permissions: [] })).toBeUndefined();
    expect(environmentDraftKey(combat, { ...seat, role: "player" })).toBeUndefined();
    expect(environmentDraftKey(combat, { ...seat, active: false })).toBeUndefined();
    expect(environmentDraftKey({ ...combat, campaignId: "other" }, seat)).toBeUndefined();
    expect(environmentDraftKey({ ...combat, active: false }, seat)).toBeUndefined();
  });

  it("keeps partial drafts locally, sends only intentional fields and never overwrites a missing or changed rule", () => {
    const draft = environmentDraft(rule);
    expect(isEnvironmentDraft({ ...draft, count: "", options: [{ name: "", description: "" }] })).toBe(true);
    expect(isEnvironmentDraft({ ...draft, options: [null] })).toBe(false);
    expect(isEnvironmentDraft({ ...draft, options: Array(21).fill(rule.options[0]) })).toBe(false);
    expect(isEnvironmentDraft({ ...draft, options: [{ ...rule.options[0], damage: { formula: "1d6", damageType: "unknown" } }] })).toBe(false);
    expect(environmentPayload(draft, combat)).toEqual({
      kind: rule.kind, name: rule.name, description: rule.description, visibility: rule.visibility,
      schedule: rule.schedule, options: rule.options, expectedUpdatedAt: combat.updatedAt,
    });
    expect(environmentPayload(draft, { ...combat, environmentMechanics: [] })).toBeUndefined();
    expect(environmentPayload(draft, { ...combat, environmentMechanics: [{ ...rule, updatedAt: "changed" }] })).toBeUndefined();
    const copying = { ...draft, source: undefined, options: [{ ...rule.options[0]!, oldGrant: "omit" }] };
    expect(environmentPayload(copying, combat)?.options).toEqual([{
      name: "Steam jet", description: "Check line of sight.", damage: { formula: "1d8", damageType: "fire" },
    }]);
    expect(environmentPayload(floodExample(), combat)?.schedule.startsAtRound).toBe(4);
  });

  it("shows a manager the host-computed reminder and typed options, and a player the published text only", () => {
    expect(renderToStaticMarkup(<EnvironmentReminder combat={combat} />)).toContain("After this turn · Boiling pool");
    expect(renderToStaticMarkup(<EnvironmentReminder combat={{ ...combat, turnPresentation: {} }} />)).toBe("");
    const props = { actors: [], onStatus: vi.fn(), onRefresh: vi.fn(), onCombatUpdated: vi.fn() };
    const gm = renderToStaticMarkup(<CombatEnvironment combat={combat} {...props} canManage dndSeat={seat} />);
    expect(gm).toContain("Trigger · Steam jet");
    expect(gm).toContain("from round 2 · every 2 rounds");
    const player = renderToStaticMarkup(<CombatEnvironment combat={{ ...combat, turnPresentation: {} }} {...props} canManage={false} />);
    expect(player).toContain("Check line of sight.");
    expect(player).not.toContain("<button");
    expect(player).not.toContain("<form");
    const stale = renderToStaticMarkup(<EnvironmentEditor draft={environmentDraft(rule)} stale round={4} clean={false}
      update={vi.fn()} disabled={false} conflict={false} discard={vi.fn()} save={vi.fn()} />);
    expect(stale).toContain("Keep as new private draft");
    expect(stale).toMatch(/type="submit" disabled=""/);
  });

  it("starts damage without a default victim and preserves the selected type and dice or fixed amount", () => {
    const preset = { kind: "environment" as const, formula: "2d6+1", damageType: "cold" };
    expect(newDamageDraft("first", preset)).toMatchObject({ mode: "formula", formula: "2d6+1", recipients: [], damageType: "cold" });
    expect(newDamageDraft("first", { ...preset, formula: "6" })).toMatchObject({ mode: "amount", amount: "6", recipients: [], damageType: "cold" });
  });
});
