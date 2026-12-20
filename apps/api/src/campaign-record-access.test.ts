import { seedState, type ChatMessage, type DiceRoll, type Item, type JournalEntry, type Scene } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import {
  actorPayloadForUser,
  canReadChatMessage,
  canReadDiceRoll,
  canReadHandout,
  canReadJournalEntry,
  canReadSceneRecord,
  characterAudienceChange,
  handoutPayloadForUser,
  itemAudienceChange,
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

  it("checks campaign ownership and delegated reads before listing attached gear", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    const { campaignId, createdAt, updatedAt, systemId } = actor;
    const delegated = { ...actor, id: "delegated", ownerUserId: gm, permissions: { [player]: ["actor.readPrivate" as const] } };
    const outside = { ...actor, id: "outside", campaignId: "another-campaign" };
    store.state.actors.push(delegated, outside);
    const base = { campaignId, createdAt, updatedAt, systemId, type: "gear", data: {}, name: "Compass" };
    const loose = { ...base, id: "loose" };
    const attached = { ...base, id: "attached", actorId: delegated.id };
    store.state.items = [
      loose, { ...base, id: "dangling", actorId: "missing" }, attached,
      { ...base, id: "elsewhere", actorId: outside.id }, { ...base, id: "other", campaignId: outside.campaignId }
    ];
    expect(visibleItemsForUser(store, gm, campaignId)).toEqual([loose, attached]);
    expect(visibleItemsForUser(store, player, campaignId)).toEqual([loose, attached]);
    delegated.permissions[player] = [];
    expect(visibleItemsForUser(store, player, campaignId)).toEqual([loose]);
  });

  it("avoids redundant inventory refreshes for overlapping grants and denies refreshes without an eligible reader", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    actor.permissions = { [player]: ["actor.readPrivate"], outsider: ["actor.readPrivate"] };
    const { campaignId, systemId, createdAt, updatedAt } = actor;
    const item = { id: "compass", campaignId, systemId, createdAt, updatedAt, actorId: actor.id, type: "gear", name: "Compass", data: {} };
    store.state.items.push(item);
    const change = characterAudienceChange(store, actor, gm);
    actor.ownerUserId = gm;
    expect(change?.refreshFor(player)).toBe(false); // Still delegated.
    expect(change?.refreshFor(gm)).toBe(false); // Already a campaign-wide private reader.
    expect(itemAudienceChange(store, item, { ...item, name: "New name" })).toBeUndefined();
    expect(itemAudienceChange(store, item)?.refreshFor("outsider")).toBe(false);
    expect(itemAudienceChange(store, { ...item, actorId: "missing" })?.refreshFor(gm)).toBe(false);
  });

  it("requires read permission as well as an applicable journal or handout audience", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    const outside = { ...actor, id: "outside", campaignId: "another-campaign" };
    store.state.actors.push(outside);
    const journal: JournalEntry = {
      ...store.state.journals[0]!, visibility: "specific_characters", visibleToUserIds: [], visibleToActorIds: [outside.id]
    };
    const access = (userId: string) => [
      canReadJournalEntry(store, userId, journal), canReadHandout(store, userId, { ...journal, assetIds: [] })
    ];
    expect(access(gm)).toEqual([true, true]);
    expect(access(player)).toEqual([false, false]);
    journal.visibleToActorIds.push(actor.id);
    expect(access(player)).toEqual([true, true]);
    journal.visibleToActorIds.length = 0;
    journal.visibleToUserIds.push(player, "nonmember");
    expect(access(player)).toEqual([false, false]);
    journal.visibility = "specific_players";
    expect(access(player)).toEqual([true, true]);
    expect(access("nonmember")).toEqual([false, false]);
    expect(canReadHandout(store, player, {
      ...journal, assetIds: [], visibleToActorIds: undefined, visibleToUserIds: undefined
    })).toBe(false);
    journal.visibility = "gm_only";
    journal.visibleToActorIds.push(actor.id);
    expect(access(player)).toEqual([false, false]);
    journal.visibility = "public";
    expect(access("nonmember")).toEqual([false, false]);
  });

  it("keeps old audience IDs out of the current journal and handout without mutating the imported record", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    for (const visibility of ["public", "gm_only", "specific_players", "specific_characters"] as const) {
      const source = { ...store.state.journals[0]!, visibility, visibleToUserIds: [player], visibleToActorIds: [actor.id] };
      const viewer = visibility === "gm_only" ? gm : player;
      const audience = {
        visibleToUserIds: visibility === "specific_players" ? [player] : [],
        visibleToActorIds: visibility === "specific_characters" ? [actor.id] : [],
      };
      expect(journalPayloadForUser(store, viewer, source)).toMatchObject(audience);
      expect(handoutPayloadForUser(store, viewer, { ...source, assetIds: [] })).toMatchObject(audience);
      expect(source).toMatchObject({ visibleToUserIds: [player], visibleToActorIds: [actor.id] });
    }
  });

  it("invalidates character-specific lore only for the previous and next owners", () => {
    const store = fixture();
    const actor = store.state.actors[0]!;
    store.state.handouts = [];
    store.state.journals = [{ ...store.state.journals[0]!, visibility: "gm_only", visibleToActorIds: [actor.id] }];
    expect(characterAudienceChange(store, actor, gm)).toBeUndefined();
    store.state.journals[0]!.visibility = "specific_characters";
    expect(characterAudienceChange(store, actor, actor.ownerUserId)).toBeUndefined();
    const change = characterAudienceChange(store, actor, gm);
    actor.ownerUserId = gm;
    expect([player, gm, "another"].map((id) => change?.refreshFor(id))).toEqual([true, true, false]);
    expect(characterAudienceChange(store, actor)?.refreshFor(gm)).toBe(true);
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
    expect(journalPayloadForUser(store, player, child)).toMatchObject({ parentId: undefined, links: [] });
    parent.visibility = "specific_characters";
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
