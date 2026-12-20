import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type CampaignSession, type EncounterMonsterPlacementBatchInput, type EncounterMonsterPlacementBatchResult, type PermissionGrant } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { CampaignWebhookTransport, CampaignWebhookTransportInput } from "./campaign-webhooks.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const path = "/api/v1/scenes/scn_vault_entry/encounter-monster-placements";
const encounterId = "enc_atomic_placement";
const gmHeaders = { "x-user-id": "usr_demo_gm" };
const playerHeaders = { "x-user-id": "usr_demo_player" };

function placement(name: string, x: number, width = 50) {
  return {
    threatId: "goblin-boss",
    name,
    x,
    y: 350,
    width,
    height: 50,
    layer: "player" as const,
    disposition: "hostile" as const,
  };
}

function batch(expectedUpdatedAt: string, placements = [placement("Goblin Boss", 500)]): EncounterMonsterPlacementBatchInput {
  return { encounterId, systemId: "dnd-5e-srd", expectedUpdatedAt, placements };
}

function withPlacementEncounter<T extends StateStore>(store: T): T {
  store.state.encounters.push(createTimestamped("enc", {
    id: encounterId,
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    name: "Atomic placement encounter",
    summary: "",
    tokenIds: [],
  }));
  return store;
}

function campaignSession(id: string, status: CampaignSession["status"], number: number): CampaignSession {
  return createTimestamped("cses", {
    id,
    campaignId: "camp_demo",
    status,
    title: `${status} encounter session`,
    number,
    agenda: "",
    notes: "",
    sceneIds: ["scn_vault_entry"],
    encounterIds: [],
    createdBy: "usr_demo_gm",
    updatedBy: "usr_demo_gm",
  });
}

