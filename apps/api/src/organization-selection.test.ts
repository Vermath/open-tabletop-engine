import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type EngineState } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";

function session(state: EngineState, userId: string, token: string, activeOrganizationId?: string) {
  const record = createTimestamped("sess", {
    userId,
    tokenHash: `sha256:${createHash("sha256").update(token).digest("hex")}`,
    activeOrganizationId,
    lastSeenAt: new Date().toISOString(),
    expiresAt: "2099-01-01T00:00:00.000Z",
  });
  state.sessions.push(record);
  return { id: record.id, headers: { authorization: `Bearer ${token}` } };
}

it("retains unpinned SQLite workspace defaults and independent session choices on upgrade", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otte-workspace-upgrade-"));
  const path = join(directory, "campaigns.sqlite");
  let store = new SqliteStateStore(path, { seedDemo: true });
  try {
    const { state } = store;
    const gm = "usr_demo_gm";
    const player = "usr_demo_player";
    const other = "usr_other_owner";
    const newcomer = "usr_new";
    state.users.push(createTimestamped("usr", { id: other, displayName: "Other owner" }));
    state.users.push(createTimestamped("usr", { id: newcomer, displayName: "New account" }));
    // Earlier SQLite releases read each collection by ID. The GM's first
    // owned workspace was alpha. The player's first membership was in zulu.
    const original = state.organizations[0]!;
    const campaign = state.campaigns[0]!;
    for (const [suffix, ownerUserId] of [["alpha", gm], ["zulu", other]] as const) {
      const organizationId = "org_" + suffix;
      const campaignId = "camp_" + suffix;
      state.organizations.push({ ...original, id: organizationId, name: suffix, ownerUserId });
      state.organizationMembers.push(createTimestamped("orgmem", {
        id: "orgmem_owner_" + suffix, organizationId, userId: ownerUserId, role: "owner" as const,
      }));
      state.campaigns.push({ ...campaign, id: campaignId, name: suffix, organizationId, ownerUserId });
      state.members.push(createTimestamped("mem", { campaignId, userId: ownerUserId, role: "owner" as const }));
    }
    state.organizationMembers.push(createTimestamped("orgmem", {
      id: "orgmem_a", organizationId: "org_zulu", userId: player, role: "member" as const,
    }));
    state.members.push(createTimestamped("mem", { campaignId: "camp_zulu", userId: player, role: "player" as const }));
    const unpinned = session(state, gm, "ots_gm_unpinned");
    const pinned = session(state, gm, "ots_gm_pinned", "org_demo");
    const revoked = session(state, gm, "ots_gm_no_longer_a_member", "org_zulu");
    const guest = session(state, player, "ots_player_unpinned");
    const fresh = session(state, newcomer, "ots_registered");
    store.save();
    store.close();
    store = new SqliteStateStore(path, { seedDemo: false });

    const app = await buildApp({ store });
    try {
      const check = async ({ headers }: typeof unpinned, suffix: string) => {
        const current = await app.inject({ method: "GET", url: "/api/v1/auth/session", headers });
        expect(current.statusCode, current.body).toBe(200);
        expect(current.json().organization.id).toBe("org_" + suffix);
        const list = await app.inject({ method: "GET", url: "/api/v1/campaigns", headers });
        expect(list.statusCode, list.body).toBe(200);
        expect(list.json()).toMatchObject([{ id: "camp_" + suffix }]);
      };
      await check(unpinned, "alpha");
      await check(pinned, "demo");
      await check(revoked, "alpha");
      await check(guest, "zulu");
      const switched = await app.inject({
        method: "PATCH", url: "/api/v1/organization/session",
        headers: { ...unpinned.headers, "idempotency-key": "switch-after-upgrade" },
        payload: { organizationId: "org_demo" },
      });
      expect(switched.statusCode, switched.body).toBe(200);
      await check(unpinned, "demo");
      await check(revoked, "alpha");
      expect(store.state.organizations.map((row) => row.id)).toEqual(["org_demo", "org_alpha", "org_zulu"]);

      // An account without any prior workspace still creates one of its own.
      const created = await app.inject({
        method: "POST", url: "/api/v1/campaigns",
        headers: { ...fresh.headers, "idempotency-key": "create-after-upgrade" },
        payload: { name: "First campaign" },
      });
      expect(created.statusCode, created.body).toBe(200);
      const personal = store.state.organizations.find((row) => row.ownerUserId === newcomer);
      expect(personal).toBeDefined();
      expect(created.json().organizationId).toBe(personal?.id);
    } finally {
      await app.close();
    }
    store.close();
    store = new SqliteStateStore(path, { seedDemo: false });
    const saved = store.state.sessions.find((row) => row.id === unpinned.id);
    expect(saved?.activeOrganizationId).toBe("org_demo");
    expect(store.state.organizationMembers).toContainEqual(expect.objectContaining({
      userId: newcomer, role: "owner",
      organizationId: store.state.campaigns.find((row) => row.ownerUserId === newcomer)?.organizationId,
    }));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
