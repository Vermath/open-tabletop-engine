import {
  hasPermission,
  isDndCustomLibraryItem,
  matchesInlineRoll,
  normalizeHandout,
  normalizeJournalEntry,
  type Actor,
  type ChatMessage,
  type DiceRoll,
  type EngineEvent,
  type Encounter,
  type Handout,
  type Item,
  type JournalEntityType,
  type JournalEntry,
  type PermissionName,
  type Scene
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, DND5E_LOOT_DATA_KEY, DND5E_MERCHANT_DATA_KEY, DND5E_PARTY_STASH_ITEM_TYPE,
  readDndControlledCreature
} from "@open-tabletop/system-sdk";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { seatFloors } from "./scene-levels.js";
import { projectSecretDoors } from "./secret-doors.js";
import { rulebookStamp } from "./rulebook-stamp.js";

export function canCampaign(store: StateStore, userId: string, campaignId: string, permission: PermissionName): boolean {
  return hasPermission({ userId, campaignId, permission, members: store.state.members, grants: store.state.permissionGrants });
}

export function canManageSceneSecrets(store: StateStore, userId: string, campaignId: string): boolean {
  return canCampaign(store, userId, campaignId, "scene.update") && canCampaign(store, userId, campaignId, "token.reveal");
}

export function campaignMemberUserIds(store: StateStore, campaignId: string): Set<string> {
  return new Set(store.state.members.filter((member) => member.campaignId === campaignId).map((member) => member.userId));
}

const preparationPermissions: PermissionName[] = [
  "campaign.update", "scene.create", "scene.update", "scene.delete", "scene.activate", "token.reveal", "combat.manage"
];

// Table participation alone must not expose inactive GM preparation.
export function canAccessPreparedScenes(store: StateStore, userId: string, campaignId: string): boolean {
  return preparationPermissions.some((permission) => canCampaign(store, userId, campaignId, permission));
}

export function hasDelegatedScenePermission(scene: Scene, userId: string, permission: PermissionName): boolean {
  return scene.permissions?.[userId]?.includes(permission) === true;
}

export function canScenePermission(store: StateStore, userId: string, scene: Scene, permission: PermissionName): boolean {
  if (canCampaign(store, userId, scene.campaignId, permission)) return true;
  const member = store.state.members.some((candidate) => candidate.campaignId === scene.campaignId && candidate.userId === userId);
  return member && hasDelegatedScenePermission(scene, userId, permission);
}

export function canReadSceneRecord(store: StateStore, userId: string, scene: Scene): boolean {
  if (!canScenePermission(store, userId, scene, "scene.read")) return false;
  if (canAccessPreparedScenes(store, userId, scene.campaignId) || hasDelegatedScenePermission(scene, userId, "scene.read")) return true;
  return scene.levels ? seatFloors(store.state, scene.campaignId, userId)?.has(scene.id) ?? scene.active : scene.active;
}

export function readableScenesForUser(store: StateStore, userId: string, campaignId: string): Scene[] {
  const includePrepared = canAccessPreparedScenes(store, userId, campaignId);
  const floors = includePrepared ? undefined : seatFloors(store.state, campaignId, userId);
  const scenes = store.state.scenes.filter((scene) => scene.campaignId === campaignId && canScenePermission(store, userId, scene, "scene.read") &&
    (includePrepared || (floors?.has(scene.id) ?? scene.active) || hasDelegatedScenePermission(scene, userId, "scene.read")));
  return canManageSceneSecrets(store, userId, campaignId) ? scenes : scenes.map((scene) => projectSecretDoors(scene));
}

export function campaignIdForScene(store: StateStore, sceneId: string): string | undefined {
  return store.state.scenes.find((scene) => scene.id === sceneId)?.campaignId;
}

function actorGrantsPrivateRead(actor: Pick<Actor, "ownerUserId" | "permissions"> | undefined, userId: string): boolean {
  return actor?.ownerUserId === userId || actor?.permissions[userId]?.includes("actor.readPrivate") === true;
}

