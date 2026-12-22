import {
  type Campaign, type CampaignInvite, type CampaignMember, createTimestamped, type EngineState, type OrganizationMember,
  type OrganizationMemberRole, type OrganizationWorkspace, type PermissionGrant, type PermissionName, type User, type UserRole,
} from "@open-tabletop/core";
import { randomBytes } from "node:crypto";
import { hashSessionToken, positiveInteger } from "./app-values.js";
import { canCampaign } from "./campaign-record-access.js";
import { activePlayerPlan } from "./character-plan-routes.js";
import {
  ensureOrganizationOwnerMember, isServerAdminUser, memberSessionInfo, organizationWorkspaceRecordForRequest,
} from "./request-access.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { normalizeNonEmptyString } from "./route-input.js";
import type { StateStore } from "./store.js";
import { normalizeEmail } from "./user-profile.js";

type CampaignPermissionTemplateId = "standard" | "player_authoring" | "ai_assisted" | "assistant_ops";

export interface OrganizationWorkspaceDefaultsBody {
  name?: unknown;
  defaultSystemId?: unknown;
  defaultCampaignVisibility?: unknown;
  defaultPermissionTemplate?: unknown;
  defaultInviteRole?: unknown;
  defaultSceneName?: unknown;
  defaultSceneFolder?: unknown;
  defaultSceneWidth?: unknown;
  defaultSceneHeight?: unknown;
  defaultSceneGridSize?: unknown;
  onboardingTitle?: unknown;
  onboardingBody?: unknown;
  expectedUpdatedAt?: unknown;
}

export type OrganizationCreateBody = OrganizationWorkspaceDefaultsBody;

interface CampaignPermissionTemplate {
  id: CampaignPermissionTemplateId;
  grants: Array<{ role: UserRole; permissions: PermissionName[] }>;
}

const DEFAULT_WORKSPACE_SCENE_WIDTH = 1200;

const DEFAULT_WORKSPACE_SCENE_HEIGHT = 800;

const DEFAULT_WORKSPACE_GRID_SIZE = 50;

const campaignPermissionTemplates: Record<CampaignPermissionTemplateId, CampaignPermissionTemplate> = { standard: { id: "standard", grants: [] }, player_authoring: { id: "player_authoring", grants: [{ role: "player", permissions: ["actor.create", "journal.create", "token.create"] }] }, ai_assisted: { id: "ai_assisted", grants: [{ role: "player", permissions: ["ai.use", "ai.proposeChanges"] }] }, assistant_ops: { id: "assistant_ops", grants: [{ role: "assistant_gm", permissions: ["chat.moderate", "plugin.install", "plugin.configure"] }] } };

export interface OrganizationMemberCreateBody {
  userId?: unknown;
  email?: unknown;
  role?: unknown;
  expectedOrganizationUpdatedAt?: unknown;
}

export interface OrganizationMemberUpdateBody {
  role?: unknown;
  expectedUpdatedAt?: unknown;
}

export interface OrganizationInviteCreateBody {
  campaignId?: unknown;
  email?: unknown;
  role?: unknown;
  expiresInDays?: unknown;
  expectedCampaignUpdatedAt?: unknown;
}

export interface OrganizationSwitchBody {
  organizationId?: unknown;
}

export function publicOrganizationWorkspace(workspace: OrganizationWorkspace): OrganizationWorkspace {
  return { ...workspace };
}

export function organizationWorkspaceForRequest(store: StateStore, userId: string, headers: Record<string, string | string[] | undefined>): OrganizationWorkspace {
  return publicOrganizationWorkspace(organizationWorkspaceRecordForRequest(store, userId, headers));
}

export function organizationCampaigns(store: StateStore, organizationId: string, userId: string): Campaign[] {
  return store.state.campaigns.filter((campaign) => campaign.organizationId === organizationId && canCampaign(store, userId, campaign.id, "campaign.read"));
}

export function organizationWorkspaceInfos(store: StateStore, userId: string, active?: { id: string; campaignCount: number }): Array<OrganizationWorkspace & { role: OrganizationMemberRole; memberCount: number; campaignCount: number }> {
  const state = store.state as EngineState & { organizations?: OrganizationWorkspace[]; organizationMembers?: OrganizationMember[] };
  state.organizations ??= [];
  state.organizationMembers ??= [];
  for (const workspace of state.organizations.filter((item) => item.ownerUserId === userId)) ensureOrganizationOwnerMember(store, workspace);
  return state.organizations
    .flatMap((workspace) => {
      const member = state.organizationMembers?.find((item) => item.organizationId === workspace.id && item.userId === userId);
      if (!member) return [];
      const campaignCount = active?.id === workspace.id ? active.campaignCount : organizationCampaigns(store, workspace.id, userId).length;
      return [{ ...publicOrganizationWorkspace(workspace), role: member.role, memberCount: state.organizationMembers?.filter((item) => item.organizationId === workspace.id).length ?? 0, campaignCount }];
    })
    .sort((left, right) => roleSortValue(left.role) - roleSortValue(right.role) || left.name.localeCompare(right.name));
}