describe("atomic encounter monster placement", () => {
  it("requires an unchanged reviewed roster and clear footprints, then places only the missing monsters once", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const scene = store.state.scenes.find((row) => row.id === "scn_vault_entry")!;
    scene.walls = [{ id: "block", x1: 125, y1: 300, x2: 125, y2: 450, kind: "wall", blocksMovement: true, blocksVision: true }];
    const saved = store.state.encounters.find((row) => row.id === encounterId)!;
    saved.threats = [{ id: "goblin-boss", count: 2 }];
    const originalActors = store.state.actors.length;
    const originalTokens = store.state.tokens.length;
    const app = await buildApp({ store });
    const submit = (key: string, payload: EncounterMonsterPlacementBatchInput) =>
      app.inject({ method: "POST", url: path, headers: { ...gmHeaders, "idempotency-key": "stage-" + key }, payload });
    const candidates = [placement("Guard 1", 0), placement("Guard 2", 50)];
    const payload = { ...batch(scene.updatedAt, candidates), expectedEncounterUpdatedAt: saved.updatedAt };
    try {
      const stale = await submit("stale-plan", { ...payload, expectedEncounterUpdatedAt: "2022-02-02T02:02:02.000Z" });
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ code: "stale_write", resourceType: "encounter" });
      for (const [key, x, status] of [["before", -1, 400], ["beyond", scene.width - 40, 400], ["wall", 100, 409], ["overlap", 37, 409]] as const) {
        const response = await submit(key, { ...payload, placements: [candidates[0]!, placement("Guard 2", x)] });
        expect(response.statusCode, response.body.slice(0, 200)).toBe(status);
      }
      expect((await submit("short", { ...payload, placements: [candidates[0]!] })).statusCode).toBe(409);
      expect((await submit("wrong", { ...payload, placements: [candidates[0]!, { ...candidates[1]!, threatId: "animated-armor" }] })).statusCode).toBe(409);
      expect(store.state.actors).toHaveLength(originalActors);
      expect(store.state.tokens).toHaveLength(originalTokens);
      expect(saved.tokenIds).toHaveLength(0);
      const result = await submit("reviewed", payload);
      expect(result.statusCode, result.body.slice(0, 220)).toBe(200);
      expect((await submit("reviewed", payload)).body).toBe(result.body);
      const { scene: updated, encounter } = result.json();
      const again = { ...batch(updated.updatedAt, [placement("Extra", 200)]), expectedEncounterUpdatedAt: encounter.updatedAt };
      expect((await submit("already", again)).statusCode).toBe(409);
      expect(store.state.actors).toHaveLength(originalActors + 2);
      const latest = store.state.encounters.find((row) => row.id === saved.id)!;
      latest.threats = [{ id: "goblin-boss", count: 3 }];
      const occupied = await submit("occupied", { ...again, placements: [placement("Guard 3", 0)] });
      expect(occupied.statusCode).toBe(409);
      const staged = await submit("missing", { ...again, placements: [{ ...placement("Guard 3", 200), layer: "gm" }] });
      expect(staged.statusCode, staged.body.slice(0, 210)).toBe(200);
      expect(staged.json().encounter.tokenIds).toHaveLength(3);
      expect(staged.json().placements[0].sceneToken.layer).toBe("gm");
      expect(store.state.actors).toHaveLength(originalActors + 3);
    } finally {
      await app.close();
    }
  });

  it("commits every actor/token pair once and durably replays the exact response", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const liveSession = campaignSession("cses_atomic_live", "live", 1);
    const plannedSession = campaignSession("cses_atomic_planned", "planned", 2);
    store.state.campaignSessions.push(liveSession, plannedSession);
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialRevision = scene.updatedAt;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;
    const payload = batch(initialRevision, [
      placement("Goblin Boss 1", 500),
      placement("Goblin Boss 2", 550),
    ]);
    const headers = { ...gmHeaders, "idempotency-key": "encounter-placement-success" };

    try {
      const response = await app.inject({ method: "POST", url: path, headers, payload });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.placements).toHaveLength(2);
      expect(body.scene.updatedAt).not.toBe(initialRevision);
      expect(store.state.actors).toHaveLength(initialActorCount + 2);
      expect(store.state.tokens).toHaveLength(initialTokenCount + 2);
      const placedTokenIds = body.placements.map((placement: { sceneToken: { id: string } }) => placement.sceneToken.id);
      expect(body.encounter.tokenIds).toEqual(placedTokenIds);
      expect(store.state.encounters.find((encounter) => encounter.id === encounterId)?.tokenIds).toEqual(placedTokenIds);
      expect(body.campaignSession).toMatchObject({ id: liveSession.id, encounterIds: [encounterId] });
      expect(liveSession.encounterIds).toEqual([encounterId]);
      expect(plannedSession.encounterIds).toEqual([]);
      for (const result of body.placements) {
        expect(result.sceneToken).toMatchObject({
          sceneId: scene.id,
          actorId: result.actor.id,
          layer: "player",
          disposition: "hostile",
        });
        expect(store.state.actors.some((actor) => actor.id === result.actor.id)).toBe(true);
        expect(store.state.tokens.some((token) => token.id === result.sceneToken.id && token.actorId === result.actor.id)).toBe(true);
      }

      const replay = await app.inject({ method: "POST", url: path, headers, payload });
      expect(replay.statusCode).toBe(200);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).toBe(response.body);
      expect(store.state.actors).toHaveLength(initialActorCount + 2);
      expect(store.state.tokens).toHaveLength(initialTokenCount + 2);
      expect(scene.updatedAt).toBe(body.scene.updatedAt);
      expect(store.state.encounters.find((encounter) => encounter.id === encounterId)?.tokenIds).toEqual(placedTokenIds);
      expect(liveSession.encounterIds).toEqual([encounterId]);
    } finally {
      await app.close();
    }
  });

  it("restores the committed placement and replays the exact batch after a SQLite restart", async () => {
    const headers = { ...gmHeaders, "idempotency-key": "encounter-placement-restart" };
    async function submit(store: SqliteStateStore, payload: EncounterMonsterPlacementBatchInput) {
      const app = await buildApp({ store });
      try {
        return await app.inject({ method: "POST", url: path, headers, payload });
      } finally {
        await app.close();
      }
    }

    const directory = mkdtempSync(join(tmpdir(), "otte-encounter-"));
    const database = join(directory, "encounter.sqlite");
    let store: SqliteStateStore | undefined;
    try {
      store = new SqliteStateStore(database, { seedDemo: true });
      withPlacementEncounter(store);
      const session = campaignSession("cses_placement_restart", "live", 1);
      store.state.campaignSessions.push(session);
      const initialActorCount = store.state.actors.length;
      const initialTokenCount = store.state.tokens.length;
      const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
      const payload = batch(scene.updatedAt);
      const response = await submit(store, payload);
      expect(response.statusCode).toBe(200);
      const result = response.json() as EncounterMonsterPlacementBatchResult;
      const { actor, sceneToken } = result.placements[0]!;
      store.close();

      // Verify the persisted records before a retry could recreate any of them.
      store = new SqliteStateStore(database, { seedDemo: false, requireExistingSqlite: true });
      const { actors, tokens, encounters, campaignSessions, scenes } = store.state;
      expect(actors.some((row) => row.id === actor.id)).toBe(true);
      expect(tokens.find((row) => row.id === sceneToken.id)).toMatchObject({ actorId: actor.id, sceneId: scene.id });
      expect(encounters.find((row) => row.id === encounterId)).toMatchObject({
        tokenIds: [sceneToken.id], updatedAt: result.encounter.updatedAt,
      });
      expect(campaignSessions.find((row) => row.id === session.id)?.encounterIds).toEqual([encounterId]);
      expect(scenes.find((row) => row.id === scene.id)?.updatedAt).toBe(result.scene.updatedAt);

      const replay = await submit(store, payload);
      expect(replay.statusCode).toBe(200);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).toBe(response.body);
      expect(store.state.actors).toHaveLength(initialActorCount + 1);
      expect(store.state.tokens).toHaveLength(initialTokenCount + 1);
      expect(store.state.encounters.find((row) => row.id === encounterId)?.tokenIds).toEqual([sceneToken.id]);
    } finally {
      try { store?.close(); }
      finally { rmSync(directory, { recursive: true, force: true }); }
    }
  });

  it("validates the entire batch before mutating any actor, token, or scene revision", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialRevision = scene.updatedAt;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { ...gmHeaders, "idempotency-key": "encounter-placement-invalid-second" },
        payload: batch(initialRevision, [
          placement("Valid First Placement", 500),
          placement("Invalid Second Placement", 550, -1),
        ]),
      });

      expect(response.statusCode).toBe(400);
      expect(store.state.actors).toHaveLength(initialActorCount);
      expect(store.state.tokens).toHaveLength(initialTokenCount);
      expect(scene.updatedAt).toBe(initialRevision);
    } finally {
      await app.close();
    }
  });

  it("requires an exact scene revision without partial writes", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialRevision = scene.updatedAt;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      const missing = await app.inject({
        method: "POST",
        url: path,
        headers: { ...gmHeaders, "idempotency-key": "encounter-placement-missing-revision" },
        payload: { encounterId, systemId: "dnd-5e-srd", placements: [placement("Missing Revision", 500)] },
      });
      expect(missing.statusCode).toBe(400);

      const stale = await app.inject({
        method: "POST",
        url: path,
        headers: { ...gmHeaders, "idempotency-key": "encounter-placement-stale-revision" },
        payload: batch("2020-01-01T00:00:00.000Z"),
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ code: "stale_write", resourceType: "scene", resourceId: scene.id });
      expect(store.state.actors).toHaveLength(initialActorCount);
      expect(store.state.tokens).toHaveLength(initialTokenCount);
      expect(scene.updatedAt).toBe(initialRevision);
    } finally {
      await app.close();
    }
  });

  it("rolls back the batch and emits no campaign events when persistence fails", async () => {
    class FailingFlushStore extends MemoryStateStore {
      failNextFlush = false;
      pending = false;

      override save(): void {
        super.save();
        this.pending = true;
      }

      override flush(): void {
        if (!this.pending) return;
        if (this.failNextFlush) {
          this.failNextFlush = false;
          throw new Error("injected encounter placement persistence failure");
        }
        super.flush();
        this.pending = false;
      }
    }

    class RecordingTransport implements CampaignWebhookTransport {
      sent: CampaignWebhookTransportInput[] = [];
      async validateTarget(url: string) {
        return { ok: true as const, normalizedUrl: url, resolvedAddresses: ["203.0.113.10"] };
      }
      async send(input: CampaignWebhookTransportInput) {
        this.sent.push(structuredClone(input));
        return { ok: true as const, responseStatus: 204, responseBytes: 0 };
      }
    }

    const store = withPlacementEncounter(new FailingFlushStore());
    store.state.campaignWebhooks.push(createTimestamped("cwh", {
      id: "cwh_encounter_placement_atomicity",
      campaignId: "camp_demo",
      name: "Atomic placement witness",
      url: "https://hooks.example.test/encounter-placement",
      eventTypes: ["actor.created" as const, "token.created" as const, "scene.updated" as const],
      enabled: true,
      signingSecret: "otte_whsec_encounter_atomicity",
      secretHint: "omicity",
      createdByUserId: "usr_demo_gm",
      updatedByUserId: "usr_demo_gm",
    }));
    store.save();
    store.flush();
    const transport = new RecordingTransport();
    const app = await buildApp({ store, webhookTransport: transport });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialRevision = scene.updatedAt;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      store.failNextFlush = true;
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { ...gmHeaders, "idempotency-key": "encounter-placement-persistence-failure" },
        payload: batch(initialRevision),
      });
      expect(response.statusCode).toBe(500);
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      expect(transport.sent).toEqual([]);
      expect(store.state.actors).toHaveLength(initialActorCount);
      expect(store.state.tokens).toHaveLength(initialTokenCount);
      expect(store.state.scenes.find((candidate) => candidate.id === scene.id)?.updatedAt).toBe(initialRevision);
      expect(store.state.encounters.find((candidate) => candidate.id === encounterId)?.tokenIds).toEqual([]);
      expect(store.state.idempotencyRecords.some((record) => record.key === "encounter-placement-persistence-failure")).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("requires actor.create, token.create, and combat.manage independently before writing", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const grant: PermissionGrant = createTimestamped("grant", {
      campaignId: "camp_demo",
      subjectType: "user" as const,
      subjectId: "usr_demo_player",
      permissions: ["actor.create"],
    });
    store.state.permissionGrants.push(grant);
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      const missingTokenPermission = await app.inject({
        method: "POST",
        url: path,
        headers: { ...playerHeaders, "idempotency-key": "encounter-placement-actor-only" },
        payload: batch(scene.updatedAt),
      });
      expect(missingTokenPermission.statusCode).toBe(403);
      expect(missingTokenPermission.json().message).toContain("token.create");

      grant.permissions = ["token.create"];
      const missingActorPermission = await app.inject({
        method: "POST",
        url: path,
        headers: { ...playerHeaders, "idempotency-key": "encounter-placement-token-only" },
        payload: batch(scene.updatedAt),
      });
      expect(missingActorPermission.statusCode).toBe(403);
      expect(missingActorPermission.json().message).toContain("actor.create");

      grant.permissions = ["actor.create", "token.create"];
      const missingEncounterPermission = await app.inject({
        method: "POST",
        url: path,
        headers: { ...playerHeaders, "idempotency-key": "encounter-placement-no-combat-manage" },
        payload: batch(scene.updatedAt),
      });
      expect(missingEncounterPermission.statusCode).toBe(403);
      expect(missingEncounterPermission.json().message).toContain("combat.manage");
      grant.permissions = ["actor.create", "token.create", "combat.manage"];
      const noHiddenAccess = await app.inject({
        method: "POST", url: path,
        headers: { ...playerHeaders, "idempotency-key": "encounter-placement-private-access" },
        payload: { ...batch(scene.updatedAt), expectedEncounterUpdatedAt: store.state.encounters.find((row) => row.id === encounterId)!.updatedAt },
      });
      expect(noHiddenAccess.statusCode).toBe(403);
      expect(store.state.actors).toHaveLength(initialActorCount);
      expect(store.state.tokens).toHaveLength(initialTokenCount);
    } finally {
      await app.close();
    }
  });

  it("derives the live-session link without broadening the typed placement command", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    const liveSession = campaignSession("cses_permission_live", "live", 1);
    store.state.campaignSessions.push(liveSession);
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: "camp_demo",
      subjectType: "user" as const,
      subjectId: "usr_demo_player",
      permissions: ["actor.create", "token.create", "combat.manage"],
    }));
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { ...playerHeaders, "idempotency-key": "encounter-placement-live-session-no-update" },
        payload: batch(scene.updatedAt),
      });
      expect(response.statusCode).toBe(200);
      expect(store.state.actors).toHaveLength(initialActorCount + 1);
      expect(store.state.tokens).toHaveLength(initialTokenCount + 1);
      expect(store.state.encounters.find((candidate) => candidate.id === encounterId)?.tokenIds).toHaveLength(1);
      expect(response.json().campaignSession).toMatchObject({ id: liveSession.id, encounterIds: [encounterId] });
      expect(liveSession.encounterIds).toEqual([encounterId]);
    } finally {
      await app.close();
    }
  });

  it("rejects ambiguous live-session state before placing anything", async () => {
    const store = withPlacementEncounter(new MemoryStateStore());
    store.state.campaignSessions.push(
      campaignSession("cses_ambiguous_live_one", "live", 1),
      campaignSession("cses_ambiguous_live_two", "live", 2),
    );
    const app = await buildApp({ store });
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry")!;
    const initialActorCount = store.state.actors.length;
    const initialTokenCount = store.state.tokens.length;

    try {
      const response = await app.inject({
        method: "POST",
        url: path,
        headers: { ...gmHeaders, "idempotency-key": "encounter-placement-ambiguous-live" },
        payload: batch(scene.updatedAt),
      });
      expect(response.statusCode).toBe(409);
      expect(response.json().message).toContain("multiple live sessions");
      expect(store.state.actors).toHaveLength(initialActorCount);
      expect(store.state.tokens).toHaveLength(initialTokenCount);
      expect(store.state.encounters.find((candidate) => candidate.id === encounterId)?.tokenIds).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
