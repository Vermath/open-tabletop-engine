import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gmHeaders = { "x-user-id": "usr_demo_gm" };

describe("campaign invite regressions", () => {
  it("honors the explicit account choice without consuming an invite or identifying an account on a mismatch", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    let attempt = 0;
    const email = "join.account@example.test";
    const password = "correct horse battery staple";
    async function invite() {
      const creation = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/invites",
        headers: { ...gmHeaders, "idempotency-key": "choice-create-" + ++attempt },
        payload: { role: "player" },
      });
      expect(creation.statusCode, creation.body).toBe(200);
      return { token: creation.json().token, expectedUpdatedAt: creation.json().invite.updatedAt };
    }
    function accept(invitation: Awaited<ReturnType<typeof invite>>, input: Record<string, unknown>, cookie?: string) {
      return app.inject({
        method: "POST",
        url: "/api/v1/invites/accept",
        headers: { "idempotency-key": "choice-accept-" + ++attempt, ...(cookie ? { cookie, "sec-fetch-site": "same-origin" } : {}) },
        payload: { ...invitation, ...input },
      });
    }
    try {
      const count = store.state.users.length;
      const first = await invite();
      const unknown = await accept(first, { accountMode: "existing", email: "typo@example.test", password });
      expect(unknown.statusCode).toBe(401);
      expect(unknown.json()).toMatchObject({ message: "Invalid login credentials" });
      expect((await accept(first, { accountMode: "other", email: "other@example.test", password })).statusCode).toBe(400);
      expect(store.state.users).toHaveLength(count);
      expect(store.state.invites[0]?.acceptedAt).toBeUndefined();

      const created = await accept(first, { accountMode: "new", email, password, displayName: "First name" });
      expect(created.statusCode, created.body).toBe(200);
      const second = await invite();
      const cookie = "otte_session=" + created.json().token;
      const stale = { ...second, expectedUpdatedAt: "2000-01-01T00:00:00.000Z" };
      const conflict = await accept(stale, { accountMode: "new", email, password });
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json()).toMatchObject({ code: "stale_write" });
      const another = await accept(stale, { accountMode: "new", email: "another@example.test", password });
      expect(another.statusCode).toBe(conflict.statusCode);
      expect(another.json()).toEqual(conflict.json());
      expect((await accept(second, { accountMode: "existing" }, cookie)).statusCode).toBe(400);
      const duplicate = await accept(second, { accountMode: "new", email, password }, cookie);
      const wrong = await accept(second, { accountMode: "existing", email, password: "incorrect password" });
      for (const mismatch of [duplicate, wrong]) {
        expect(mismatch.statusCode).toBe(unknown.statusCode);
        expect(mismatch.json()).toEqual(unknown.json());
      }
      expect(store.state.invites[1]?.acceptedAt).toBeUndefined();
      const joined = await accept(second, { accountMode: "existing", email, password });
      expect(joined.statusCode, joined.body).toBe(200);
      expect(joined.json().user).toMatchObject({ id: created.json().user.id, displayName: "First name" });
      expect(store.state.users).toHaveLength(count + 1);

      const signedIn = await accept(await invite(), {}, cookie);
      expect(signedIn.statusCode, signedIn.body).toBe(200);
      expect(signedIn.json().user.id).toBe(created.json().user.id);
    } finally {
      await app.close();
    }
  });

  it("returns the advanced campaign revision so several organization invites can be created consecutively", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const campaign = store.state.campaigns.find(
      (candidate) => candidate.id === "camp_demo",
    )!;

    try {
      const first = await app.inject({
        method: "POST",
        url: "/api/v1/organization/invites",
        headers: { ...gmHeaders, "idempotency-key": "invite-regression-first" },
        payload: {
          campaignId: campaign.id,
          email: "first.invite@example.test",
          role: "player",
          expectedCampaignUpdatedAt: campaign.updatedAt,
        },
      });
      expect(first.statusCode, first.body).toBe(201);
      expect(first.json()).toMatchObject({
        campaignUpdatedAt: campaign.updatedAt,
        invite: {
          campaignId: campaign.id,
          email: "first.invite@example.test",
          status: "pending",
        },
      });

      const second = await app.inject({
        method: "POST",
        url: "/api/v1/organization/invites",
        headers: {
          ...gmHeaders,
          "idempotency-key": "invite-regression-second",
        },
        payload: {
          campaignId: campaign.id,
          email: "second.invite@example.test",
          role: "player",
          expectedCampaignUpdatedAt: first.json().campaignUpdatedAt,
        },
      });
      expect(second.statusCode, second.body).toBe(201);
      expect(second.json()).toMatchObject({
        campaignUpdatedAt: campaign.updatedAt,
        invite: {
          campaignId: campaign.id,
          email: "second.invite@example.test",
          status: "pending",
        },
      });
      expect(
        store.state.invites.filter(
          (invite) => invite.campaignId === campaign.id,
        ),
      ).toHaveLength(2);
    } finally {
      await app.close();
    }
  });

  it("uses submitted invite credentials when an obsolete browser session cookie is present", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });

    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/invites",
        headers: {
          ...gmHeaders,
          "idempotency-key": "invite-regression-stale-cookie-create",
        },
        payload: { email: "cookie.recovery@example.test", role: "player" },
      });
      expect(created.statusCode, created.body).toBe(200);

      const tokenOnly = await app.inject({
        method: "POST",
        url: "/api/v1/invites/accept",
        headers: {
          cookie: "otte_session=ots_obsolete_browser_session",
          "sec-fetch-site": "same-origin",
          "idempotency-key": "invite-regression-stale-cookie-token-only",
        },
        payload: {
          token: created.json().token,
          expectedUpdatedAt: created.json().invite.updatedAt,
        },
      });
      expect(tokenOnly.statusCode).toBe(401);
      expect(tokenOnly.json()).toMatchObject({
        message: "Unknown user session",
      });

      const accepted = await app.inject({
        method: "POST",
        url: "/api/v1/invites/accept",
        headers: {
          cookie: "otte_session=ots_obsolete_browser_session",
          "sec-fetch-site": "same-origin",
          "idempotency-key": "invite-regression-stale-cookie-accept",
        },
        payload: {
          token: created.json().token,
          email: "cookie.recovery@example.test",
          displayName: "Cookie Recovery",
          password: "correct horse battery staple",
          expectedUpdatedAt: created.json().invite.updatedAt,
        },
      });

      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(accepted.json()).toMatchObject({
        user: {
          email: "cookie.recovery@example.test",
          displayName: "Cookie Recovery",
        },
        invite: { status: "accepted" },
        membership: { campaignId: "camp_demo", role: "player" },
      });
      expect(accepted.json()).not.toMatchObject({
        message: "Unknown user session",
      });
    } finally {
      await app.close();
    }
  });
});
