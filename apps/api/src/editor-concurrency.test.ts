import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gmHeaders = { "x-user-id": "usr_demo_gm" };

describe("editor optimistic concurrency", () => {
  it("replays a lost create only while authorized and rejects an old revision if the receipt is gone", async () => {
    const store = new MemoryStateStore();
    const member = store.state.members.find((row) => row.campaignId === "camp_demo" && row.userId === "usr_demo_player")!;
    member.role = "gm";
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    try {
      for (const collection of ["handouts", "worlds", "encounters"] as const) {
        const expectedUpdatedAt = store.state.campaigns.find((row) => row.id === "camp_demo")!.updatedAt;
        const before = store.state[collection].length;
        const key = "retry-" + collection;
        const route = collection === "encounters" ? "systems/dnd-5e-srd/encounter-plan" : collection;
        const send = () => app.inject({
          method: "POST", url: "/api/v1/campaigns/camp_demo/" + route,
          headers: { "x-user-id": member.userId, "idempotency-key": key },
          payload: collection === "handouts"
            ? { expectedUpdatedAt, title: "A lost save", body: "Keep this private", visibility: "gm_only" }
            : collection === "encounters"
              ? { expectedUpdatedAt, createEncounter: true, name: "A lost save", partyActorIds: [], threats: [{ id: "animated-armor", count: 1 }] }
              : { expectedUpdatedAt, name: "A lost save", description: "The coastal region" },
        });
        const accepted = await send();
        expect(accepted.statusCode, accepted.body).toBe(200);
        const replay = await send();
        expect(replay.headers["idempotency-replayed"]).toBe("true");
        expect(replay.json()).toEqual(accepted.json());
        member.role = "player";
        const revoked = await send();
        expect(revoked.statusCode).toBe(403);
        expect(revoked.body).not.toContain("A lost save");
        member.role = "gm";
        store.state.idempotencyRecords = store.state.idempotencyRecords.filter((row) => row.key !== key);
        const expired = await send();
        expect(expired.statusCode).toBe(409);
        expect(expired.json()).toMatchObject({ code: "stale_write" });
        expect(store.state[collection]).toHaveLength(before + 1);
      }
    } finally {
      await app.close();
    }
  });

  it("returns the campaign revision for a handout after world creation and replays only the original receipt", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const currentRevision = () => store.state.campaigns.find(item => item.id === "camp_demo")!.updatedAt;
      const before = currentRevision();
      const create = () => app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/worlds",
        headers: { ...gmHeaders, "idempotency-key": "atlas-create" },
        payload: { name: "Gull Rock", expectedUpdatedAt: before }
      });
      const result = await create();
      expect(result.statusCode).toBe(200);
      const { campaignUpdatedAt, ...world } = result.json();
      expect(campaignUpdatedAt).toBe(currentRevision());
      expect(campaignUpdatedAt).not.toBe(before);
      expect(store.state.worlds.find(item => item.id === world.id)).toEqual(world);
      const share = (expectedUpdatedAt: string, key: string) => app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/handouts",
        headers: { ...gmHeaders, "idempotency-key": key },
        payload: { title: "The wreck", body: "Bring a lantern.", worldId: world.id, visibility: "public", expectedUpdatedAt }
      });
      expect((await share(before, "atlas-stale")).statusCode).toBe(409);
      expect((await share(campaignUpdatedAt, "atlas-current")).statusCode).toBe(200);
      expect(currentRevision()).not.toBe(campaignUpdatedAt);
      expect((await create()).json()).toEqual(result.json());
      expect(store.state.handouts.filter(item => item.worldId === world.id)).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("rejects a stale journal save without overwriting the newer entry", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const original = store.state.journals.find((entry) => entry.id === "jnl_hook")!;
      const openedAt = original.updatedAt;
      const first = await app.inject({
        method: "PATCH",
        url: "/api/v1/journal/jnl_hook",
        headers: { ...gmHeaders, "idempotency-key": "editor-journal-first" },
        payload: { expectedUpdatedAt: openedAt, title: "First editor won" }
      });

      expect(first.statusCode).toBe(200);
      expect(first.json().updatedAt).not.toBe(openedAt);

      const stale = await app.inject({
        method: "PATCH",
        url: "/api/v1/journal/jnl_hook",
        headers: { ...gmHeaders, "idempotency-key": "editor-journal-stale" },
        payload: { expectedUpdatedAt: openedAt, title: "Stale overwrite" }
      });

      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ error: "conflict", code: "stale_write" });
      expect(store.state.journals.find((entry) => entry.id === "jnl_hook")?.title).toBe("First editor won");
    } finally {
      await app.close();
    }
  });

  it("rejects stale handout content but does not treat a read receipt as a content edit", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/handouts",
        headers: { ...gmHeaders, "idempotency-key": "editor-handout-create" },
        payload: {
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
          title: "Shared clue",
          body: "Original",
          visibility: "public"
        }
      });
      expect(created.statusCode).toBe(200);
      const handout = created.json() as { id: string; updatedAt: string };

      const read = await app.inject({
        method: "POST",
        url: `/api/v1/handouts/${handout.id}/read`,
        headers: { "x-user-id": "usr_demo_player" }
      });
      expect(read.statusCode).toBe(200);
      expect(read.json()).toMatchObject({ updatedAt: handout.updatedAt, readByUserIds: ["usr_demo_player"] });

      const first = await app.inject({
        method: "PATCH",
        url: `/api/v1/handouts/${handout.id}`,
        headers: { ...gmHeaders, "idempotency-key": "editor-handout-first" },
        payload: { expectedUpdatedAt: handout.updatedAt, body: "Current content" }
      });
      expect(first.statusCode).toBe(200);
      expect(first.json().updatedAt).not.toBe(handout.updatedAt);

      const stale = await app.inject({
        method: "PATCH",
        url: `/api/v1/handouts/${handout.id}`,
        headers: { ...gmHeaders, "idempotency-key": "editor-handout-stale" },
        payload: { expectedUpdatedAt: handout.updatedAt, body: "Stale content" }
      });

      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ error: "conflict" });
      expect(store.state.handouts.find((entry) => entry.id === handout.id)?.body).toBe("Current content");
    } finally {
      await app.close();
    }
  });
});
