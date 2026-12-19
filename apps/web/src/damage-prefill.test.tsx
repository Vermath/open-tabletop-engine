import type { Actor, ChatMessage, DiceRoll } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DiceRollVerification } from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { editableDamageActor, publicDamageRoll, verifiedDamageTotal, type HpReduction } from "./damage-prefill.js";
import { TypedDamageCard } from "./typed-damage-card.js";
import { damageCatalog, newDamageDraft, planDamage } from "./typed-damage-plan.js";
import { activeDamageRoll, useRollDamage } from "./use-roll-damage.js";

const stamp = { createdAt: "a", updatedAt: "b" };
const actor: Actor = {
  ...stamp, id: "vale", campaignId: "table", systemId: "dnd-5e-srd", type: "character", ownerUserId: "player",
  name: "Vale", permissions: {}, data: { hp: { current: 12, max: 20 } }
};
const roll: DiceRoll = {
  ...stamp, id: "roll-9", campaignId: "table", userId: "gm", formula: "1d6+5", terms: [], total: 9, visibility: "public",
  fairness: { algorithm: "xmur3-mulberry32", serverSeed: "seed", serverSeedHash: "hash" }
};
const message: ChatMessage = {
  ...stamp, id: "message-9", campaignId: "table", userId: "gm", body: "99 fire damage", visibility: "public",
  recipientUserIds: [], type: "roll", rollId: roll.id
};
const verified: DiceRollVerification = {
  rollId: roll.id, formula: roll.formula, expected: { total: 9 }, recomputed: { total: 9 }, verified: true
};
const selection = {
  scope: "table-user-scene-epoch", anchor: actor.id, messageId: message.id, messageRevision: message.updatedAt,
  rollId: roll.id, rollRevision: roll.updatedAt, authorId: roll.userId, formula: roll.formula, total: 9
};