export function canReadActorPrivateData(store: StateStore, userId: string, campaignId: string, actor?: Actor): boolean {
  return canCampaign(store, userId, campaignId, "actor.readPrivate") || actorGrantsPrivateRead(actor, userId);
}

export function canReadActorPrivateDataById(store: StateStore, userId: string, campaignId: string, actorId: string): boolean {
  const actor = store.state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
  return canReadActorPrivateData(store, userId, campaignId, actor);
}

export function canUpdateActorForUser(store: StateStore, userId: string, actor: Actor): boolean {
  return canCampaign(store, userId, actor.campaignId, "actor.update") || (actor.ownerUserId === userId && canCampaign(store, userId, actor.campaignId, "actor.updateOwned"));
}

export function redactedActorPayload(actor: Actor): Actor & { redacted: true } {
  return { ...actor, data: {}, permissions: {}, redacted: true };
}

export function actorPayloadForUser(store: StateStore, userId: string, actor: Actor): Actor & { redacted?: true } {
  return canReadActorPrivateData(store, userId, actor.campaignId, actor) ? actor : redactedActorPayload(actor);
}

// A transformation detaches suppressed equipment for rules resolution. The
// original sheet still owns it until the restoration snapshot is applied.
function suppressionId(item: Item): string | undefined {
  const marker = item.data?.dnd5eTransformationSuppressedBy;
  return !item.actorId && typeof marker === "string" ? marker : undefined;
}

function suppressedEquipment(actor: Actor) {
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return undefined;
  const record = readDndControlledCreature(actor);
  if (record?.kind !== "transformation" || record.status !== "active" ||
    record.campaignId !== actor.campaignId || record.linkedActorId !== actor.id) return undefined;
  const items = record.transformation?.snapshot?.items;
  return Array.isArray(items) ? { id: record.id, items } : undefined;
}

function suppressedByActor(actor: Actor, item: Item, marker: string): boolean {
  const suppression = suppressedEquipment(actor);
  return suppression?.id === marker && suppression.items.some((saved) => saved?.id === item.id && saved.actorId === actor.id);
}

function closedShop(item: Item) {
  const data = item.data[DND5E_MERCHANT_DATA_KEY];
  if (item.systemId !== DND_5E_SRD_SYSTEM_ID || !isRecord(data) || data.shop === undefined) return false;
  return !isRecord(data.shop) || data.shop.open !== true;
}

function canReadUnassignedItem(store: StateStore, userId: string, item: Item): boolean {
  if (isDndCustomLibraryItem(item) || closedShop(item)) return canCampaign(store, userId, item.campaignId, "campaign.update");
  const marker = suppressionId(item);
  if (marker === undefined) return true;
  return store.state.actors.some((actor) => actor.campaignId === item.campaignId && suppressedByActor(actor, item, marker) &&
    canReadActorPrivateData(store, userId, item.campaignId, actor));
}

// A public stash or shop can still contain private fields. Omit them from a
// copy, including on older records with incomplete or unrecognized metadata.
function sharedInventoryItem(item: Item, userId: string, canManage: boolean): Item {
  if (canManage || item.systemId !== DND_5E_SRD_SYSTEM_ID) return item;
  let data = item.data;
  const merchant = data[DND5E_MERCHANT_DATA_KEY];
  if (isRecord(merchant) && (Object.hasOwn(merchant, "currency") || Object.hasOwn(merchant, "shop"))) {
    const { currency: _cash, shop, ...publicMerchant } = merchant;
    if (isRecord(shop)) {
      // Shoppers see the range. Keep the rate and DC private to the GM.
      const { open, openingId, discountPercent, maxDiscountPercent, allowSales } = shop;
      publicMerchant.shop = { open, openingId, discountPercent, maxDiscountPercent, allowSales };
    }
    data = { ...data, [DND5E_MERCHANT_DATA_KEY]: publicMerchant };
  }
  const loot = data[DND5E_LOOT_DATA_KEY];
  if (isRecord(loot) && Object.hasOwn(loot, "claimedByUserId") && loot.claimedByUserId !== userId) {
    const { claimedByUserId: _claimant, ...publicLoot } = loot;
    data = { ...data, [DND5E_LOOT_DATA_KEY]: publicLoot };
  }
  return data === item.data ? item : { ...item, data };
}

