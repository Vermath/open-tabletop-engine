import type { Actor, CampaignMember, ChatMessage, ChatSpeaker, DiceRoll, Item, PermissionGrant, PermissionName, UserRole } from "./types.js";

/** In addition to scene creation, a private room key needs the same grants
 * as editing GM map pins and creating and reading their journal target. */
export const roomKeyPermissions = [
  "scene.update", "campaign.update", "token.reveal", "journal.create", "journal.read", "journal.readSecret",
] as const satisfies readonly PermissionName[];

const rolePermissions: Record<UserRole, PermissionName[]> = {
  owner: [
    "campaign.read",
    "campaign.update",
    "campaign.delete",
    "world.read",
    "world.create",
    "world.update",
    "world.delete",
    "scene.read",
    "scene.create",
    "scene.update",
    "scene.delete",
    "scene.activate",
    "token.read",
    "token.create",
    "token.update",
    "token.move",
    "token.delete",
    "token.reveal",
    "actor.read",
    "actor.create",
    "actor.update",
    "actor.delete",
    "actor.readPrivate",
    "actor.updateOwned",
    "journal.read",
    "journal.readSecret",
    "journal.create",
    "journal.update",
    "journal.delete",
    "handout.read",
    "handout.readSecret",
    "handout.create",
    "handout.update",
    "handout.delete",
    "chat.read",
    "chat.write",
    "chat.moderate",
    "combat.manage",
    "plugin.install",
    "plugin.configure",
    "dice.roll",
    "ai.use",
    "ai.readPublicMemory",
    "ai.readGmMemory",
    "ai.proposeChanges",
    "ai.applyChanges"
  ],
  gm: [
    "campaign.read",
    "campaign.update",
    "world.read",
    "world.create",
    "world.update",
    "world.delete",
    "scene.read",
    "scene.create",
    "scene.update",
    "scene.delete",
    "scene.activate",
    "token.read",
    "token.create",
    "token.update",
    "token.move",
    "token.delete",
    "token.reveal",
    "actor.read",
    "actor.create",
    "actor.update",
    "actor.delete",
    "actor.readPrivate",
    "actor.updateOwned",
    "journal.read",
    "journal.readSecret",
    "journal.create",
    "journal.update",
    "journal.delete",
    "handout.read",
    "handout.readSecret",
    "handout.create",
    "handout.update",
    "handout.delete",
    "chat.read",
    "chat.write",
    "chat.moderate",
    "combat.manage",
    "plugin.install",
    "plugin.configure",
    "dice.roll",
    "ai.use",
    "ai.readPublicMemory",
    "ai.readGmMemory",
    "ai.proposeChanges",
    "ai.applyChanges"
  ],
  assistant_gm: [
    "campaign.read",
    "world.read",
    "world.create",
    "world.update",
    "scene.read",
    "scene.create",
    "scene.update",
    "token.read",
    "token.create",
    "token.update",
    "token.move",
    "actor.read",
    "actor.create",
    "actor.update",
    "actor.readPrivate",
    "journal.read",
    "journal.readSecret",
    "journal.create",
    "journal.update",
    "handout.read",
    "handout.readSecret",
    "handout.create",
    "handout.update",
    "chat.read",
    "chat.write",
    "combat.manage",
    "dice.roll",
    "ai.use",
    "ai.readPublicMemory",
    "ai.readGmMemory",
    "ai.proposeChanges"
  ],
  player: [
    "campaign.read",
    "world.read",
    "scene.read",
    "token.read",
    "token.move",
    "actor.read",
    "actor.updateOwned",
    "journal.read",
    "handout.read",
    "chat.read",
    "chat.write",
    "dice.roll",
    "ai.readPublicMemory"
  ],
  observer: ["campaign.read", "world.read", "scene.read", "token.read", "actor.read", "journal.read", "handout.read", "chat.read"],
  plugin: [],
  ai_assistant: []
};

export function permissionsForRole(role: UserRole): PermissionName[] {
  return [...rolePermissions[role]];
}

/** The builder's campaign originals are preparation records. A granted copy
 * keeps its compendiumId even if later moved to shared equipment. */
export function isDndCustomLibraryItem(item: Item): boolean {
  if (item.systemId !== "dnd-5e-srd" || item.actorId || item.data.compendiumId) return false;
  if (item.type === "dnd-monster-template") return item.data.dndMonsterTemplate === true && item.data.schemaVersion === "1.0.0";
  const source = item.data.compendiumProvenance;
  return item.data.builderSchemaVersion === "1.0.0" && item.data.customContentKind === item.type &&
    !!source && typeof source === "object" && "sourceKind" in source && source.sourceKind === "user";
}

type ReplyParent = Pick<ChatMessage, "userId" | "recipientUserIds" | "visibility">;

