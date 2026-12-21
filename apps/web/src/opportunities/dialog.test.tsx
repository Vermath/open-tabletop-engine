import type { OpportunityCommand, OpportunityOption, OpportunityReceipt } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../api.js";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { useRulesReviewCommand } from "../use-rules-review-command.js";
import { OpportunityOutcome } from "./dialog.js";

const roll = {
  action: "roll", id: "proposed", expectedUpdatedAt: "2026-12-20T14:15:16Z", mode: "normal", option: 0,
} as const;
const receipt: OpportunityReceipt = { id: roll.id, status: "rolled" };

function review() {
  const seat = createBlankCanvasDemoSnapshot().members[0]!;
  const refresh = vi.fn(async () => undefined);
  const saved = vi.fn();
  const onUndo = vi.fn();
  let command!: ReturnType<typeof useRulesReviewCommand<OpportunityCommand, OpportunityReceipt>>;
  function Harness() {
    command = useRulesReviewCommand<OpportunityCommand, OpportunityReceipt>({ seat, refresh, onUndo }, "opportunity-attacks", saved);
    return null;
  }
  renderToStaticMarkup(<Harness />);
  return { seat, send: command.send, saved, onUndo, refresh };
}

afterEach(() => vi.restoreAllMocks());

it("retries only an identical review with the same key, and refreshes a stale review without applying it", async () => {
  const { seat, saved, send, refresh } = review();
  const post = vi.spyOn(api, "apiPost")
    .mockRejectedValueOnce(new TypeError("Connection lost"))
    .mockRejectedValueOnce(new TypeError("Still offline"))
    .mockRejectedValueOnce(new api.ApiError("Check the scene", 409, {}, ""))
    .mockResolvedValueOnce(receipt);
  await send(roll);
  await send(roll);
  expect(refresh).not.toHaveBeenCalled();
  await send({ ...roll, mode: "disadvantage" });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
  await send({ ...roll, mode: "disadvantage", expectedUpdatedAt: "2026-12-20T14:21:00Z" });
  const [original, retry, changed, revised] = post.mock.calls.map(call => call[2]!.idempotencyKey);
  expect(original).toMatch(/^opportunity-attacks:/);
  expect(retry).toBe(original);
  expect(changed).not.toBe(original);
  expect(revised).not.toBe(changed);
  expect(post).toHaveBeenNthCalledWith(1, "/api/v1/campaigns/" + seat.campaignId + "/opportunity-attacks",
    { ...roll, expectedUserId: seat.userId }, expect.any(Object));
  expect(saved).toHaveBeenCalledExactlyOnceWith(receipt);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("ignores repeat clicks and never surfaces a late spend or its undo in another session", async () => {
  const { send, saved, onUndo, refresh } = review();
  const epoch = vi.spyOn(api, "getSessionTransportEpoch").mockReturnValue(1);
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({ id: roll.id, status: "applied", undo: { mutationId: "spent" } });
  const apply = { id: roll.id, action: "apply", expectedUpdatedAt: roll.expectedUpdatedAt } as const;
  const accepted = vi.fn();
  const first = send(apply, accepted);
  const second = send(apply, accepted);
  epoch.mockReturnValue(2);
  await Promise.all([first, second]);
  expect(post).toHaveBeenCalledTimes(1);
  expect(accepted).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  expect(onUndo).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it("makes a reviewed knockout, automatic loss of concentration and the cost of a miss explicit", () => {
  const option: OpportunityOption = { tokenId: "watch", name: "Watcher", weapon: "Glaive",
    player: false, step: 2, reach: 10, formula: "1d20+4", damage: "1d10+2", damageType: "slashing" };
  const attack = { option: 0, mode: "normal" as const, formula: option.formula, ac: 15 };
  const hit = renderToStaticMarkup(<OpportunityOutcome option={option} result={{
    ...attack, total: 24, natural: 20, outcome: "critical-hit", damageFormula: "2d10+2", raw: 14, greatWeaponBonus: 2,
    damage: 8, absorbed: 1, hpAfter: 0, lifeState: "unconscious", concentration: { passed: false },
  }} />);
  expect(hit).toContain("Critical hit · 24 vs AC 15");
  expect(hit).toContain("rolled 14 + 2 from Great Weapon Fighting");
  expect(hit).toContain("8 slashing");
  expect(hit).toContain("1 absorbed by temporary HP · 0 HP remaining.");
  expect(hit).toContain("Stop here. The mover would be unconscious.");
  expect(hit).toContain("Concentration lost.");
  const miss = renderToStaticMarkup(<OpportunityOutcome option={option} result={{
    ...attack, total: 5, natural: 1, outcome: "miss",
  }} />);
  expect(miss).toContain("Applying spends one Reaction even on a miss.");
  expect(miss).not.toContain("HP remaining");
});
