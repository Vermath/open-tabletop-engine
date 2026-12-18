import { createTimestamped, type Combat, type DndRulesMutation, type DndRulesMutationUndoResult, type Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const editor = "usr_demo_player";
const campaignId = "camp_demo";
const headers = (key: string) => ({ "x-user-id": editor, "idempotency-key": "sheet-" + key });

function editorWithPrivateTarget() {
  const store = new MemoryStateStore();
  const target = store.state.actors.find((actor) => actor.id === "act_valen")!;
  target.ownerUserId = gm;
  store.state.permissionGrants.push(createTimestamped("grant", {
    campaignId, subjectType: "user" as const, subjectId: editor, permissions: ["actor.update", "combat.manage"],
  }));
  return { store, target };
}

describe("D&D rules mutation visibility", () => {
  it("requires access to private vitals for adjustments and retries while honoring direct sheet sharing", async () => {
    const { store, target } = editorWithPrivateTarget();
    const app = await buildApp({ store });
    const expectedActorUpdatedAt = target.updatedAt;
    const adjust = (key: string) => app.inject({
      method: "POST", url: `/api/v1/campaigns/${campaignId}/systems/dnd-5e-srd/actors/${target.id}/combat-vitals`,
      headers: headers(key), payload: { kind: "healing", amount: 1, expectedActorUpdatedAt },
    });
    try {
      const denied = await adjust("blind");
      expect(denied.statusCode).toBe(403);
      expect(denied.body).toContain("actor.readPrivate");
      expect(denied.body).not.toContain("adjustment");
      expect(target.updatedAt).toBe(expectedActorUpdatedAt);
      target.permissions[editor] = ["actor.readPrivate"];
      const applied = await adjust("shared");
      expect(applied.statusCode, applied.body).toBe(200);
      expect(applied.json().adjustment).toMatchObject({ appliedAmount: 1 });
      expect((await adjust("shared")).headers["idempotency-replayed"]).toBe("true");
      delete target.permissions[editor];
      const revoked = await adjust("shared");
      expect(revoked.statusCode).toBe(403);
      expect(revoked.body).not.toContain("adjustment");
      expect(store.state.dndRulesMutations).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it.each([false, true])("projects the restored rows and undo history together when initial private access is %s", async (shared) => {
    const { store, target } = editorWithPrivateTarget();
    if (shared) target.permissions[editor] = ["actor.readPrivate"];
    const revision = "2026-01-01T00:00:00.000Z";
    const item: Item = createTimestamped("item", {
      campaignId, actorId: target.id, systemId: target.systemId, name: "Private wand", type: "gear", data: { charges: 1 },
    });
    store.state.items.push(item);
    const combat: Combat = createTimestamped("combat", {
      campaignId, active: true, round: 1, turnIndex: 0,
      combatants: [{ id: "cmb_target", tokenId: "tok_valen", actorId: target.id, name: target.name, initiative: 12, defeated: false }],
    });
    store.state.combats.push(combat);
    const beforeCombat = structuredClone(combat);
    beforeCombat.combatants[0]!.conditions = ["poisoned"];
    const mutation: DndRulesMutation = createTimestamped("drmut", {
      campaignId, kind: "action" as const, preparedPreviewKey: "prepared", committedByUserId: gm, status: "applied" as const,
      roots: {
        actors: [{ actorId: target.id, before: { revision, data: { ...target.data, backstory: "Ancient pact" } }, afterRevision: target.updatedAt }],
        items: [{ itemId: item.id, before: { revision, data: { charges: 2, inscription: "Dragon tongue" } }, afterRevision: item.updatedAt }],
        combat: { combatId: combat.id, before: beforeCombat, afterRevision: combat.updatedAt },
      },
    });
    store.state.dndRulesMutations.push(mutation);
    const app = await buildApp({ store });
    const payload = {
      expectedActorUpdatedAt: { [target.id]: target.updatedAt }, expectedItemUpdatedAt: { [item.id]: item.updatedAt }, expectedCombatUpdatedAt: combat.updatedAt,
    };
    const undo = (key = "reviewed-undo") => app.inject({
      method: "POST", url: `/api/v1/campaigns/${campaignId}/dnd/rules-mutations/${mutation.id}/undo`,
      headers: headers(key), payload,
    });
    function privateFieldsHidden(response: DndRulesMutationUndoResult) {
      expect(response.actors[0]).toMatchObject({ id: target.id, redacted: true, data: {} });
      expect(response.items[0]).toMatchObject({ id: item.id, redacted: true, data: {} });
      expect(response.mutation.roots.actors[0]!.before.data).toEqual({});
      expect(response.mutation.roots.items[0]!.before.data).toEqual({});
      expect(response.mutation.roots.combat?.before.combatants[0]).not.toHaveProperty("conditions");
      expect(response.combat?.combatants[0]).not.toHaveProperty("conditions");
      expect(JSON.stringify(response)).not.toMatch(/Ancient pact|Private wand|Dragon tongue|poisoned/);
    }
    try {
      const previous = item.updatedAt;
      item.updatedAt = new Date(Date.parse(previous) + 1).toISOString();
      const stale = await undo("stale-undo");
      expect(stale.statusCode, stale.body).toBe(409);
      expect(stale.body.includes("Private wand")).toBe(shared);
      item.updatedAt = previous;
      const applied = await undo();
      expect(applied.statusCode, applied.body).toBe(200);
      const result = applied.json<DndRulesMutationUndoResult>();
      expect(result.undone).toBe(true);
      if (shared) {
        expect(result.mutation.roots.actors[0]!.before.data.backstory).toBe("Ancient pact");
        expect(result.mutation.roots.items[0]!.before.data.inscription).toBe("Dragon tongue");
        expect(result.mutation.roots.combat?.before.combatants[0]?.conditions).toEqual(["poisoned"]);
      } else {
        privateFieldsHidden(result);
      }
      delete target.permissions[editor];
      const replay = await undo();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      privateFieldsHidden(replay.json<DndRulesMutationUndoResult>());
      expect(store.state.dndRulesMutations[0]!.roots.actors[0]!.before.data.backstory).toBe("Ancient pact");
      expect(target.data.backstory).toBe("Ancient pact");
      expect(item.data.inscription).toBe("Dragon tongue");
      expect(store.state.auditLogs.filter((entry) => entry.action === "dnd.rulesMutationUndone")).toHaveLength(1);
    } finally {
      await app.close();
    }
  });
});