export function isChatSpeaker(value: unknown): value is ChatSpeaker {
  const ref = value as ChatSpeaker;
  return typeof ref?.actorId === "string" && Boolean(ref.actorId.trim()) && Object.keys(ref).length === 2 &&
    typeof ref.expectedActorUpdatedAt === "string" && Number.isFinite(Date.parse(ref.expectedActorUpdatedAt));
}

/** A byline must stay on one line and cannot reorder the actual sender's name. */
export function validSpeakerName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 120 && value.trim() === value &&
    !/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value);
}

/** In addition to actor read and update permission, speaking requires direct
 * ownership or a GM acting for an unassigned character. */
export function chatSpeakerName(member: CampaignMember, actor: Actor): string | undefined {
  if (actor.campaignId !== member.campaignId || !validSpeakerName(actor.name)) return;
  if (actor.ownerUserId === member.userId && ["player", "owner", "gm", "assistant_gm"].includes(member.role)) return actor.name;
  if (!actor.ownerUserId && ["owner", "gm", "assistant_gm"].includes(member.role)) return actor.name;
}

/** An invitation is an inert reference, never an expression or a saved character selection. */
export function isMacroInvite(value: unknown): value is NonNullable<ChatMessage["macroInvite"]> {
  const ref = value as ChatMessage["macroInvite"];
  return typeof ref?.macroId === "string" && Boolean(ref.macroId.trim()) && Object.keys(ref).length === 2 &&
    typeof ref.expectedMacroUpdatedAt === "string" && Number.isFinite(Date.parse(ref.expectedMacroUpdatedAt));
}

export function isMacroPrompt(text: string) {
  return typeof text === "string" && text.trim().length > 0 && text.length <= 240 && !/^\s*\//m.test(text) && !text.includes("[[");
}

export function validMacroInvitation(message: ChatMessage) {
  return isMacroInvite(message.macroInvite) && isMacroPrompt(message.body) && message.type === "plain" &&
    message.visibility === "public" && Array.isArray(message.recipientUserIds) && !message.recipientUserIds.length &&
    !message.replyToMessageId && !message.rollId && message.inlineRollAt === undefined &&
    !message.sceneId && !message.cardDeckId && !message.rollableTableId && !message.speakerName;
}

/** An inline result may grant its author replay access only for the exact
 * roll they sent. A message containing bracketed prose is always just text. */
export function matchesInlineRoll(message: ChatMessage, roll: DiceRoll): message is ChatMessage & { inlineRollAt: number } {
  const at = message.inlineRollAt;
  return at !== undefined && Number.isInteger(at) && at >= 0 && message.rollId === roll.id &&
    message.campaignId === roll.campaignId && message.visibility === roll.visibility &&
    message.userId === roll.userId && Number.isSafeInteger(roll.total) && message.body.startsWith(String(roll.total), at);
}

export function chatReplyParticipants(parent: ReplyParent) {
  const participants = new Set(parent.visibility === "whisper" ? parent.recipientUserIds : []);
  return participants.add(parent.userId);
}

/** Reply audiences can narrow. The caller checks access to the parent and
 * active membership for each recipient. Moderators retain normal read access. */
export function allowsChatReply(
  parent: ReplyParent,
  visibility: ChatMessage["visibility"],
  recipientUserIds: readonly string[],
): boolean {
  if (parent.visibility === "public") return true;
  if (visibility === "gm_only") return parent.visibility === "gm_only";
  if (visibility !== "whisper" || !recipientUserIds.length) return false;
  const original = chatReplyParticipants(parent);
  return recipientUserIds.every((id) => original.has(id));
}

export function hasPermission(input: {
  userId: string;
  campaignId: string;
  permission: PermissionName;
  members: CampaignMember[];
  grants: PermissionGrant[];
  now?: Date;
}): boolean {
  const member = input.members.find((item) => item.userId === input.userId && item.campaignId === input.campaignId);
  // Grants are additive. A role allowance cannot be revoked by a grant.
  if (member && rolePermissions[member.role].includes(input.permission)) return true;
  const now = input.now ?? new Date();
  return input.grants.some((grant) => {
    if (grant.campaignId !== input.campaignId) return false;
    if (grant.expiresAt) {
      const expiresAt = Date.parse(grant.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) return false;
    }
    if (grant.subjectType === "user" && grant.subjectId === input.userId) return grant.permissions.includes(input.permission);
    if (member && grant.subjectType === "role" && grant.subjectId === member.role) return grant.permissions.includes(input.permission);
    return false;
  });
}

export function assertPermission(input: Parameters<typeof hasPermission>[0]): void {
  if (!hasPermission(input)) {
    throw new Error(`Missing permission: ${input.permission}`);
  }
}
