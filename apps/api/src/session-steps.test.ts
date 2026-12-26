import { createEvent, createTimestamped, makeArchive, type CampaignSession, type CampaignSessionStep } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { readCampaignSessionToolOutput } from "./ai-tool-outputs.js";
import { archiveForExportScope, archiveWithRegeneratedIds } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { filterRealtimeEvent } from "./realtime-events.js";
import { sessionRecapSource } from "./session-recap.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const secret = "Pull the lever after the third bell";
const headers = (key: string, userId = gm) => ({ "x-user-id": userId, "idempotency-key": key });
const url = `/api/v1/campaigns/${campaignId}/sessions`;

function steps(store: MemoryStateStore): CampaignSessionStep[] {
  return [
    { id: "gate", kind: "scene", targetId: store.state.scenes[0]!.id, title: "At the gate", note: secret },
    { id: "search", kind: "roll", title: "Spot the tripwire", rollId: "skill-perception", dc: 14, instruction: "Look at the hinges",
      recipients: [{ actorId: store.state.actors[0]!.id, recipientVersion: "a".repeat(64) }] },
    { id: "watch", kind: "encounter", title: "Fight or bargain" },
    { id: "map", kind: "handout", title: "Reveal the map", recapNote: "The party found a map." },
    { id: "treasure", kind: "rewards", title: "Divide the gold" },
    { id: "end", kind: "recap", title: "Remember the choices" },
  ];
}

describe("private session steps", () => {
  it("keeps instructions private across delegated activation, conflicts, snapshots, events, audit and AI", async () => {
    const store = new MemoryStateStore();
    store.state.permissionGrants.push(createTimestamped("grant", {
      subjectType: "user" as const, subjectId: player, campaignId, permissions: ["scene.activate"],
    }));
    store.save();
    const app = await buildApp({ store });
    try {
      const runSteps = steps(store);
      const created = await app.inject({ method: "POST", url, headers: headers("make"), payload: { runSteps } });
      expect(created.statusCode, created.body).toBe(200);
      const session = created.json<CampaignSession>();
      expect(session.runSteps).toEqual(runSteps);
      const path = `/api/v1/campaign-sessions/${session.id}`;
      const denied = await app.inject({ method: "PATCH", url: path, headers: headers("edit", player),
        payload: { runSteps: [], expectedUpdatedAt: session.updatedAt } });
      expect(denied.statusCode).toBe(403);
      const start = (key: string, expectedUpdatedAt: string) => app.inject({
        method: "POST", url: `${path}/start`, headers: headers(key, player), payload: { expectedUpdatedAt },
      });
      const conflict = await start("stale", "2004-01-01T00:00:00.000Z");
      expect(conflict.statusCode).toBe(409);
      expect(conflict.body).not.toContain(secret);
      const activation = await start("start", session.updatedAt);
      expect(activation.statusCode, activation.body).toBe(200);
      expect(activation.json()).not.toHaveProperty("runSteps");
      const live = store.state.campaignSessions.find((row) => row.id === session.id)!;
      const event = createEvent({ type: "campaign.session.started", payload: live, campaignId, actorUserId: gm, targetId: session.id });
      const snapshot = async (userId: string) => {
        const result = await app.inject({ url: `/api/v1/campaigns/${campaignId}/snapshot`, headers: { "x-user-id": userId } });
        expect(result.statusCode).toBe(200);
        return result.json<{ campaignSessions: CampaignSession[] }>().campaignSessions.find((row) => row.id === session.id);
      };
      expect((await snapshot(gm))?.runSteps).toEqual(runSteps);
      expect(filterRealtimeEvent(store, event, gm)?.payload).toHaveProperty("runSteps", runSteps);
      for (const permissions of [["scene.activate"], []]) {
        if (!permissions.length) store.state.permissionGrants = [];
        const visible = await snapshot(player);
        expect(visible?.status).toBe("live");
        expect(visible).not.toHaveProperty("runSteps");
        const projected = filterRealtimeEvent(store, event, player)?.payload;
        expect(projected).toHaveProperty("status", "live");
        expect(projected).not.toHaveProperty("runSteps");
      }
      expect(JSON.stringify(store.state.auditLogs)).not.toContain(secret);
      expect(sessionRecapSource(store, gm, campaignId, live, undefined, undefined)).not.toContain(secret);
      const output = readCampaignSessionToolOutput({ state: store.state, campaignId }, { limit: 10 });
      expect(JSON.stringify(output)).not.toContain(secret);
      expect(live.runSteps).toEqual(runSteps);
    } finally {
      await app.close();
    }
  });

  it("rejects unknown actions, duplicate IDs and unavailable links, and preserves steps on unrelated edits", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    try {
      const runSteps = steps(store);
      const step = runSteps[0]!;
      const badSteps = [
        [step, step], [{ ...step, kind: "publish" }], [{ ...step, title: "   " }], [{ ...step, targetId: "foreign" }],
        [{ ...step, instruction: "Never copy private text" }], [{ ...runSteps[1], dc: 101 }],
        [{ ...runSteps[1], recipients: [{ actorId: "other", recipientVersion: "a".repeat(64) }] }],
      ];
      for (const [index, invalid] of badSteps.entries()) {
        const result = await app.inject({ method: "POST", url, headers: headers(`bad-${index}`), payload: { runSteps: invalid } });
        expect(result.statusCode, result.body).toBe(400);
      }
      const created = await app.inject({ method: "POST", url, headers: headers("create"), payload: { runSteps } });
      const session = created.json<CampaignSession>();
      const change = async (id: string, payload: object) => {
        const result = await app.inject({ method: "PATCH", url: `/api/v1/campaign-sessions/${session.id}`, headers: headers(id), payload });
        expect(result.statusCode, result.body).toBe(200);
        return result.json<CampaignSession>();
      };
      const edited = await change("edit", { agenda: "The watch", expectedUpdatedAt: session.updatedAt });
      expect(edited.runSteps).toEqual(runSteps);
      expect((await change("clear", { runSteps: [], expectedUpdatedAt: edited.updatedAt })).runSteps).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("validates imports and remaps only resource links in a campaign copy", () => {
    const store = new MemoryStateStore();
    const runSteps = steps(store);
    const sceneId = store.state.scenes[0]!.id;
    runSteps[0]!.title = sceneId;
    store.state.campaignSessions.push(createTimestamped("cses", { campaignId, createdBy: gm, updatedBy: gm,
      number: 1, status: "planned" as const, title: "A night at the gate", agenda: "", notes: "", sceneIds: [], encounterIds: [], runSteps }));
    const archive = makeArchive(store.state, campaignId);
    const scoped = archiveForExportScope(archive, { scope: "selected_collections", collections: ["campaignSessions"], version: "0.2.0", redaction: "portable" });
    if (!scoped.ok) throw new Error(scoped.error);
    expect(scoped.archive.data.scenes.map((row) => row.id)).toContain(sceneId);
    const copy = archiveWithRegeneratedIds(scoped.archive, { userId: gm, organizationId: "org_copy", independent: true });
    const copied = copy.data.campaignSessions[0]!.runSteps!;
    expect(copied[0]).toMatchObject({ targetId: copy.data.scenes[0]!.id, title: sceneId, note: secret });
    expect(copy.data.scenes[0]!.id).not.toBe(sceneId);
    expect(copied[1]).toMatchObject({ rollId: "skill-perception", recipients: [] });
    const validate = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
    expect(validate().ok).toBe(true);
    archive.data.campaignSessions[0]!.runSteps!.push(runSteps[0]!);
    expect(validate().ok).toBe(false);
  });
});