export function visibleItemsForUser(store: StateStore, userId: string, campaignId: string): Item[] {
  // Resolve each parent once. Keep dangling and cross-campaign attachments
  // out of listings even for callers with campaign-wide private access.
  const allActors = canCampaign(store, userId, campaignId, "actor.readPrivate");
  const visibleActors = new Map<string, boolean>();
  const visibleSuppression = new Map<string, string>();
  for (const actor of store.state.actors) {
    if (actor.campaignId === campaignId && !visibleActors.has(actor.id)) {
      const visible = allActors || actorGrantsPrivateRead(actor, userId);
      visibleActors.set(actor.id, visible);
      const suppression = visible && suppressedEquipment(actor);
      if (suppression) {
        for (const saved of suppression.items) {
          if (saved?.actorId === actor.id) visibleSuppression.set(saved.id, suppression.id);
        }
      }
    }
  }
  const canManage = canCampaign(store, userId, campaignId, "campaign.update");
  const result: Item[] = [];
  for (const item of store.state.items) {
    if (item.campaignId !== campaignId || (item.actorId && !visibleActors.get(item.actorId))) continue;
    // A whole book can be hundreds of entries. The Compendium and the builder
    // fetch them when they open, so they never travel with every snapshot.
    if (item.actorId === undefined && rulebookStamp(item.data)) continue;
    if (!canManage && (isDndCustomLibraryItem(item) || closedShop(item))) continue;
    const marker = suppressionId(item);
    if (marker !== undefined && visibleSuppression.get(item.id) !== marker) continue;
    result.push(sharedInventoryItem(item, userId, canManage));
  }
  return result;
}

/** Match the listing's parent check for one current item without building the whole inventory. */
function canListItem(store: StateStore, userId: string, item: Item): boolean {
  if (!item.actorId) return canReadUnassignedItem(store, userId, item);
  const actor = store.state.actors.find((entry) => entry.id === item.actorId && entry.campaignId === item.campaignId);
  return Boolean(actor && canReadActorPrivateData(store, userId, item.campaignId, actor));
}

export function listedItemForUser(store: StateStore, userId: string, item: Item): Item | undefined {
  if (!canListItem(store, userId, item)) return undefined;
  return sharedInventoryItem(item, userId, canCampaign(store, userId, item.campaignId, "campaign.update"));
}

/** Capture the old parent before an in-place move. Both losing and gaining
 * readers need to reconcile links. Deletion and split stacks have no event
 * carrying the updated source row, so refresh everyone who could read it. */
export function itemAudienceChange(store: StateStore, item: Item, next?: Item) {
  if (next && item.actorId === next.actorId && suppressionId(item) === suppressionId(next) &&
      isDndCustomLibraryItem(item) === isDndCustomLibraryItem(next) && closedShop(item) === closedShop(next)) return;
  const before = { ...item };
  return {
    refreshFor: (reader: string) => canCampaign(store, reader, before.campaignId, "actor.read") &&
      canListItem(store, reader, before) !== Boolean(next && canListItem(store, reader, next)),
  };
}

export function inventoryEventForUser(store: StateStore, userId: string, event: EngineEvent): EngineEvent | undefined {
  if (!canCampaign(store, userId, event.campaignId, "actor.read")) return undefined;
  const id = event.targetId ?? (isRecord(event.payload) ? event.payload.id : undefined);
  const current = store.state.items.find((candidate) => candidate.id === id && candidate.campaignId === event.campaignId);
  const payload = current && listedItemForUser(store, userId, current);
  if (!payload) return undefined;
  // A claim also advances its stash revision. The envelope on either event
  // must not identify a claimant whose user ID was removed from the item.
  const claimRelated = payload.systemId === DND_5E_SRD_SYSTEM_ID &&
    (payload.type === DND5E_PARTY_STASH_ITEM_TYPE || isRecord(payload.data[DND5E_LOOT_DATA_KEY]) ||
      isRecord(payload.data[DND5E_MERCHANT_DATA_KEY]));
  if (claimRelated && event.actorUserId !== userId && !canCampaign(store, userId, event.campaignId, "campaign.update")) {
    const { actorUserId: _actor, ...anonymous } = event;
    return { ...anonymous, payload };
  }
  return { ...event, payload };
}