export function organizationMemberInfos(store: StateStore, organizationId: string): Array<OrganizationMember & { user: Pick<User, "id" | "displayName" | "email"> }> {
  const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
  state.organizationMembers ??= [];
  return state.organizationMembers
    .filter((member) => member.organizationId === organizationId)
    .map((member) => {
      const user = store.state.users.find((candidate) => candidate.id === member.userId);
      return { ...member, user: { id: member.userId, displayName: user?.displayName ?? member.userId, email: user?.email } };
    })
    .sort((left, right) => roleSortValue(left.role) - roleSortValue(right.role) || left.user.displayName.localeCompare(right.user.displayName));
}

export function organizationInviteInfos(store: StateStore, organizationId: string, userId: string): Array<ReturnType<typeof publicInvite> & { campaign: Pick<Campaign, "id" | "name"> }> | undefined {
  if (!canManageOrganization(store, organizationId, userId)) return;
  const campaignById = new Map(store.state.campaigns.filter((campaign) => campaign.organizationId === organizationId).map((campaign) => [campaign.id, campaign]));
  return store.state.invites
    .flatMap((invite) => {
      const campaign = campaignById.get(invite.campaignId);
      if (!campaign) return [];
      return [{ ...publicInvite(invite), campaign: { id: campaign.id, name: campaign.name } }];
    })
    .sort((left, right) => inviteStatusSortValue(left.status) - inviteStatusSortValue(right.status) || right.createdAt.localeCompare(left.createdAt));
}

function inviteStatusSortValue(status: PublicInviteStatus): number {
  if (status === "pending") return 0;
  if (status === "expired") return 1;
  if (status === "accepted") return 2;
  return 3;
}

function roleSortValue(role: OrganizationMemberRole): number {
  if (role === "owner") return 0;
  if (role === "admin") return 1;
  return 2;
}

export function canManageOrganization(store: StateStore, organizationId: string, userId: string): boolean {
  if (isServerAdminUser(store, userId)) return true;
  const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
  const member = state.organizationMembers?.find((item) => item.organizationId === organizationId && item.userId === userId);
  return member?.role === "owner" || member?.role === "admin";
}

export function organizationMemberTargetUser(store: StateStore, body: OrganizationMemberCreateBody): User | undefined {
  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  if (userId) return store.state.users.find((user) => user.id === userId);
  const email = normalizeEmail(typeof body.email === "string" ? body.email : undefined);
  return email ? store.state.users.find((user) => normalizeEmail(user.email) === email) : undefined;
}

export function organizationMemberRole(value: unknown): OrganizationMemberRole | undefined {
  if (value === "admin" || value === "member" || value === "owner") return value;
  return undefined;
}

export function normalizeOrganizationWorkspacePatch(body: OrganizationWorkspaceDefaultsBody): { ok: true; value: Partial<OrganizationWorkspace> } | { ok: false; error: string } {
  const patch: Partial<OrganizationWorkspace> = {};
  if ("name" in body) {
    const name = normalizeNonEmptyString(body.name);
    if (!name) return { ok: false, error: "Workspace name is required" };
    patch.name = name;
  }
  if ("defaultSystemId" in body) {
    const systemId = normalizeNonEmptyString(body.defaultSystemId);
    if (!systemId) return { ok: false, error: "Default rules system is required" };
    patch.defaultSystemId = systemId;
  }
  if ("defaultCampaignVisibility" in body) {
    const visibility = campaignVisibility(body.defaultCampaignVisibility);
    if (!visibility) return { ok: false, error: "Default campaign visibility must be private, invite_only, or public" };
    patch.defaultCampaignVisibility = visibility;
  }
  if ("defaultPermissionTemplate" in body) {
    const template = campaignPermissionTemplate(body.defaultPermissionTemplate);
    if (!template) return { ok: false, error: "Default permission template must be standard, player_authoring, ai_assisted, or assistant_ops" };
    patch.defaultPermissionTemplate = template.id;
  }
  if ("defaultInviteRole" in body) {
    const role = assignableInviteRole(body.defaultInviteRole);
    if (!role) return { ok: false, error: "Default invite role must be player, observer, assistant_gm, or gm" };
    patch.defaultInviteRole = role;
  }
  if ("defaultSceneName" in body) {
    const sceneName = normalizeNonEmptyString(body.defaultSceneName);
    if (!sceneName) return { ok: false, error: "Default scene name is required" };
    patch.defaultSceneName = sceneName;
  }
  if ("defaultSceneFolder" in body) {
    patch.defaultSceneFolder = typeof body.defaultSceneFolder === "string" ? body.defaultSceneFolder.trim() : "";
  }
  if ("defaultSceneWidth" in body) {
    const width = positiveInteger(body.defaultSceneWidth);
    if (!width) return { ok: false, error: "Default scene width must be a positive number" };
    patch.defaultSceneWidth = width;
  }
  if ("defaultSceneHeight" in body) {
    const height = positiveInteger(body.defaultSceneHeight);
    if (!height) return { ok: false, error: "Default scene height must be a positive number" };
    patch.defaultSceneHeight = height;
  }
  if ("defaultSceneGridSize" in body) {
    const gridSize = positiveInteger(body.defaultSceneGridSize);
    if (!gridSize) return { ok: false, error: "Default scene grid size must be a positive number" };
    patch.defaultSceneGridSize = gridSize;
  }
  if ("onboardingTitle" in body) {
    const title = normalizeNonEmptyString(body.onboardingTitle);
    if (!title) return { ok: false, error: "Onboarding title is required" };
    patch.onboardingTitle = title;
  }
  if ("onboardingBody" in body) {
    patch.onboardingBody = typeof body.onboardingBody === "string" ? body.onboardingBody.trim() : "";
  }
  return { ok: true, value: patch };
}

