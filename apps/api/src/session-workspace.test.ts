import { createHash } from "node:crypto";
import { createTimestamped, seedState, type Campaign } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", organization = "org_demo";
const authSession = "/api/v1/auth/session";
const bundled = authSession + "?include=workspace";
const future = "2099-01-01T00:00:00.000Z";
const past = "2000-01-01T00:00:00.000Z";
let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;

function fixture() {
  const state = seedState();
  for (const id of ["admin", "server", "guest", "other"]) {
    state.users.push(createTimestamped("usr", {
      id, displayName: id, passwordHash: "private-password-hash", serverAdmin: id === "server",
    }));
    if (id !== "other") state.organizationMembers.push(createTimestamped("orgmem", {
      organizationId: organization, userId: id, role: id === "admin" ? "admin" as const : "member" as const,
    }));
  }
  state.organizations.push({ ...state.organizations[0]!, id: "org_other", ownerUserId: "other", name: "Elsewhere" });
  state.organizationMembers.push(
    createTimestamped("orgmem", { organizationId: "org_other", userId: "other", role: "owner" as const }),
    createTimestamped("orgmem", { organizationId: "org_other", userId: player, role: "member" as const }),
  );
  const campaign = state.campaigns[0]!;
  state.campaigns.push(
    { ...campaign, id: "camp_other", organizationId: "org_other", ownerUserId: "other", name: "Other table" },
    { ...campaign, id: "camp_hidden", name: "Private campaign" },
    { ...campaign, id: "camp_grant", name: "Read grant only" },
  );
  state.members.push(createTimestamped("mem", { campaignId: "camp_other", userId: player, role: "player" as const }));
  for (const campaignId of ["camp_grant", "camp_hidden"]) {
    state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user" as const, subjectId: player, permissions: ["campaign.read" as const],
      expiresAt: campaignId === "camp_hidden" ? past : future,
    }));
  }
  for (const campaignId of [campaign.id, "camp_other"]) {
    state.invites.push(createTimestamped("inv", {
      campaignId, tokenHash: "private-invite-hash", email: campaignId + "@example.test", role: "player" as const,
      invitedByUserId: campaignId === campaign.id ? gm : "other", expiresAt: future,
    }));
  }
  return state;
}

beforeEach(async () => {
  vi.stubEnv("OTTE_ADMIN_USER_IDS", "");
  store = new MemoryStateStore(fixture());
  app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await app.close();
});

function session(userId: string, activeOrganizationId: string, expiresAt = future) {
  const token = "ots_" + crypto.randomUUID();
  store.state.sessions.push(createTimestamped("sess", {
    userId, tokenHash: "sha256:" + createHash("sha256").update(token).digest("hex"),
    activeOrganizationId, expiresAt, lastSeenAt: new Date().toISOString(),
  }));
  return { authorization: "Bearer " + token };
}

async function compare(headers: ReturnType<typeof session>, manager: boolean) {
  const get = async (url: string, expected = 200) => {
    const result = await app.inject({ method: "GET", url, headers });
    expect(result.statusCode, result.body).toBe(expected);
    if (url.startsWith(authSession)) expect(result.headers["cache-control"]).toBe("private, no-store");
    return result.json();
  };
  const plain = await get(authSession);
  expect(plain).not.toHaveProperty("workspaceResources");
  const { workspaceResources, ...base } = await get(bundled);
  expect(base).toEqual(plain);
  expect(base.organization).toEqual(await get("/api/v1/organization/workspace-defaults"));
  const campaigns = await get("/api/v1/campaigns") as Campaign[];
  const organizationMembers = await get("/api/v1/organization/members");
  const invites = await get("/api/v1/organization/invites", manager ? 200 : 403);
  expect(workspaceResources).toStrictEqual({
    campaigns, organizationMembers, ...(manager && { organizationInvites: invites }),
  });
  expect(base.organizations.find((row: { id: string }) => row.id === base.organization.id).campaignCount).toBe(campaigns.length);
  expect(JSON.stringify({ ...base, workspaceResources })).not.toMatch(/tokenHash|passwordHash|private-invite-hash|private-password-hash/);
  return { organizationId: base.organization.id, ids: campaigns.map(row => row.id), resources: workspaceResources };
}

describe("optional session workspace", () => {
  it("returns only the active organization's public invites to owners, admins and server admins", async () => {
    for (const id of [gm, "admin", "server"]) {
      const result = await compare(session(id, organization), true);
      expect(result.ids).toEqual(id === gm ? ["camp_demo"] : []);
      expect(result.resources.organizationInvites).toMatchObject([{ campaignId: "camp_demo", status: "pending" }]);
      expect(JSON.stringify(result.resources)).not.toContain("camp_other");
    }
    store.state.invites = [];
    expect((await compare(session(gm, organization), true)).resources.organizationInvites).toEqual([]);
  });

  it("respects each session's active organization, campaign read grants and revoked membership", async () => {
    const here = session(player, organization);
    const there = session(player, "org_other");
    const first = await compare(here, false);
    expect(first.ids).toEqual(["camp_demo", "camp_grant"]);
    expect(first.resources).not.toHaveProperty("organizationInvites");
    expect(JSON.stringify(first.resources)).not.toMatch(/Private campaign|Other table|camp_demo@example/);
    expect((await compare(there, false)).ids).toEqual(["camp_other"]);
    store.state.organizationMembers = store.state.organizationMembers.filter(member =>
      member.userId !== player || member.organizationId !== "org_other");
    expect(await compare(there, false)).toEqual(first);
    expect((await compare(session("guest", organization), false)).ids).toEqual([]);
  });

  it("requires a live account and authenticated session before returning workspace data", async () => {
    store.state.users.find(user => user.id === "guest")!.disabledAt = past;
    for (const headers of [{}, session(player, organization, past), session("guest", organization)]) {
      const response = await app.inject({ method: "GET", url: bundled, headers });
      expect(response.statusCode).toBe(401);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(response.body).not.toMatch(/workspaceResources|campaigns|organizationMembers|organizationInvites/);
    }
  });
});