export function canReadItemPrivateData(store: StateStore, userId: string, campaignId: string, item: Item): boolean {
  if (item.campaignId !== campaignId) return false;
  return item.actorId ? canReadActorPrivateDataById(store, userId, campaignId, item.actorId) : canReadUnassignedItem(store, userId, item);
}

export function canReadItemPrivateDataById(store: StateStore, userId: string, campaignId: string, itemId: string): boolean {
  const item = store.state.items.find((candidate) => candidate.id === itemId && candidate.campaignId === campaignId);
  return Boolean(item && canReadItemPrivateData(store, userId, campaignId, item));
}

export function itemPayloadForUser(store: StateStore, userId: string, item: Item, actorIds: Array<string | undefined> = [item.actorId]): Item & { redacted?: true } {
  const hiddenActor = actorIds.filter((actorId): actorId is string => typeof actorId === "string").some((actorId) => !canReadActorPrivateDataById(store, userId, item.campaignId, actorId));
  if (!hiddenActor && canReadUnassignedItem(store, userId, item)) {
    return sharedInventoryItem(item, userId, canCampaign(store, userId, item.campaignId, "campaign.update"));
  }
  return redactedItemPayload(item);
}

export function redactedItemPayload(item: Item): Item & { redacted: true } {
  return { ...item, name: "Redacted item", type: "redacted", data: {}, redacted: true };
}

export function canReadEncounter(store: StateStore, userId: string, encounter: Encounter): boolean {
  if (!canCampaign(store, userId, encounter.campaignId, "campaign.read")) return false;
  return canAccessPreparedScenes(store, userId, encounter.campaignId) || store.state.combats.some((combat) => combat.campaignId === encounter.campaignId && combat.active && combat.encounterId === encounter.id);
}

export function visibleEncountersForUser(store: StateStore, userId: string, campaignId: string) {
  const encounters = store.state.encounters.filter((encounter) => encounter.campaignId === campaignId);
  if (canAccessPreparedScenes(store, userId, campaignId)) return encounters;
  const activeIds = new Set(store.state.combats
    .filter((combat) => combat.campaignId === campaignId && combat.active)
    .map((combat) => combat.encounterId));
  return encounters.filter((encounter) => activeIds.has(encounter.id))
    .map((encounter) => encounterPayloadForUser(store, userId, encounter));
}

export function encounterPayloadForUser(store: StateStore, userId: string, encounter: Encounter): Encounter & { redacted?: true } {
  if (canAccessPreparedScenes(store, userId, encounter.campaignId)) return encounter;
  const { difficulty: _difficulty, partyActorIds: _partyActorIds, threats: _threats, ...visible } = encounter;
  return { ...visible, summary: "", tokenIds: [], redacted: true };
}

type Audience = Pick<JournalEntry, "campaignId" | "visibility" | "visibleToUserIds" | "visibleToActorIds">;

/** Older imports can carry IDs from a previous audience. Keep those out of
 * current views without rewriting the source record or its history. */
function activeAudience<T extends Audience>(record: T): T {
  return {
    ...record,
    visibleToUserIds: record.visibility === "specific_players" ? record.visibleToUserIds : [],
    visibleToActorIds: record.visibility === "specific_characters" ? record.visibleToActorIds : [],
  };
}

/** Calculate before changing ownership or detaching references. Both seats
 * need a fresh projection, including the one that can no longer read it. */