export function campaignVisibility(value: unknown, fallback?: Campaign["visibility"]): Campaign["visibility"] | undefined {
  if (value === "private" || value === "invite_only" || value === "public") return value;
  return fallback;
}

export function updateCampaignMemberRole(store: StateStore, member: CampaignMember, role: CampaignMember["role"]) {
  const plan = member.role === "player" && role === "player"
    ? activePlayerPlan(store, member.campaignId, member.userId) : undefined;
  member.role = role;
  member.updatedAt = nextRevisionTimestamp(member.updatedAt);
  if (plan) plan.memberUpdatedAt = member.updatedAt;
}

export function assignableInviteRole(value: unknown): Exclude<UserRole, "owner" | "plugin" | "ai_assistant"> | undefined {
  if (value === "player" || value === "observer" || value === "assistant_gm" || value === "gm") return value;
  return undefined;
}

export function campaignPermissionTemplate(value: unknown): CampaignPermissionTemplate | undefined {
  if (value === undefined || value === null || value === "") return campaignPermissionTemplates.standard;
  return typeof value === "string" && value in campaignPermissionTemplates ? campaignPermissionTemplates[value as CampaignPermissionTemplateId] : undefined;
}

export function campaignPermissionTemplateGrants(campaignId: string, templateId: CampaignPermissionTemplateId): PermissionGrant[] {
  const template = campaignPermissionTemplates[templateId];
  return template.grants.map((grant) => createTimestamped("grant", { subjectType: "role" as const, subjectId: grant.role, campaignId, permissions: grant.permissions, metadata: { source: "campaign_permission_template", templateId, ...(templateId === "ai_assisted" ? { aiUseTemplateVersion: 1 } : {}) } }));
}

export function publicCampaignMember<T extends CampaignMember | Record<string, unknown>>(member: T): Omit<T, "source"> {
  const { source: _source, ...publicMember } = member;
  return publicMember;
}

export function campaignMemberList(store: StateStore, campaignId: string, includeSource: boolean) {
  return store.state.members.filter((member) => member.campaignId === campaignId).map((member) => {
    const info = memberSessionInfo(store, member);
    return includeSource ? info : publicCampaignMember(info);
  });
}

type PublicInviteStatus = "pending" | "accepted" | "expired" | "revoked";

export function createCampaignInvite(store: StateStore, campaign: Campaign, invitedByUserId: string, body: { email?: unknown; role?: unknown; expiresInDays?: unknown }): { ok: true; value: { invite: ReturnType<typeof publicInvite>; token: string; acceptUrl: string } } | { ok: false; error: string } {
  const role = body.role ?? "player";
  if (!isInvitableRole(role)) return { ok: false, error: "Invite role must be gm, assistant_gm, player, or observer" };
  const rawEmail = typeof body.email === "string" ? body.email : undefined;
  const email = rawEmail === undefined ? undefined : normalizeEmail(rawEmail);
  if (rawEmail !== undefined && !email) return { ok: false, error: "Invite email is invalid" };
  const expiresInDays = inviteExpirationDays(typeof body.expiresInDays === "number" ? body.expiresInDays : undefined);
  const token = `oti_${randomBytes(32).toString("base64url")}`;
  const invite = createTimestamped("inv", { campaignId: campaign.id, tokenHash: hashSessionToken(token), email, role, invitedByUserId, expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString() }) satisfies CampaignInvite;
  store.state.invites.push(invite);
  return { ok: true, value: { invite: publicInvite(invite), token, acceptUrl: `/join?invite=${encodeURIComponent(token)}` } };
}

export function publicInvite(invite: CampaignInvite): Omit<CampaignInvite, "tokenHash"> & { status: PublicInviteStatus } {
  const { tokenHash: _tokenHash, ...safeInvite } = invite;
  return { ...safeInvite, status: inviteStatus(invite) };
}

export function inviteStatus(invite: CampaignInvite): PublicInviteStatus {
  if (invite.revokedAt) return "revoked";
  if (invite.acceptedAt) return "accepted";
  if (Date.parse(invite.expiresAt) <= Date.now()) return "expired";
  return "pending";
}

const invitableRoles = new Set<UserRole>(["gm", "assistant_gm", "player", "observer"]);

function isInvitableRole(value: unknown): value is UserRole {
  return invitableRoles.has(value as UserRole);
}

function inviteExpirationDays(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 14;
  return Math.min(30, Math.max(1, Math.trunc(value)));
}
