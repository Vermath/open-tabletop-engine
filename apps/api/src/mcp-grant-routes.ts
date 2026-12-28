import type { McpGrant, McpGrantRequest } from "@open-tabletop/api-contracts";
import { nowIso, type UserSession } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { randomBytes, randomUUID } from "node:crypto";
import { hashSessionToken } from "./app-values.js";
import { canManageOrganization } from "./organizations.js";
import { activeOrganizationIdForUser, isServerAdminUser, requireSessionUser } from "./request-access.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

function publicGrant({ id, name, organizationId, administration, createdAt, expiresAt }: McpGrant): McpGrant {
  return { id, name, organizationId, administration, createdAt, expiresAt };
}

export function issueMcpGrant(store: StateStore, reply: FastifyReply, session: UserSession, input: McpGrantRequest) {
  const { name, lifetimeHours, expectedSessionId, administration } = input;
  if (session.id !== expectedSessionId || session.cookieUpgradeParentSessionId || session.deferredCookieSessionExpiresAt) {
    return conflict(reply, "Sign-in changed. Refresh the account panel before connecting an agent.");
  }
  if (typeof name !== "string" || !name.trim() || name.length > 80 || !Number.isInteger(lifetimeHours) || lifetimeHours < 1 || lifetimeHours > 720) {
    return badRequest(reply, "Provide an agent name and a lifetime of 1 to 720 hours.");
  }
  const now = Date.now();
  const active = session.mcpGrants?.filter(grant => Date.parse(grant.expiresAt) > now) ?? [];
  if (active.length >= 20) return conflict(reply, "Revoke an existing agent before connecting another.");
  const organizationId = activeOrganizationIdForUser(store, session.userId, session.activeOrganizationId);
  if (input.expectedOrganizationId !== undefined && input.expectedOrganizationId !== (organizationId ?? "")) {
    return conflict(reply, "Workspace changed. Refresh the account panel before connecting an agent.");
  }
  if (administration && !(administration === "server" ? isServerAdminUser(store, session.userId)
    : administration === "workspace" && organizationId && canManageOrganization(store, organizationId, session.userId))) {
    return forbidden(reply, "You cannot delegate this level of administration.");
  }
  const token = "otm_" + randomBytes(32).toString("base64url");
  const grant: McpGrant = {
    id: randomUUID(), name: name.trim(), createdAt: nowIso(),
    organizationId, administration,
    expiresAt: new Date(Math.min(Date.parse(session.expiresAt), now + lifetimeHours * 3_600_000)).toISOString(),
  };
  session.mcpGrants = [...active, { ...grant, tokenHash: hashSessionToken(token) }];
  session.updatedAt = nowIso();
  appendServerAuditLog(store, session.userId, { action: "mcp.granted", targetType: "mcp_grant", targetId: grant.id, after: grant });
  store.save();
  return { grant, token };
}

export function registerMcpGrantRoutes(app: FastifyInstance, store: StateStore) {
  app.get("/api/v1/auth/mcp-grants", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const identity = requireSessionUser(store, reply, request.headers);
    if (!("session" in identity)) return identity;
    const now = Date.now();
    return store.state.sessions
      .filter(session => session.userId === identity.user.id && Date.parse(session.expiresAt) > now)
      .flatMap(session => session.mcpGrants ?? [])
      .filter(grant => Date.parse(grant.expiresAt) > now)
      .map(publicGrant);
  });

  app.post<{ Body: McpGrantRequest }>("/api/v1/auth/mcp-grants", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const identity = requireSessionUser(store, reply, request.headers);
    if (!("session" in identity)) return identity;
    const { session } = identity;
    const result = issueMcpGrant(store, reply, session, request.body);
    if (!("grant" in result)) return result;
    return reply.code(201).send(result);
  });

  app.delete<{ Params: { grantId: string } }>("/api/v1/auth/mcp-grants/:grantId", async (request, reply) => {
    const identity = requireSessionUser(store, reply, request.headers);
    if (!("session" in identity)) return identity;
    for (const session of store.state.sessions) {
      if (session.userId !== identity.user.id || !session.mcpGrants) continue;
      const grant = session.mcpGrants.find(item => item.id === request.params.grantId);
      if (!grant) continue;
      session.mcpGrants = session.mcpGrants.filter(item => item !== grant);
      session.updatedAt = nowIso();
      appendServerAuditLog(store, identity.user.id, { action: "mcp.revoked", targetType: "mcp_grant", targetId: grant.id });
      store.save();
      return publicGrant(grant);
    }
    return notFound(reply, "Agent connection not found.");
  });
}
