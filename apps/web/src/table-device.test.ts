import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { describe, expect, it } from "vitest";
import { validDeckDraft } from "./card-deck-editor.js";
import { validMacroDraft } from "./dice-macro-state.js";
import { validTableDraft } from "./rollable-table-editor.js";
import { plainDraft, storedDiceTray, tableControlsKey, tableDraftKey, validChatDraft, validDiceTray, validRecentDice } from "./table-device.js";
import { activeTableSeat, devicePreferenceKeyForSeat, localDraftKeyForSeat, seatStorageScope } from "./table-seat.js";

const timestamp = "2026-03-09T11:10:10.000Z";
const member: CampaignMemberInfo = {
  campaignId: "c", id: "seat", userId: "p", role: "gm", active: true, createdAt: timestamp, updatedAt: timestamp,
  user: { id: "p", displayName: "Pier", email: "p@example.test" }, permissions: ["chat.read", "chat.write", "dice.roll", "campaign.update"],
};

describe("this seat's drafts", () => {
  it("checks active membership, campaign, role, epoch, seat generation and permission before restoring anything", () => {
    const snapshot = { session: { user: member.user }, members: [member],
      membershipScope: { userId: "p", campaignId: "c", sessionEpoch: 7 } } as unknown as Snapshot;
    expect(activeTableSeat(snapshot, "c", "p", 7)).toBe(member);
    expect(activeTableSeat(snapshot, "c", "p", 8)).toBeUndefined();
    expect(activeTableSeat({ ...snapshot, membershipScope: undefined }, "c", "p", 7)).toBeUndefined();
    expect(activeTableSeat({ ...snapshot, members: [{ ...member, userId: "q" }] }, "c", "p", 7)).toBeUndefined();
    expect(seatStorageScope(member)).toEqual(["c", "p", "seat", "gm", timestamp]);
    expect(devicePreferenceKeyForSeat("dice-formulas", member)).toContain("otte:preference:dice-formulas:");
    expect(devicePreferenceKeyForSeat("dice-formulas", { ...member, active: false })).toBeUndefined();
    expect(devicePreferenceKeyForSeat("dice-formulas", { ...member, userId: "q" })).toBeUndefined();
    const controls = tableControlsKey(member);
    expect(controls).toContain("otte:preference:chat-controls:");
    expect(tableControlsKey({ ...member, active: false })).toBeUndefined();
    expect(tableControlsKey({ ...member, permissions: ["campaign.update"] })).toBeUndefined();
    expect(tableControlsKey({ ...member, permissions: ["chat.read", "chat.write", "dice.roll"] })).not.toBe(controls);
    expect(tableControlsKey({ ...member, createdAt: "new" })).not.toBe(controls);
    for (const kind of ["chat", "deck", "table", "macro", "dice"] as const) {
      const key = tableDraftKey(kind, member);
      expect(key).toBe(localDraftKeyForSeat(kind, member));
      expect(key).toContain("otte:draft:" + kind);
      expect(key).not.toContain("example.test");
      expect(tableDraftKey(kind)).toBeUndefined();
      expect(tableDraftKey(kind, { ...member, active: false })).toBeUndefined();
      expect(tableDraftKey(kind, { ...member, permissions: [] })).toBeUndefined();
      expect(tableDraftKey(kind, { ...member, createdAt: "later" })).not.toBe(key);
      expect(tableDraftKey(kind, { ...member, role: "player" })).not.toBe(key);
      expect(tableDraftKey(kind, { ...member, id: "new" })).not.toBe(key);
      expect(tableDraftKey(kind, { ...member, campaignId: "other" })).not.toBe(key);
    }
  });

  it("rejects commands, quoted replies, other seats, invalid drafts and unexpected payload fields", () => {
    const plain = { campaignId: "c", currentUserId: "p", command: "Open a door", replyId: "" };
    expect(plainDraft(plain)).toEqual(plain);
    expect(validChatDraft(plain, "c", "p")).toBe(true);
    expect(validChatDraft(plain, "c", "q")).toBe(false);
    for (const command of ["/w Al secret", " /gm hidden", "text\n/gr 1d20", "/me watches", "/macro hello", "/r d6", " "]) {
      expect(plainDraft({ ...plain, command })).toBeUndefined();
    }
    expect(validChatDraft({ ...plain, command: "a".repeat(20_000) }, "c", "p")).toBe(true);
    expect(validChatDraft({ ...plain, command: "a".repeat(20_001) }, "c", "p")).toBe(false);
    for (const value of [null, 5, [], { ...plain, memoryOnly: true }, { ...plain, hidden: "Secret" }, { ...plain, replyId: "message" }]) {
      expect(validChatDraft(value, "c", "p")).toBe(false);
    }
  });

  it("keeps numeric dice and audience together, strips commands and avoids unknown fields", () => {
    const tray = { formula: "5d10>=8+2dF", visibility: "gm_only" as const };
    expect(storedDiceTray(tray)).toEqual(tray);
    expect(validDiceTray(tray)).toBe(true);
    expect(validDiceTray({ ...tray, visibility: "whisper" })).toBe(false);
    expect(validDiceTray({ ...tray, privateInput: true })).toBe(false);
    for (const formula of ["/w Quill secret", "/gmroll d20", "d6+@level", "@ask.force", "3d0", "1d6+"]) {
      expect(validDiceTray({ ...tray, formula })).toBe(false);
      expect(storedDiceTray({ ...tray, formula })).toEqual({ visibility: "gm_only", formula: "" });
      expect(validRecentDice(["1d8", formula])).toBe(false);
    }
    expect(validRecentDice(["2d10>=7", "4dF+1"])).toBe(true);
    expect(validRecentDice(["4df", "4dF"])).toBe(false);
    expect(validRecentDice(Array.from({ length: 13 }, (_, index) => index + 1 + "d6"))).toBe(false);
  });

  it("allows incomplete editable fields but rejects hands, extra data and unsupported values", () => {
    const cards = [{ name: "", symbol: "star", copies: 0 }];
    const deck = { name: "", visibility: "gm_only", allowPlayerDraw: false, back: "slate", contents: { kind: "custom", cards } };
    expect(validDeckDraft(deck)).toBe(true);
    expect(validDeckDraft({ ...deck, hand: [] })).toBe(false);
    expect(validDeckDraft({ ...deck, contents: { kind: "standard", jokers: true, cards } })).toBe(false);
    expect(validDeckDraft({ ...deck, contents: { kind: "custom", cards: [{ ...cards[0], symbol: "unknown" }] } })).toBe(false);
    const table = { name: "", visibility: "gm_only", category: "loot", entries: [{ text: "", weight: 0 }] };
    expect(validTableDraft(table)).toBe(true);
    expect(validTableDraft({ ...table, entries: [] })).toBe(false);
    expect(validTableDraft({ ...table, entries: [{ text: "Gold", weight: 2, notes: "private" }] })).toBe(false);
    const macro = { name: "", scope: "campaign", formula: "{@ask.dice}d10>=", visibility: "gm_only" };
    expect(validMacroDraft(macro, true)).toBe(true);
    expect(validMacroDraft(macro, false)).toBe(false);
    expect(validMacroDraft({ ...macro, scope: "device" }, false)).toBe(true);
    expect(validMacroDraft({ ...macro, formula: "/w Quill secret" }, true)).toBe(false);
    expect(validMacroDraft({ ...macro, inputs: [] }, true)).toBe(false);
  });
});
