/** Organization workspaces, members and invites. */
import { type AuditLog, createTimestamped, type EngineState, nowIso, type OrganizationMember } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { publicSession } from "./admin-identity-operations.js";
import { canCampaign } from "./campaign-record-access.js";
import {
  canManageOrganization, createCampaignInvite, normalizeOrganizationWorkspacePatch, type OrganizationCreateBody,
  type OrganizationInviteCreateBody, organizationInviteInfos, type OrganizationMemberCreateBody, organizationMemberInfos,
  organizationMemberRole, organizationMemberTargetUser, type OrganizationMemberUpdateBody, type OrganizationSwitchBody,
  type OrganizationWorkspaceDefaultsBody, organizationWorkspaceForRequest, organizationWorkspaceInfos,
  publicOrganizationWorkspace,
} from "./organizations.js";
import {
  activeOrganizationIdForUser, createOrganizationMember, createOrganizationWorkspace, isServerAdminUser,
  organizationWorkspaceRecordForRequest, organizationWorkspaceRecordForUser, requireSessionUser, requireUser,
} from "./request-access.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import type { StateStore } from "./store.js";

export interface OrganizationRouteDependencies {
  store: StateStore;
  disconnectRealtimeSession: (sessionId: string) => void;
}

export function registerOrganizationRoutes(
  app: FastifyInstance,
  { store, disconnectRealtimeSession }: OrganizationRouteDependencies,
): void {
  app.get("/api/v1/organizations", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return organizationWorkspaceInfos(store, userId);
  });

  app.post<{ Body: OrganizationCreateBody }>("/api/v1/organizations", async (request, reply) => {
    const identity = requireSessionUser(store, reply, request.headers);
    if ("statusCode" in identity) return identity;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Workspace creation requires an Idempotency-Key header");
    if (!("name" in (request.body ?? {}))) return badRequest(reply, "Workspace name is required");
    const patch = normalizeOrganizationWorkspacePatch(request.body ?? {});
    if (!patch.ok) return badRequest(reply, patch.error);
    const workspace = createOrganizationWorkspace(identity.user.id, patch.value);
    store.state.organizations.push(workspace);
    store.state.organizationMembers.push(createOrganizationMember(workspace.id, identity.user.id, "owner"));
    identity.session.activeOrganizationId = workspace.id;
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: identity.user.id, actorType: "user" as const, action: "organization.create", targetType: "organization_workspace", targetId: workspace.id, after: publicOrganizationWorkspace(workspace) }) satisfies AuditLog);
    store.save();
    disconnectRealtimeSession(identity.session.id);
    return reply.code(201).send({ organization: publicOrganizationWorkspace(workspace), session: publicSession(identity.session), organizations: organizationWorkspaceInfos(store, identity.user.id) });
  });

  app.patch<{ Body: OrganizationSwitchBody }>("/api/v1/organization/session", async (request, reply) => {
    const identity = requireSessionUser(store, reply, request.headers);
    if ("statusCode" in identity) return identity;
    const organizationId = typeof request.body?.organizationId === "string" ? request.body.organizationId.trim() : "";
    const organization = organizationWorkspaceRecordForUser(store, identity.user.id, organizationId);
    if (!organization || organization.id !== organizationId) return forbidden(reply, "Organization membership is required");
    const previousOrganizationId = activeOrganizationIdForUser(store, identity.user.id, identity.session.activeOrganizationId);
    identity.session.activeOrganizationId = organization.id;
    identity.session.updatedAt = nowIso();
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: identity.user.id, actorType: "user" as const, action: "organization.session.switch", targetType: "organization_workspace", targetId: organization.id, after: { organizationId: organization.id } }) satisfies AuditLog);
    store.save();
    if (previousOrganizationId !== organization.id) disconnectRealtimeSession(identity.session.id);
    return { organization: publicOrganizationWorkspace(organization), session: publicSession(identity.session), organizations: organizationWorkspaceInfos(store, identity.user.id) };
  });

  app.get("/api/v1/organization/workspace-defaults", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return organizationWorkspaceForRequest(store, userId, request.headers);
  });

  app.patch<{ Body: OrganizationWorkspaceDefaultsBody }>("/api/v1/organization/workspace-defaults", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!isServerAdminUser(store, userId)) return forbidden(reply, "Server admin permission is required");
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Workspace updates require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "organization", resourceId: workspace.id, currentUpdatedAt: workspace.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: publicOrganizationWorkspace(workspace), label: "Workspace" });
    if (revision !== true) return revision;
    const patch = normalizeOrganizationWorkspacePatch(request.body ?? {});
    if (!patch.ok) return badRequest(reply, patch.error);
    Object.assign(workspace, patch.value, { updatedAt: nextRevisionTimestamp(workspace.updatedAt) });
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: userId, actorType: "user" as const, action: "organization.workspaceDefaults.update", targetType: "organization_workspace", targetId: workspace.id, after: publicOrganizationWorkspace(workspace) }) satisfies AuditLog);
    store.save();
    return publicOrganizationWorkspace(workspace);
  });

  app.get("/api/v1/organization/members", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    return organizationMemberInfos(store, workspace.id);
  });

  app.get("/api/v1/organization/invites", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    return organizationInviteInfos(store, workspace.id, userId) ?? forbidden(reply, "Organization admin permission is required");
  });

  app.post<{ Body: OrganizationInviteCreateBody }>("/api/v1/organization/invites", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    if (!canManageOrganization(store, workspace.id, userId)) return forbidden(reply, "Organization admin permission is required");
    const campaignId = typeof request.body?.campaignId === "string" ? request.body.campaignId.trim() : "";
    const campaign = store.state.campaigns.find((item) => item.id === campaignId && item.organizationId === workspace.id);
    if (!campaign) return notFound(reply, "Organization campaign not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Organization invite creation requires an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    const invite = createCampaignInvite(store, campaign, userId, request.body ?? {});
    if (!invite.ok) return badRequest(reply, invite.error);
    campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
    store.save();
    return reply.code(201).send({ ...invite.value, campaignUpdatedAt: campaign.updatedAt });
  });

  app.post<{ Body: OrganizationMemberCreateBody }>("/api/v1/organization/members", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    if (!canManageOrganization(store, workspace.id, userId)) return forbidden(reply, "Organization admin permission is required");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Organization member changes require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "organization", resourceId: workspace.id, currentUpdatedAt: workspace.updatedAt, expectedUpdatedAt: request.body?.expectedOrganizationUpdatedAt, current: publicOrganizationWorkspace(workspace), label: "Workspace" });
    if (revision !== true) return revision;
    const user = organizationMemberTargetUser(store, request.body ?? {});
    if (!user) return badRequest(reply, "Existing userId or email is required");
    const role = organizationMemberRole(request.body?.role);
    if (!role || role === "owner") return badRequest(reply, "Organization member role must be admin or member");
    const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
    state.organizationMembers ??= [];
    const existing = state.organizationMembers.find((member) => member.organizationId === workspace.id && member.userId === user.id);
    if (existing?.role === "owner" || workspace.ownerUserId === user.id) return badRequest(reply, "Organization owner role cannot be changed");
    if (existing) {
      existing.role = role;
      existing.updatedAt = nextRevisionTimestamp(existing.updatedAt);
    } else {
      state.organizationMembers.push(createOrganizationMember(workspace.id, user.id, role));
    }
    workspace.updatedAt = nextRevisionTimestamp(workspace.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: userId, actorType: "user" as const, action: "organization.member.upsert", targetType: "organization_member", targetId: user.id, after: { organizationId: workspace.id, userId: user.id, role } }) satisfies AuditLog);
    store.save();
    return reply.code(existing ? 200 : 201).send(organizationMemberInfos(store, workspace.id).find((member) => member.user.id === user.id));
  });

  app.patch<{ Params: { memberId: string }; Body: OrganizationMemberUpdateBody }>("/api/v1/organization/members/:memberId", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    if (!canManageOrganization(store, workspace.id, userId)) return forbidden(reply, "Organization admin permission is required");
    const role = organizationMemberRole(request.body?.role);
    if (!role || role === "owner") return badRequest(reply, "Organization member role must be admin or member");
    const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
    state.organizationMembers ??= [];
    const member = state.organizationMembers.find((item) => item.id === request.params.memberId && item.organizationId === workspace.id);
    if (!member) return notFound(reply, "Organization member not found");
    if (member.role === "owner" || workspace.ownerUserId === member.userId) return badRequest(reply, "Organization owner role cannot be changed");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Organization member updates require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "organization_member", resourceId: member.id, currentUpdatedAt: member.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: member, label: "Organization member" });
    if (revision !== true) return revision;
    member.role = role;
    member.updatedAt = nextRevisionTimestamp(member.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: userId, actorType: "user" as const, action: "organization.member.update", targetType: "organization_member", targetId: member.id, after: { organizationId: workspace.id, userId: member.userId, role } }) satisfies AuditLog);
    store.save();
    return organizationMemberInfos(store, workspace.id).find((item) => item.id === member.id);
  });

  app.delete<{ Params: { memberId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/organization/members/:memberId", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    if (!canManageOrganization(store, workspace.id, userId)) return forbidden(reply, "Organization admin permission is required");
    const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
    state.organizationMembers ??= [];
    const member = state.organizationMembers.find((item) => item.id === request.params.memberId && item.organizationId === workspace.id);
    if (!member) return notFound(reply, "Organization member not found");
    if (member.role === "owner" || workspace.ownerUserId === member.userId) return badRequest(reply, "Organization owner cannot be removed");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Organization member removal requires an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "organization_member", resourceId: member.id, currentUpdatedAt: member.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: member, label: "Organization member" });
    if (revision !== true) return revision;
    const ownedCampaignMembershipIds = new Set(store.state.members.filter((campaignMember) => campaignMember.userId === member.userId && campaignMember.role === "owner").map((campaignMember) => campaignMember.campaignId));
    const ownedCampaigns = store.state.campaigns.filter((campaign) => campaign.organizationId === workspace.id && (campaign.ownerUserId === member.userId || ownedCampaignMembershipIds.has(campaign.id)));
    if (ownedCampaigns.length > 0) {
      return reply.code(409).send({
        error: "conflict",
        code: "campaign_ownership_transfer_required",
        message: "Transfer this member's campaign ownership before removing them from the organization. Ask the member to transfer any campaigns you cannot access.",
        campaigns: ownedCampaigns.filter((campaign) => canCampaign(store, userId, campaign.id, "campaign.read")).map((campaign) => ({ id: campaign.id, name: campaign.name }))
      });
    }
    state.organizationMembers = state.organizationMembers.filter((item) => item.id !== member.id);
    const organizationCampaignIds = new Set(store.state.campaigns.filter((campaign) => campaign.organizationId === workspace.id).map((campaign) => campaign.id));
    const beforeCampaignMembershipCount = store.state.members.length;
    store.state.members = store.state.members.filter((campaignMember) => !(campaignMember.userId === member.userId && organizationCampaignIds.has(campaignMember.campaignId)));
    const removedCampaignMemberships = beforeCampaignMembershipCount - store.state.members.length;
    store.state.auditLogs.push(createTimestamped("audit", { actorUserId: userId, actorType: "user" as const, action: "organization.member.remove", targetType: "organization_member", targetId: member.id, before: { organizationId: workspace.id, userId: member.userId, role: member.role, removedCampaignMemberships } }) satisfies AuditLog);
    store.save();
    return { removed: true, memberId: member.id, userId: member.userId, removedCampaignMemberships };
  });
}
