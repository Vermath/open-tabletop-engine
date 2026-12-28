import { createTimestamped, type Actor, type Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const authHeaders = { "x-user-id": "usr_demo_gm" };

function addAtomicCombatFixtures(store: MemoryStateStore) {
  const scene = store.state.scenes.find((item) => item.id === "scn_vault_entry")!;
  const baseToken = store.state.tokens.find((item) => item.id === "tok_valen")!;
  const npc = createTimestamped("act", {
    id: "act_atomic_scout",
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "monster" as const,
    name: "Atomic Scout",
    data: { attributes: { dexterity: 16 }, conditions: [] },
    permissions: {}
  }) satisfies Actor;
  const npcToken = {
    ...baseToken,
    id: "tok_atomic_scout",
    actorId: npc.id,
    name: npc.name,
    disposition: "hostile" as const
  } satisfies Token;
  const unlinkedToken = {
    ...baseToken,
    id: "tok_atomic_brazier",
    actorId: undefined,
    name: "Atomic Brazier",
    disposition: "neutral" as const
  } satisfies Token;
  store.state.actors.push(npc);
  store.state.tokens.push(npcToken, unlinkedToken);
  return { scene, npc, npcToken, unlinkedToken };
}

describe("atomic combat start", () => {
  it("creates final initiative, roll, chat, and combat state once across idempotent retries", async () => {
    const store = new MemoryStateStore();
    const { scene, npcToken, unlinkedToken } = addAtomicCombatFixtures(store);
    const app = await buildApp({ store });
    const before = {
      combats: store.state.combats.length,
      rolls: store.state.rolls.length,
      chat: store.state.chat.length
    };
    const payload = {
      expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
      sceneId: scene.id,
      participants: [
        { tokenId: "tok_valen", initiativeMode: "manual", initiative: 17 },
        { tokenId: npcToken.id, initiativeMode: "server" },
        { tokenId: unlinkedToken.id, initiativeMode: "manual", initiative: 8 }
      ]
    };
    const headers = { ...authHeaders, "idempotency-key": "combat-start-atomic-retry" };

    try {
      const started = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers,
        payload
      });
      expect(started.statusCode).toBe(200);
      expect(started.headers["idempotency-replayed"]).toBeUndefined();
      expect(started.json().combat).toEqual(expect.objectContaining({ active: true, round: 1, turnIndex: 0 }));
      const initiativeRoll = started.json().rolls[0];
      expect(started.json().combat.combatants).toEqual(expect.arrayContaining([
        expect.objectContaining({ tokenId: "tok_valen", actorId: "act_valen", initiative: 17 }),
        expect.objectContaining({ tokenId: unlinkedToken.id, initiative: 8 }),
        expect.objectContaining({ tokenId: npcToken.id, initiative: initiativeRoll.total })
      ]));
      const initiatives = started.json().combat.combatants.map((combatant: { initiative: number }) => combatant.initiative);
      expect(initiatives).toEqual([...initiatives].sort((left, right) => right - left));
      expect(started.json().combat.combatants.some((combatant: { initiative: number }) => combatant.initiative === 0)).toBe(false);
      expect(started.json().rolls).toEqual([
        expect.objectContaining({ label: "Atomic Scout Initiative", formula: "1d20+3", total: initiativeRoll.total })
      ]);
      expect(started.json().chatMessages).toEqual([
        expect.objectContaining({ type: "roll", body: `Atomic Scout Initiative: 1d20+3 = ${initiativeRoll.total}` })
      ]);

      const retried = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers,
        payload
      });
      expect(retried.statusCode).toBe(200);
      expect(retried.headers["idempotency-replayed"]).toBe("true");
      expect(retried.json()).toEqual(started.json());
      expect(store.state.combats).toHaveLength(before.combats + 1);
      expect(store.state.combats.filter((combat) => combat.active)).toHaveLength(1);
      expect(store.state.rolls).toHaveLength(before.rolls + 1);
      expect(store.state.chat).toHaveLength(before.chat + 1);
      expect(store.state.auditLogs.filter((log) => log.action === "combat.started" && log.targetId === started.json().combat.id)).toHaveLength(1);
      expect(store.state.auditLogs.some((log) => log.action === "combat.initiativeRolled" && log.targetId === started.json().combat.id)).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("keeps hidden participants and their initiative rolls GM-only", async () => {
    const store = new MemoryStateStore();
    const { scene, npc, npcToken } = addAtomicCombatFixtures(store);
    // The campaign's public actor directory has a separate display name.
    // Check the private token name against the entire player snapshot.
    npc.name = "Public scouting sheet";
    npcToken.hidden = true;
    const app = await buildApp({ store });

    try {
      const started = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers: { ...authHeaders, "idempotency-key": "combat-start-hidden-participants" },
        payload: {
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
          sceneId: scene.id,
          participants: [
            { tokenId: "tok_valen", initiativeMode: "manual", initiative: 17 },
            { tokenId: npcToken.id, initiativeMode: "server" }
          ]
        }
      });
      expect(started.statusCode).toBe(200);
      expect(started.json().combat.combatants).toContainEqual(expect.objectContaining({ tokenId: npcToken.id, hidden: true }));
      expect(started.json().rolls).toContainEqual(expect.objectContaining({ label: "Atomic Scout Initiative", visibility: "gm_only" }));
      expect(started.json().chatMessages).toContainEqual(expect.objectContaining({ body: expect.stringContaining("Atomic Scout"), visibility: "gm_only" }));

      const combat = store.state.combats.find((candidate) => candidate.id === started.json().combat.id)!;
      const hiddenCombatant = combat.combatants.find((combatant) => combatant.tokenId === npcToken.id)!;
      const visibleCombatant = combat.combatants.find((combatant) => combatant.tokenId === "tok_valen")!;
      combat.combatants = [hiddenCombatant, visibleCombatant];
      combat.turnIndex = 0;

      const auditUrl = `/api/v1/combats/${combat.id}/audit`;
      const readAsPlayer = (url: string) => app.inject({ method: "GET", url, headers: { "x-user-id": "usr_demo_player" } });
      const audit = await readAsPlayer(auditUrl);
      const snapshot = await readAsPlayer("/api/v1/campaigns/camp_demo/snapshot");
      expect(snapshot.statusCode).toBe(200);
      expect(audit.statusCode).toBe(200);
      expect(snapshot.json().bundled.combatAudit).toEqual(audit.json());
      expect(audit.json()[0].after).toMatchObject({
        combatantCount: 1, combatants: [{ id: visibleCombatant.id, initiative: 17 }],
      });
      for (const value of [npcToken.id, hiddenCombatant.id, "Atomic Scout"]) {
        expect(audit.body).not.toContain(value);
        expect(snapshot.body).not.toContain(value);
      }
      const gmAudit = await app.inject({ method: "GET", url: auditUrl, headers: authHeaders });
      expect(gmAudit.json()[0].after.combatants).toContainEqual(expect.objectContaining({ hidden: true, tokenId: npcToken.id }));
      // Legacy rows omitted the hidden flag. Removed participants cannot
      // be verified against the live roster and must remain undisclosed.
      const row = store.state.auditLogs.find((row) => row.targetId === combat.id && row.action === "combat.started")!;
      const summary = structuredClone(gmAudit.json()[0].after);
      summary.activeCombatantId = hiddenCombatant.id;
      for (const participant of summary.combatants) delete participant.hidden;
      row.after = summary;
      const legacy = await readAsPlayer(auditUrl);
      expect(legacy.json()[0].after).not.toHaveProperty("activeCombatantId");
      expect(legacy.json()[0].after).not.toHaveProperty("turnIndex");
      expect(legacy.body).not.toContain(hiddenCombatant.id);

      const playerCombats = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/combats",
        headers: { "x-user-id": "usr_demo_player" }
      });
      expect(playerCombats.statusCode).toBe(200);
      expect(JSON.stringify(playerCombats.json())).not.toContain("Atomic Scout");
      expect(JSON.stringify(playerCombats.json())).not.toContain(hiddenCombatant.id);
      expect(playerCombats.json()[0].combatants).toEqual([expect.objectContaining({ tokenId: "tok_valen" })]);
      expect(playerCombats.json()[0].turnPresentation).toEqual({ nextCombatantId: visibleCombatant.id });

      const gmCombats = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/combats", headers: authHeaders });
      expect(gmCombats.statusCode).toBe(200);
      expect(gmCombats.json()[0].turnPresentation).toEqual({ currentCombatantId: hiddenCombatant.id, nextCombatantId: visibleCombatant.id });

      combat.combatants = [visibleCombatant, hiddenCombatant];
      const playerBeforeHiddenNext = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/combats", headers: { "x-user-id": "usr_demo_player" } });
      expect(playerBeforeHiddenNext.statusCode).toBe(200);
      expect(playerBeforeHiddenNext.json()[0].turnPresentation).toEqual({ currentCombatantId: visibleCombatant.id });

      const secret = hiddenCombatant.actorId!;
      const secondary = createTimestamped("action", {
        id: "secondary-impact", campaignId: combat.campaignId, combatId: combat.id, actorId: visibleCombatant.actorId!,
        actorName: "Adventurer", requestedByUserId: "usr_demo_gm", status: "confirmed" as const, rollId: "test",
        actionLabel: "Impact", targetActorIds: [], applyEffect: true, consumeResources: false,
        effects: [{ type: "damage", targetActorId: secret }], rolls: [], actorUpdates: [],
      });
      combat.actions = [secondary];
      const event = (action: string, after: unknown) => createTimestamped("audit", {
        campaignId: combat.campaignId, targetType: "combat", targetId: combat.id, actorType: "user" as const, action, after,
      });
      store.state.auditLogs.push(
        event("combat.rewardsDistributed", { reward: { recipientActorIds: [secret], note: "Secret share" } }),
        event("system.combatZone.applied", { source: { casterId: secret }, dice: [{ actorId: secret }] }),
        event("combat.defenseAnswered", { actionId: secondary.id }),
        event("combat.rewardsDistributed", { reward: { recipientActorIds: [visibleCombatant.actorId], note: "Public share" } }),
      );
      for (const url of [auditUrl, "/api/v1/campaigns/camp_demo/snapshot"]) {
        const player = await readAsPlayer(url);
        const data = url === auditUrl ? player.json() : player.json().bundled.combatAudit;
        const text = JSON.stringify(data);
        expect(text).toContain("Public share");
        expect(text).not.toContain(secret);
        expect(text).not.toContain("Secret share");
        expect(text).not.toContain(secondary.id);
      }
      const roster = await readAsPlayer("/api/v1/campaigns/camp_demo/combats");
      expect(roster.body).not.toContain(secondary.id);
      const manager = await app.inject({ url: auditUrl, headers: authHeaders });
      expect(manager.body).toContain("Secret share");
      expect(manager.body).toContain(secondary.id);

      const playerRolls = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/rolls",
        headers: { "x-user-id": "usr_demo_player" }
      });
      expect(playerRolls.statusCode).toBe(200);
      expect(JSON.stringify(playerRolls.json())).not.toContain("Atomic Scout");

      const playerChat = await app.inject({
        method: "GET",
        url: "/api/v1/chat/messages?campaignId=camp_demo",
        headers: { "x-user-id": "usr_demo_player" }
      });
      expect(playerChat.statusCode).toBe(200);
      expect(JSON.stringify(playerChat.json())).not.toContain("Atomic Scout");

      combat.combatants = [visibleCombatant];
      const history = await readAsPlayer(auditUrl);
      expect(history.body).toContain("Public share");
      for (const value of [secret, "Secret share", secondary.id]) expect(history.body).not.toContain(value);
      const afterRemoval = await readAsPlayer("/api/v1/campaigns/camp_demo/combats");
      expect(afterRemoval.statusCode).toBe(200);
      expect(afterRemoval.body).not.toContain(secondary.id);
      const reloaded = await readAsPlayer("/api/v1/campaigns/camp_demo/snapshot");
      expect(reloaded.statusCode).toBe(200);
      expect(JSON.stringify(reloaded.json().combats)).not.toContain(secondary.id);

      // Replacing the ledger on restore invalidates the index. Target IDs
      // alone never identify the campaign a viewer may read.
      store.state.auditLogs = [
        { ...event("combat.rewardsDistributed", { note: "Other table" }), campaignId: "elsewhere" },
        event("combat.rewardsDistributed", { note: "Restored share" }),
      ];
      const restored = await readAsPlayer(auditUrl);
      expect(restored.json()).toHaveLength(1);
      expect(restored.body).toContain("Restored share");
      expect(restored.body).not.toContain("Other table");
    } finally {
      await app.close();
    }
  });

  it("rejects patching a second combat active in the same campaign", async () => {
    const store = new MemoryStateStore();
    const active = createTimestamped("cmb", { campaignId: "camp_demo", active: true, turnIndex: 0, round: 1, combatants: [] });
    const previous = { ...active, id: "previous", active: false };
    store.state.combats.push(active, previous);
    const app = await buildApp({ store });
    try {
      const result = await app.inject({ method: "PATCH", url: "/api/v1/combats/previous",
        headers: { ...authHeaders, "idempotency-key": "resume-old-combat" },
        payload: { active: true, expectedUpdatedAt: previous.updatedAt },
      });
      expect(result.statusCode).toBe(409);
      expect(store.state.combats.filter((row) => row.active)).toEqual([active]);
    } finally {
      await app.close();
    }
  });

  it("rejects stale or invalid reviewed participants without committing partial state", async () => {
    const store = new MemoryStateStore();
    const { scene, npcToken } = addAtomicCombatFixtures(store);
    const app = await buildApp({ store });
    const before = {
      combats: structuredClone(store.state.combats),
      rolls: structuredClone(store.state.rolls),
      chat: structuredClone(store.state.chat),
      combatAuditCount: store.state.auditLogs.filter((log) => log.action.startsWith("combat.")).length
    };

    try {
      const invalid = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers: { ...authHeaders, "idempotency-key": "combat-start-invalid-manual" },
        payload: {
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
          sceneId: scene.id,
          participants: [
            { tokenId: npcToken.id, initiativeMode: "server" },
            { tokenId: "tok_valen", initiativeMode: "manual" }
          ]
        }
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().message).toContain("Manual initiative is required for Valen Ash");
      expect(store.state.combats).toEqual(before.combats);
      expect(store.state.rolls).toEqual(before.rolls);
      expect(store.state.chat).toEqual(before.chat);
      expect(store.state.auditLogs.filter((log) => log.action.startsWith("combat."))).toHaveLength(before.combatAuditCount);

      const wrongScene = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers: { ...authHeaders, "idempotency-key": "combat-start-missing-scene" },
        payload: {
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
          sceneId: "scn_missing",
          participants: [{ tokenId: "tok_valen", initiativeMode: "manual", initiative: 12 }]
        }
      });
      expect(wrongScene.statusCode).toBe(404);

      const invalidServerRoll = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/combats/start",
        headers: { ...authHeaders, "idempotency-key": "combat-start-invalid-server-roll" },
        payload: {
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt,
          sceneId: scene.id,
          participants: [{ tokenId: "tok_valen", initiativeMode: "server" }]
        }
      });
      expect(invalidServerRoll.statusCode).toBe(400);
      expect(invalidServerRoll.json().message).toContain("only available for linked NPCs and monsters");
      expect(store.state.combats).toEqual(before.combats);
      expect(store.state.rolls).toEqual(before.rolls);
      expect(store.state.chat).toEqual(before.chat);
      expect(store.state.auditLogs.filter((log) => log.action.startsWith("combat."))).toHaveLength(before.combatAuditCount);
    } finally {
      await app.close();
    }
  });
});