describe("using a recorded public roll for reviewed damage", () => {
  it("accepts only a revealed, unlinked and replayable positive integer from the same public message", () => {
    const available = (chat: Partial<ChatMessage> = {}, record: Partial<DiceRoll> = {}, concealed = false) =>
      publicDamageRoll("table", { ...message, ...chat }, { ...roll, ...record }, concealed);
    expect(available()).toBe(true);
    expect(available({}, { requiresChatModeration: true })).toBe(false);
    expect(available({}, { hasPrivateChatLink: true })).toBe(false);
    expect(available({}, {}, true)).toBe(false);
    for (const patch of [
      { visibility: "whisper" }, { visibility: "gm_only" }, { userId: "another" }, { campaignId: "elsewhere" },
      { recipientUserIds: ["player"] }, { type: "plain" }, { rollId: "another" }, { sceneId: "elsewhere" },
      { cardDeckId: "deck" }, { rollableTableId: "table" }
    ] satisfies Partial<ChatMessage>[]) expect(available(patch)).toBe(false);
    for (const patch of [
      { visibility: "whisper" }, { visibility: "gm_only" }, { actorId: actor.id }, { fairness: undefined },
      { campaignId: "another" }, { heroicInspiration: { kind: "original", actorId: actor.id, rerollRollId: "next" } }
    ] satisfies Partial<DiceRoll>[]) expect(available({}, patch)).toBe(false);
    for (const total of [0, -1, 1.5, Infinity, NaN, 2 ** 53]) expect(available({}, { total })).toBe(false);
  });

  it("requires a matching server replay, copies no message text and keeps source fields out of the damage request", () => {
    for (const patch of [
      { verified: false }, { rollId: "elsewhere" }, { formula: "2d6" }, { expected: { total: 99 } },
      { recomputed: { total: 8 } }, { recomputed: undefined }
    ]) expect(verifiedDamageTotal(roll, { ...verified, ...patch })).toBeUndefined();
    const source = verifiedDamageTotal(roll, verified)!;
    expect(source).toEqual({ kind: "roll", amount: 9, formula: "1d6+5", rollId: roll.id });
    const draft = newDamageDraft(actor.id, source);
    expect(draft).toMatchObject({ recipients: [], damageType: "", amount: "9", mode: "amount" });
    const catalog = damageCatalog(actor, []);
    expect(planDamage(draft, catalog)).toBe("Choose at least one character.");
    draft.recipients = [actor.id];
    expect(planDamage(draft, catalog)).toBe("Choose a damage type.");
    draft.rulings = { [actor.id]: "half" };
    draft.damageType = "cold";
    expect(planDamage(draft, catalog)).toEqual({
      actorId: actor.id, skipped: [], request: {
        operation: "typed-damage", prepare: true, damageType: "cold", amount: 9, targetActorIds: [],
        targetDamages: [{ actorId: actor.id, amount: 4 }]
      }
    });
    const html = renderToStaticMarkup(<TypedDamageCard campaignId="table" actor={actor} actors={[actor]}
      canApply prefill={source} onApplied={vi.fn()} />);
    expect(html).toContain("Recipients · 0");
    expect(html).toContain("Choose type");
    expect(html).toContain('readOnly=""');
    expect(html).not.toContain("Server roll formula");
    expect(html).not.toContain(message.body);
  });

  it("invalidates the dialog if the source is removed, hidden, replaced or viewed outside the original scope", () => {
    const live = { chat: [message], rolls: [roll] };
    const current = (snapshot = live, scope = selection.scope, hidden: string[] = []) =>
      activeDamageRoll(selection, scope, snapshot, new Set(hidden), "table");
    expect(current()).toEqual(roll);
    expect(current(live, "other-scene")).toBeUndefined();
    expect(current(live, selection.scope, [roll.id])).toBeUndefined();
    expect(current({ ...live, chat: [] })).toBeUndefined();
    expect(current({ ...live, rolls: [] })).toBeUndefined();
    expect(current({ ...live, rolls: [{ ...roll, requiresChatModeration: true }] })).toBeUndefined();
    expect(current({ ...live, chat: [{ ...message, visibility: "gm_only" }] })).toBeUndefined();
    expect(current({ ...live, chat: [{ ...message, updatedAt: "new" }] })).toBeUndefined();
    for (const patch of [{ updatedAt: "new" }, { formula: "1d4" }, { total: 7 }, { actorId: actor.id }]) {
      expect(current({ ...live, rolls: [{ ...roll, ...patch }] })).toBeUndefined();
    }
  });

  it("limits eligible sheets to current grants and never exposes a shortcut in previews or to a different account", () => {
    const redacted = { ...actor, redacted: true };
    const gm = ["actor.update", "actor.readPrivate"] as const;
    expect(editableDamageActor(actor, "table", "player", ["actor.updateOwned"])).toBe(true);
    expect(editableDamageActor(actor, "table", "other", ["actor.updateOwned"])).toBe(false);
    expect(editableDamageActor(actor, "table", "other", ["actor.update"])).toBe(false);
    expect(editableDamageActor(redacted, "table", "gm", gm)).toBe(false);
    expect(editableDamageActor(actor, "elsewhere", "gm", gm)).toBe(false);
    expect(editableDamageActor({ ...actor, systemId: "generic" }, "table", "gm", gm)).toBe(false);
    const snapshot = createBlankCanvasDemoSnapshot();
    const member = snapshot.members[0]!;
    member.permissions = ["actor.read", "actor.updateOwned", "chat.read"];
    const own = { ...actor, ownerUserId: member.userId, campaignId: member.campaignId };
    snapshot.actors = [own];
    const canOpen = (enabled = true, currentUserId = member.userId) => {
      let offered = false;
      function Probe() {
        const result = useRollDamage({ enabled, snapshot, campaignId: member.campaignId, currentUserId, sessionTransportEpoch: 1,
          tokens: [], concealedRollIds: new Set(), onApplied: vi.fn(), onEndConcentration: vi.fn() });
        offered = Boolean(result.open);
        return result.dialog ?? null;
      }
      renderToStaticMarkup(<Probe />);
      return offered;
    };
    expect(canOpen()).toBe(true);
    expect(canOpen(false)).toBe(false);
    expect(canOpen(true, "other")).toBe(false);
    snapshot.actors = [{ ...own, ownerUserId: "someone" }];
    expect(canOpen()).toBe(false);
    member.permissions.push("actor.update", "actor.readPrivate");
    expect(canOpen()).toBe(true);
    member.active = false;
    expect(canOpen()).toBe(false);
  });
});

describe("HP reduction drafts", () => {
  it("starts with the difference before defenses, requests a type and flags a changed HP baseline", () => {
    const source: HpReduction = { kind: "hp", from: 12, amount: 7, viewerId: "player", revision: 1 };
    expect(newDamageDraft(actor.id, source)).toMatchObject({ recipients: [actor.id], amount: "7", damageType: "" });
    function render(current: number) {
      return renderToStaticMarkup(<TypedDamageCard campaignId="table" actor={{ ...actor, data: { hp: { current, max: 20 } } }}
        actors={[actor]} canApply prefill={source} onApplied={vi.fn()} onDiscardPrefill={vi.fn()} />);
    }
    const card = render(12);
    expect(card).toContain("HP 12 → 5");
    expect(card).toContain("Started with 7 damage");
    expect(card).toContain("Discard HP edit");
    expect(card).toContain("Choose a damage type.");
    expect(render(11)).toContain("HP changed.");
  });
});
