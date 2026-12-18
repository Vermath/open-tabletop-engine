import { seedState, type ChatMessage, type DiceRoll, type Item, type JournalEntry, type Scene } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import {
  actorPayloadForUser,
  canReadChatMessage,
  canReadDiceRoll,
  canReadJournalEntry,
  canReadSceneRecord,
  itemPayloadForUser,
  journalPayloadForUser,
  readableScenesForUser,
  visibleItemsForUser
} from "./campaign-record-access.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";

function fixture() {
  const state = seedState();
  const active = state.scenes[0]!;
  const prepared: Scene = { ...active, id: "later", active: false };
  state.scenes.push(prepared);
  return { state, save: vi.fn(), replace: vi.fn(), active, prepared };
}

describe("campaign record visibility", () => {
  it("agrees on active, prepared and delegated scenes in direct and list reads", () => {
    const store = fixture();
    const { active, prepared } = store;
    expect(canReadSceneRecord(store, player, active)).toBe(true);
    expect(canReadSceneRecord(store, player, prepared)).toBe(false);
    expect(readableScenesForUser(store, player, active.campaignId)).toEqual([active]);
    expect(readableScenesForUser(store, gm, active.campaignId)).toEqual([active, prepared]);

    prepared.permissions = { [player]: ["scene.read"], stranger: ["scene.read"] };
    expect(canReadSceneRecord(store, player, prepared)).toBe(true);
    expect(readableScenesForUser(store, player, active.campaignId)).toEqual([active, prepared]);
    expect(canReadSceneRecord(store, "stranger", prepared)).toBe(false);
  });

  it("keeps the previous owner private during item transfers", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    const other = { ...actor, id: "gm-only", ownerUserId: gm };
    store.state.actors.push(other);
    const { campaignId, createdAt, updatedAt, systemId } = actor;
    const item: Item = {
      id: "one", actorId: actor.id, campaignId, createdAt, updatedAt, systemId,
      name: "Ruby", type: "gem", data: { value: 10 }
    };
    store.state.items.push(item, { ...item, id: "other", actorId: other.id });
    expect(visibleItemsForUser(store, player, campaignId)).toEqual([item]);
    expect(actorPayloadForUser(store, player, actor)).toBe(actor);
    expect(actorPayloadForUser(store, player, other)).toMatchObject({ redacted: true, data: {}, permissions: {} });
    expect(itemPayloadForUser(store, player, item)).toBe(item);
    expect(itemPayloadForUser(store, player, item, [other.id, actor.id])).toMatchObject({
      name: "Redacted item", redacted: true, data: {}
    });
  });

  it("hides journal parentage, references and GM review notes independently", () => {
    const store = fixture();
    const parent = store.state.journals[0]!;
    const child: JournalEntry = {
      ...parent, id: "public", visibility: "public", parentId: parent.id, canonReviewNote: "GM only",
      links: [{ id: "a", targetId: parent.id, targetType: "journal" }]
    };
    expect(canReadJournalEntry(store, player, parent)).toBe(false);
    expect(journalPayloadForUser(store, player, child)).toMatchObject({
      parentId: undefined, links: [], canonReviewNote: undefined
    });
    expect(journalPayloadForUser(store, gm, child)).toMatchObject({
      parentId: parent.id, links: child.links, canonReviewNote: child.canonReviewNote
    });
    parent.visibleToActorIds.push(store.state.actors[0]!.id);
    expect(journalPayloadForUser(store, player, child)).toMatchObject({
      parentId: parent.id, links: child.links, canonReviewNote: undefined
    });
  });

  it("respects whisper recipients even when an attached roll is public", () => {
    const store = fixture();
    const { campaignId, createdAt, updatedAt } = store.active;
    const message: ChatMessage = {
      campaignId, createdAt, updatedAt, userId: gm, id: "message", type: "roll", body: "Perception",
      visibility: "whisper", recipientUserIds: [], rollId: "roll"
    };
    const roll: DiceRoll = {
      campaignId, createdAt, updatedAt, userId: gm, id: "roll", formula: "1d20", total: 10, terms: [], visibility: "public"
    };
    expect(canReadChatMessage(store, player, message)).toBe(false);
    expect(canReadDiceRoll(store, player, roll, message)).toBe(false);
    message.recipientUserIds.push(player);
    expect(canReadChatMessage(store, player, message)).toBe(true);
    expect(canReadDiceRoll(store, player, roll, message)).toBe(true);
    expect(canReadDiceRoll(store, player, { ...roll, visibility: "gm_only" }, message)).toBe(false);
  });
});
