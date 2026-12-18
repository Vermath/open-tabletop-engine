import {
  hasPermission,
  normalizeHandout,
  normalizeJournalEntry,
  type Actor,
  type ChatMessage,
  type DiceRoll,
  type Encounter,
  type Handout,
  type Item,
  type JournalEntityType,
  type JournalEntry,
  type PermissionName,
  type Scene
} from "@open-tabletop/core";
import type { StateStore } from "./store.js";
import { seatFloors } from "./scene-levels.js";

export function canCampaign(store: StateStore, userId: string, campaignId: string, permission: PermissionName): boolean {
  return hasPermission({ userId, campaignId, permission, members: store.state.members, grants: store.state.permissionGrants });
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
  return store.state.scenes.filter((scene) => scene.campaignId === campaignId && canScenePermission(store, userId, scene, "scene.read") &&
    (includePrepared || (floors?.has(scene.id) ?? scene.active) || hasDelegatedScenePermission(scene, userId, "scene.read")));
}

export function campaignIdForScene(store: StateStore, sceneId: string): string | undefined {
  return store.state.scenes.find((scene) => scene.id === sceneId)?.campaignId;
}

function actorGrantsPrivateRead(actor: Actor | undefined, userId: string): boolean {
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

export function visibleItemsForUser(store: StateStore, userId: string, campaignId: string): Item[] {
  // Resolve each parent once. Keep dangling and cross-campaign attachments
  // out of listings even for callers with campaign-wide private access.
  const allActors = canCampaign(store, userId, campaignId, "actor.readPrivate");
  const visibleActors = new Map<string, boolean>();
  for (const actor of store.state.actors) {
    if (actor.campaignId === campaignId && !visibleActors.has(actor.id)) {
      visibleActors.set(actor.id, allActors || actorGrantsPrivateRead(actor, userId));
    }
  }
  return store.state.items.filter((item) =>
    item.campaignId === campaignId && (!item.actorId || visibleActors.get(item.actorId) === true)
  );
}

export function canReadItemPrivateData(store: StateStore, userId: string, campaignId: string, item: Item): boolean {
  return item.campaignId === campaignId && (!item.actorId || canReadActorPrivateDataById(store, userId, campaignId, item.actorId));
}

export function canReadItemPrivateDataById(store: StateStore, userId: string, campaignId: string, itemId: string): boolean {
  const item = store.state.items.find((candidate) => candidate.id === itemId && candidate.campaignId === campaignId);
  return Boolean(item && canReadItemPrivateData(store, userId, campaignId, item));
}

export function itemPayloadForUser(store: StateStore, userId: string, item: Item, actorIds: Array<string | undefined> = [item.actorId]): Item & { redacted?: true } {
  const hiddenActor = actorIds.filter((actorId): actorId is string => typeof actorId === "string").some((actorId) => !canReadActorPrivateDataById(store, userId, item.campaignId, actorId));
  if (!hiddenActor) return item;
  return { ...item, name: "Redacted item", type: "redacted", data: {}, redacted: true };
}

export function canReadEncounter(store: StateStore, userId: string, encounter: Encounter): boolean {
  if (!canCampaign(store, userId, encounter.campaignId, "campaign.read")) return false;
  return canAccessPreparedScenes(store, userId, encounter.campaignId) || store.state.combats.some((combat) => combat.campaignId === encounter.campaignId && combat.active && combat.encounterId === encounter.id);
}

export function encounterPayloadForUser(store: StateStore, userId: string, encounter: Encounter): Encounter & { redacted?: true } {
  if (canAccessPreparedScenes(store, userId, encounter.campaignId)) return encounter;
  const { difficulty: _difficulty, partyActorIds: _partyActorIds, threats: _threats, ...visible } = encounter;
  return { ...visible, summary: "", tokenIds: [], redacted: true };
}

type Audience = Pick<JournalEntry, "campaignId" | "visibility" | "visibleToUserIds" | "visibleToActorIds">;

function sharedWithReader(store: StateStore, userId: string, audience: Audience): boolean {
  if (audience.visibility === "public" || audience.visibleToUserIds.includes(userId)) return true;
  if (!audience.visibleToActorIds.length) return false;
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
  return canCampaign(store, userId, campaignId, "actor.read") && visibleItemsForUser(store, userId, campaignId).some((candidate) => candidate.id === targetId);
}

export function journalPayloadForUser(store: StateStore, userId: string, rawJournal: JournalEntry): JournalEntry {
  const journal = normalizeJournalEntry(rawJournal);
  const parentVisible = !journal.parentId || store.state.journals.some((parent) => parent.id === journal.parentId && parent.campaignId === journal.campaignId && canReadJournalEntry(store, userId, parent));
  const canReviewCanon = canCampaign(store, userId, journal.campaignId, "campaign.update");
  return { ...journal, parentId: parentVisible ? journal.parentId : undefined, links: (journal.links ?? []).filter((link) => journalLinkTargetVisibleToUser(store, userId, journal.campaignId, link.targetType, link.targetId)), revisions: undefined, canonReviewedBy: canReviewCanon ? journal.canonReviewedBy : undefined, canonReviewedAt: canReviewCanon ? journal.canonReviewedAt : undefined, canonReviewNote: canReviewCanon ? journal.canonReviewNote : undefined };
}

export function canReadChatMessage(store: StateStore, userId: string, message: ChatMessage): boolean {
  if (message.visibility === "public") return true;
  if (message.visibility === "whisper") {
    return message.userId === userId || message.recipientUserIds.includes(userId) || canCampaign(store, userId, message.campaignId, "chat.moderate");
  }
  return message.userId === userId || canCampaign(store, userId, message.campaignId, "chat.moderate") || canCampaign(store, userId, message.campaignId, "journal.readSecret") || canCampaign(store, userId, message.campaignId, "ai.readGmMemory");
}

export function canReadDiceRoll(store: StateStore, userId: string, roll: DiceRoll, linkedMessage?: ChatMessage): boolean {
  const canModerate = canCampaign(store, userId, roll.campaignId, "chat.moderate");
  const linkedMessageVisible = linkedMessage ? canReadChatMessage(store, userId, linkedMessage) : true;
  if (!linkedMessageVisible) return false;
  if (roll.visibility === "public") return true;
  if (roll.visibility === "whisper") {
    return roll.userId === userId || canModerate || Boolean(linkedMessage && linkedMessage.visibility === "whisper" && linkedMessage.recipientUserIds.includes(userId));
  }
  return canModerate || canCampaign(store, userId, roll.campaignId, "journal.readSecret") || canCampaign(store, userId, roll.campaignId, "ai.readGmMemory");
}

export function actorItems(store: StateStore, actor: Actor): Item[] {
  return store.state.items.filter((item) => item.actorId === actor.id && item.campaignId === actor.campaignId);
}
