import type { PartyRest, PartyRestParticipant } from "@open-tabletop/api-contracts";
import { seedState, type Actor } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import PartyRestPanel from "./party-rest-panel.js";
import { firstRest, partyRestStatus, partyRestTable, restTarget, restUnavailable, validRestDraft } from "./party-rest-state.js";
import { localDraftKeyForSeat } from "./table-seat.js";

const hero = seedState().actors.find(row => row.id === "act_valen")!;
const { ownerUserId, campaignId, createdAt, updatedAt } = hero;
const seat: CampaignMemberInfo = {
  id: "seat", createdAt, updatedAt, campaignId, userId: ownerUserId!, user: { id: ownerUserId!, displayName: "Player" },
  role: "player", active: true, permissions: ["campaign.read", "actor.read", "actor.updateOwned", "dice.roll"],
};
const gm: CampaignMemberInfo = {
  ...seat, id: "seat-gm", role: "gm", user: { id: "gm", displayName: "GM" }, userId: "gm",
  permissions: ["campaign.read", "actor.read", "actor.readPrivate", "actor.update", "combat.manage", "dice.roll"],
};
const fighter: Actor = { ...hero, data: { ...hero.data, hp: { current: 8, max: 26 } } };
const secret: Actor = { ...fighter, id: "secret", name: "Do not disclose", ownerUserId: gm.userId };
const invited: PartyRestParticipant = {
  ...restTarget(fighter), updatedAt, canChoose: true,
  pools: [{ className: "Fighter", size: "d10", current: 2, max: 2 }, { className: "Wizard", size: "d6", current: 1, max: 1 }],
};
const plan: PartyRest = {
  id: "campfire", updatedAt, phase: "inviting", restType: "short",
  participants: [invited, { ...invited, ...restTarget(secret) }],
};
const onRefresh = vi.fn(async () => {});
const table = (current: CampaignMemberInfo, partyRest?: PartyRest, actors = [fighter, secret]) =>
  partyRestTable({ partyRest, actors }, current, onRefresh);
const render = (current: CampaignMemberInfo, rest?: PartyRest, paused = false) =>
  renderToStaticMarkup(<PartyRestPanel table={table(current, rest)!} paused={paused} />);

afterEach(() => vi.unstubAllGlobals());

it("only shows matching active invitations to actual owners, including ordered multiclass Hit Dice", () => {
  expect(table(seat)).toBeUndefined();
  expect(table({ ...seat, active: false }, plan)).toBeUndefined();
  expect(table({ ...seat, role: "observer" }, plan)).toBeUndefined();
  expect(table({ ...seat, campaignId: "gone" }, plan)).toBeUndefined();
  expect(table({ ...seat, userId: gm.userId }, plan)).toBeUndefined();
  expect(table({ ...seat, permissions: ["actor.read", "campaign.read"] }, plan)).toBeUndefined();
  expect(table(seat, { ...plan, phase: "review" })).toBeUndefined();
  expect(table(seat, { ...plan, participants: [{ ...invited, stale: true }] })).toBeUndefined();
  expect(table(seat, plan, [{ ...fighter, updatedAt: "later" }])).toBeUndefined();
  expect(table(seat, plan, [{ ...fighter, ownerUserId: gm.userId, permissions: { [seat.userId]: ["actor.readPrivate"] } }])).toBeUndefined();
  expect(partyRestStatus(table(seat, plan))?.text).toBe("Rest?");
  const owned = render(seat, plan);
  expect(owned).toContain("Add Fighter Hit Die d10");
  expect(owned).toContain("Add Wizard Hit Die d6");
  expect(owned).not.toMatch(/Do not disclose|Cancel rest|Review short rest|Invite owners/);
  expect(render({ ...seat, permissions: seat.permissions.filter(value => value !== "dice.roll") }, plan)).not.toContain("Add Wizard");
  const replied = { ...plan, participants: [{ ...invited, choice: { hitDice: [{ className: "Wizard" }, { className: "Fighter" }] } }] };
  expect(render(seat, replied)).toContain("Wizard → Fighter");
  expect(partyRestStatus(table(seat, replied))).toBeUndefined();
  expect(onRefresh).not.toHaveBeenCalled();
});

it("requires a live manager and rejects stale reviews without publishing private summaries", () => {
  expect(table({ ...gm, permissions: gm.permissions.filter(value => value !== "actor.update") }, plan)).toBeUndefined();
  const review: PartyRest = { ...plan, phase: "review", participants: [{
    ...restTarget(fighter), updatedAt,
    recovery: { hp: { before: 8, after: 15, max: 26 }, spent: [{ className: "Wizard", roll: 5, modifier: 2, size: "d6", healed: 7 }],
      changes: [{ pool: "Second wind", before: 0, after: 1 }], effects: ["Rage ended"] },
  }] };
  expect(partyRestStatus(table(gm, review))?.text).toBe("Review rest");
  const output = render(gm, review);
  expect(output).toContain("HP 8 → 15 / 26");
  expect(output).toContain("Wizard d6 · rolled 5 + 2 · healed 7 HP");
  expect(output).toContain("Second wind · 0 → 1");
  expect(output).toContain("Rage ended");
  expect(output).not.toMatch(/disabled=""[^>]*>Complete short rest/);
  expect(render(gm, review, true)).toMatch(/disabled=""[^>]*>Complete short rest/);
  const stale = render(gm, { ...review, participants: [{ ...review.participants[0]!, stale: true }] });
  expect(stale).toContain("Sheet, owner or linked combat changed");
  expect(stale).not.toContain("Rage ended");
  expect(stale).toMatch(/disabled=""[^>]*>Complete short rest/);
  for (const data of [{ hp: { current: 0 } }, { lifeState: "dead" }, { lifeState: "Defeated" }, { conditions: [{ id: "dead" }] }]) {
    expect(restUnavailable({ ...fighter, data: { ...fighter.data, ...data } })).toBeTruthy();
  }
});

it("restores only the current GM seat's roster and asks before using a changed sheet", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  const key = localDraftKeyForSeat("party-rest", gm)!;
  const draft = { restType: "long", revision: firstRest, targets: [restTarget(fighter)] };
  writeLocalDraft(key, draft);
  expect(render(gm)).toContain("1 selected");
  expect(render(gm)).toContain("Review long rest");
  expect(render({ ...gm, id: "new-seat" })).toContain("0 selected");
  expect(render({ ...gm, role: "assistant_gm" })).toContain("0 selected");
  const stale = render(gm, { ...plan, phase: "cancelled", participants: [] });
  expect(stale).toContain("Use current roster");
  expect(stale).toMatch(/disabled=""[^>]*>Review long rest/);
  expect(validRestDraft(draft)).toBe(true);
  expect(validRestDraft({ ...draft, choice: { hitDice: [] } })).toBe(false);
  expect(validRestDraft({ ...draft, targets: [...draft.targets, ...draft.targets] })).toBe(false);
  expect(validRestDraft({ ...draft, targets: [invited] })).toBe(false);
  expect(values.size).toBe(1);
  expect(onRefresh).not.toHaveBeenCalled();
});