export function characterAudienceChange(store: StateStore, actor: Actor, nextOwner?: string, nextPermissions = actor.permissions) {
  const previousOwner = actor.ownerUserId;
  if (previousOwner === nextOwner && actor.permissions === nextPermissions) return;
  const targetsActor = (entry: JournalEntry | Handout) => entry.campaignId === actor.campaignId
    && entry.visibility === "specific_characters" && entry.visibleToActorIds?.includes(actor.id);
  const lore = previousOwner !== nextOwner && (store.state.journals.some(targetsActor) || store.state.handouts.some(targetsActor));
  const inventory = store.state.items.some((item) => {
    if (item.campaignId !== actor.campaignId) return false;
    if (item.actorId === actor.id) return true;
    const marker = suppressionId(item);
    return marker !== undefined && suppressedByActor(actor, item, marker);
  });
  if (!lore && !inventory) return;
  const before = { ownerUserId: previousOwner, permissions: actor.permissions };
  const after = { ownerUserId: nextOwner, permissions: nextPermissions };
  return { refreshFor: (reader: string) => {
    if (lore && (reader === previousOwner || reader === nextOwner)) return true;
    return inventory && actorGrantsPrivateRead(before, reader) !== actorGrantsPrivateRead(after, reader)
      && canCampaign(store, reader, actor.campaignId, "actor.read") && !canCampaign(store, reader, actor.campaignId, "actor.readPrivate");
  } };
}

function sharedWithReader(store: StateStore, userId: string, audience: Audience): boolean {
  if (audience.visibility === "public") return true;
  if (audience.visibility === "specific_players") return audience.visibleToUserIds.includes(userId);
  if (audience.visibility !== "specific_characters" || !audience.visibleToActorIds.length) return false;
  const recipients = new Set(audience.visibleToActorIds);
  return store.state.actors.some((actor) =>
    actor.campaignId === audience.campaignId && actor.ownerUserId === userId && recipients.has(actor.id)
  );
}

export function canReadHandout(store: StateStore, userId: string, rawHandout: Handout): boolean {
  const handout = normalizeHandout(rawHandout);
  return canCampaign(store, userId, handout.campaignId, "handout.read") &&
    (sharedWithReader(store, userId, handout) || canCampaign(store, userId, handout.campaignId, "handout.readSecret"));
}

/** Other seats' opens are private to handout managers. Use after the audience check. */
export function handoutPayloadForUser(store: StateStore, userId: string, entry: Handout) {
  const handout = activeAudience(normalizeHandout(entry));
  if (handout.readByUserIds.length) {
    const report = canCampaign(store, userId, entry.campaignId, "handout.update");
    handout.readByUserIds = handout.readByUserIds.filter((reader) =>
      reader === userId || (report && canReadHandout(store, reader, handout)));
  }
  return handout;
}

export function canReadJournalEntry(store: StateStore, userId: string, journal: JournalEntry): boolean {
  return canCampaign(store, userId, journal.campaignId, "journal.read") &&
    (sharedWithReader(store, userId, journal) || canCampaign(store, userId, journal.campaignId, "journal.readSecret"));
}

