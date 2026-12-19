import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "./api.js";
import { blankCanvasDemoCampaignId as campaignId, blankCanvasDemoUserId as userId, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { applyHistoryChange, historyChange } from "./realtime-history.js";
import { recapRolls } from "./session-recap-sources.js";

const at = "2026-07-15T16:00:00.000Z";
const author = { campaignId, userId, createdAt: at, updatedAt: at };

function message(index: number): ChatMessage {
  return { ...author, id: `message-${index}`, body: `Message ${index}`, type: "plain", visibility: "public", recipientUserIds: [] };
}

function roll(index: number): DiceRoll {
  return { ...author, id: `roll-${index}`, formula: "1d6", total: 3, terms: [{ type: "die", sides: 6, results: [3] }], visibility: "public" };
}

function snapshot(chat: ChatMessage[], rolls: DiceRoll[]): Snapshot {
  const counts = (total: number) => ({ total, returned: total, truncated: false });
  const history = { limit: 200, collections: { chat: counts(chat.length), rolls: counts(rolls.length) } };
  return { ...createBlankCanvasDemoSnapshot(at), chat, rolls, history };
}

function receive(table: Snapshot, type: string, payload: ChatMessage | DiceRoll) {
  const change = historyChange({ type, payload: { ...payload } }, campaignId);
  expect(change).toBeDefined();
  return applyHistoryChange(table, change!);
}

describe("live history retention and visibility", () => {
  it("keeps a roll out of public recaps when its private link leaves the newest 200 messages", () => {
    const chat = Array.from({ length: 200 }, (_, index) => message(index));
    chat[0] = { ...message(0), type: "whisper", visibility: "whisper", recipientUserIds: ["player"], rollId: roll(0).id };
    chat[1] = { ...message(1), type: "roll", rollId: roll(1).id };
    const before = snapshot(chat, [roll(0), roll(1)]);
    expect(recapRolls(before, "public")).toEqual([roll(1)]);

    const after = receive(before, "chat.message.created", message(200));
    expect(after.chat).toEqual([...chat.slice(1), message(200)]);
    expect(after.history?.collections.chat).toEqual({ total: 201, returned: 200, truncated: true });
    expect(after.rolls).toEqual([roll(0), roll(1)]);
    expect(recapRolls(after, "public")).toEqual([roll(1)]);
    expect(before.history?.collections.chat?.truncated).toBe(false);
  });

  it("trims the 201st roll independently and counts a duplicate delivery only once", () => {
    const rolls = Array.from({ length: 200 }, (_, index) => roll(index));
    const before = snapshot([message(1)], rolls);
    const after = receive(before, "dice.roll.created", roll(200));
    const duplicate = receive(after, "dice.roll.created", roll(200));
    expect(duplicate.rolls).toEqual([...rolls.slice(1), roll(200)]);
    expect(duplicate.history?.collections.rolls).toEqual({ total: 201, returned: 200, truncated: true });
    expect(duplicate.history?.collections.chat).toEqual({ total: 1, returned: 1, truncated: false });
  });

  it("edits a visible row in place and never pulls an older edit into the live window", () => {
    const table = snapshot([message(1), message(2)], []);
    const duplicate = receive(table, "chat.message.created", message(1));
    const edited = { ...message(1), body: "Corrected" };
    const updated = receive(duplicate, "chat.message.updated", edited);
    const missing = historyChange({ type: "chat.message.updated", payload: { ...message(0) } }, campaignId);
    expect(missing).toMatchObject({ kind: "message", edit: true });
    const after = applyHistoryChange(updated, missing!);
    expect(after.chat).toEqual([edited, message(2)]);
    expect(after.history?.collections.chat).toEqual({ total: 2, returned: 2, truncated: false });
  });

  it.each([true, false])("hides a linked roll on deletion even if its message has been trimmed (visible %s)", visible => {
    const linked = { ...message(1), rollId: roll(1).id };
    const table = snapshot(visible ? [linked, message(2)] : [message(2)], [roll(1), roll(2)]);
    const deleted = historyChange({ type: "chat.message.deleted", targetId: linked.id, payload: { rollId: linked.rollId } }, campaignId);
    expect(deleted).toEqual({ kind: "delete", id: linked.id, rollId: linked.rollId });
    const after = applyHistoryChange(table, deleted!);
    expect(after.chat).toEqual([message(2)]);
    expect(after.rolls).toEqual([roll(2)]);
  });

  it("leaves redacted and other-campaign records out of the history reducer", () => {
    expect(historyChange({ type: "chat.message.created", payload: { ...message(1), redacted: true } }, campaignId)).toBeUndefined();
    expect(historyChange({ type: "dice.roll.created", payload: { ...roll(1) } }, "other")).toBeUndefined();
    expect(historyChange({ type: "chat.message.deleted", targetId: "id", payload: { campaignId: "other" } }, campaignId)).toBeUndefined();
  });
});