export function journalLinkTargetVisibleToUser(store: StateStore, userId: string, campaignId: string, targetType: JournalEntityType, targetId: string): boolean {
  if (targetType === "journal") {
    const journal = store.state.journals.find((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
    return Boolean(journal && canReadJournalEntry(store, userId, journal));
  }
  if (targetType === "handout") {
    const handout = store.state.handouts.find((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
    return Boolean(handout && canReadHandout(store, userId, handout));
  }
  if (targetType === "encounter") {
    const encounter = store.state.encounters.find((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
    return Boolean(encounter && canReadEncounter(store, userId, encounter));
  }
  if (targetType === "actor") {
    return canCampaign(store, userId, campaignId, "actor.read") && store.state.actors.some((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
  }
  if (targetType === "scene") {
    const scene = store.state.scenes.find((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
    return Boolean(scene && canReadSceneRecord(store, userId, scene));
  }
  if (!canCampaign(store, userId, campaignId, "actor.read")) return false;
  const item = store.state.items.find((candidate) => candidate.id === targetId && candidate.campaignId === campaignId);
  return Boolean(item && listedItemForUser(store, userId, item));
}

/** Read-scoped, reader-specific projection. Build it once per campaign list
 * or snapshot and never retain it across permission or audience changes. */
export function visibleCampaignJournals(store: StateStore, userId: string, campaignId: string): JournalEntry[] {
  const visible: JournalEntry[] = [];
  const firstTargetVisible = new Map<string, boolean>();
  const visibleParents = new Set<string>();
  for (const journal of store.state.journals) {
    if (journal.campaignId !== campaignId) continue;
    const readable = canReadJournalEntry(store, userId, journal);
    // Preserve find() for link targets and some() for parents, even on
    // legacy imports with a duplicate ID.
    if (!firstTargetVisible.has(journal.id)) firstTargetVisible.set(journal.id, readable);
    if (!readable) continue;
    visibleParents.add(journal.id);
    visible.push(journal);
  }
  const index = { visibleParents, firstTargetVisible, canReviewCanon: canCampaign(store, userId, campaignId, "campaign.update") };
  return visible.map(entry => projectJournal(store, userId, entry, index));
}

export function journalPayloadForUser(store: StateStore, userId: string, rawJournal: JournalEntry): JournalEntry {
  return projectJournal(store, userId, rawJournal);
}

function projectJournal(
  store: StateStore, userId: string, rawJournal: JournalEntry,
  index?: { visibleParents: Set<string>; firstTargetVisible: Map<string, boolean>; canReviewCanon: boolean },
): JournalEntry {
  const journal = activeAudience(normalizeJournalEntry({ ...rawJournal, revisions: undefined }));
  const parentVisible = !journal.parentId || (index ? index.visibleParents.has(journal.parentId)
    : store.state.journals.some(parent => parent.id === journal.parentId && parent.campaignId === journal.campaignId && canReadJournalEntry(store, userId, parent)));
  const canReviewCanon = index?.canReviewCanon ?? canCampaign(store, userId, journal.campaignId, "campaign.update");
  const links = (journal.links ?? []).filter(link => index && link.targetType === "journal"
    ? index.firstTargetVisible.get(link.targetId)
    : journalLinkTargetVisibleToUser(store, userId, journal.campaignId, link.targetType, link.targetId));
  return {
    ...journal, parentId: parentVisible ? journal.parentId : undefined, links, revisions: undefined,
    canonReviewedBy: canReviewCanon ? journal.canonReviewedBy : undefined,
    canonReviewedAt: canReviewCanon ? journal.canonReviewedAt : undefined,
    canonReviewNote: canReviewCanon ? journal.canonReviewNote : undefined,
  };
}

// Keep the permission checks local to one synchronous read. A long session
// can contain thousands of messages with the same three campaign grants.
function chatAccess(store: StateStore, userId: string, campaignId: string) {
  let moderator: boolean | undefined;
  let gmReader: boolean | undefined;
  const canModerate = () => moderator ??= canCampaign(store, userId, campaignId, "chat.moderate");
  const canReadGm = () => gmReader ??= canModerate() || canCampaign(store, userId, campaignId, "journal.readSecret") || canCampaign(store, userId, campaignId, "ai.readGmMemory");

  function message(entry: ChatMessage): boolean {
    if (entry.visibility === "public" || entry.userId === userId) return true;
    return entry.visibility === "whisper" ? entry.recipientUserIds.includes(userId) || canModerate() : canReadGm();
  }

  function roll(entry: DiceRoll, linked?: ChatMessage): boolean {
    if (entry.requiresChatModeration && !canModerate()) return false;
    if (linked && (linked.campaignId !== campaignId || !message(linked))) return false;
    if (entry.visibility === "public") return true;
    if (entry.visibility === "whisper") {
      return entry.userId === userId || canModerate() || Boolean(linked?.visibility === "whisper" && linked.recipientUserIds.includes(userId));
    }
    // The author can replay the inline total already shown in their GM note.
    return Boolean(linked && entry.userId === userId && matchesInlineRoll(linked, entry)) || canReadGm();
  }

  // Live commands allow only one link. Older imports can have several. Every
  // linked message must allow this viewer, independent of the stored order.
  function storedRoll(entry: DiceRoll, links: ChatMessage[] | undefined): boolean {
    return links?.length ? links.every((link) => roll(entry, link)) : roll(entry);
  }
  return { message, roll, storedRoll };
}

export function canReadChatMessage(store: StateStore, userId: string, message: ChatMessage): boolean {
  return chatAccess(store, userId, message.campaignId).message(message);
}

export function canReadDiceRoll(store: StateStore, userId: string, roll: DiceRoll, linkedMessage?: ChatMessage): boolean {
  return chatAccess(store, userId, roll.campaignId).roll(roll, linkedMessage);
}

export function linkedRollMessages(store: StateStore, roll: DiceRoll): ChatMessage[] {
  return store.state.chat.filter((message) => message.campaignId === roll.campaignId && message.rollId === roll.id);
}

export function canReadStoredDiceRoll(store: StateStore, userId: string, roll: DiceRoll): boolean {
  return chatAccess(store, userId, roll.campaignId).storedRoll(roll, linkedRollMessages(store, roll));
}

export function inconsistentRollLinks(roll: DiceRoll, links: ChatMessage[]): boolean {
  return Boolean(roll.requiresChatModeration || links.length > 1 || links.some((link) =>
    link.visibility !== roll.visibility ||
    (link.visibility === "whisper" && link.userId !== roll.userId && !link.recipientUserIds.includes(roll.userId))));
}

export function canReadStoredChatMessage(store: StateStore, userId: string, message: ChatMessage): boolean {
  const access = chatAccess(store, userId, message.campaignId);
  if (!access.message(message)) return false;
  if (!message.rollId) return true;
  const roll = store.state.rolls.find((row) => row.id === message.rollId && row.campaignId === message.campaignId);
  if (!roll) return true;
  const links = linkedRollMessages(store, roll);
  return !inconsistentRollLinks(roll, links) || access.storedRoll(roll, links);
}

/** Scope to authorized campaigns first. Preserve chronological source order across workspaces. */
export function visibleChatHistory(store: StateStore, userId: string, campaignIds: string | ReadonlySet<string>) {
  const readers = new Map<string, { access: ReturnType<typeof chatAccess>; links: Map<string, ChatMessage[]> }>();
  for (const id of typeof campaignIds === "string" ? [campaignIds] : campaignIds) {
    readers.set(id, { access: chatAccess(store, userId, id), links: new Map() });
  }
  const chat: ChatMessage[] = [];
  for (const message of store.state.chat) {
    const reader = readers.get(message.campaignId);
    if (!reader) continue;
    if (reader.access.message(message)) chat.push(message);
    if (!message.rollId) continue;
    const linked = reader.links.get(message.rollId);
    if (linked) linked.push(message);
    else reader.links.set(message.rollId, [message]);
  }
  const suppressed = new Set<ChatMessage>();
  const rolls: DiceRoll[] = [];
  for (const roll of store.state.rolls) {
    const reader = readers.get(roll.campaignId);
    if (!reader) continue;
    const linked = reader.links.get(roll.id);
    if (reader.access.storedRoll(roll, linked)) {
      // Chat pages and roll pages can be truncated independently. Preserve the
      // restriction for authorized readers without changing the stored result.
      const restricted = roll.visibility !== "whisper" && linked?.some(link =>
        link.visibility !== "public" && link.visibility !== roll.visibility);
      rolls.push(restricted ? { ...roll, hasPrivateChatLink: true } : roll);
      continue;
    }
    // Conflicting links can also carry the total in their public chat text.
    if (linked && inconsistentRollLinks(roll, linked)) for (const message of linked) suppressed.add(message);
  }
  return { chat: suppressed.size ? chat.filter((message) => !suppressed.has(message)) : chat, rolls };
}

export function actorItems(store: StateStore, actor: Actor): Item[] {
  return store.state.items.filter((item) => item.actorId === actor.id && item.campaignId === actor.campaignId);
}
