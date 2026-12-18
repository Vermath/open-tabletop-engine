import { createTimestamped, type Actor, type CalculationOverride } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const playerId = "usr_demo_player";
const privateNote = "Private armor history";
const staleDate = "2000-01-01T00:00:00.000Z";

it("respects private-sheet access on stale, successful, and repeated calculation changes", async () => {
  const store = new MemoryStateStore();
  const actor: Actor = createTimestamped("act", {
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "character",
    name: "Shield bearer",
    data: { attributes: { dexterity: 14 }, armorClass: 15, notes: privateNote },
    permissions: {},
  });
  store.state.actors.push(actor);
  store.state.permissionGrants.push(
    createTimestamped("grant", {
      subjectType: "user" as const,
      subjectId: playerId,
      campaignId: actor.campaignId,
      permissions: ["actor.update"],
    }),
  );
  const app = await buildApp({ store });
  const currentActor = () => store.state.actors.find((entry) => entry.id === actor.id)!;
  const route = `/api/v1/campaigns/${actor.campaignId}/actors/${actor.id}/calculation-overrides`;
  const initialRevision = actor.updatedAt;
  const create = (key: string, expectedActorUpdatedAt = initialRevision) =>
    app.inject({
      method: "POST",
      url: route,
      headers: { "x-user-id": playerId, "idempotency-key": key },
      payload: { fieldId: "armor-class", source: "gm_manual", effectiveValue: 18, reason: privateNote, expectedActorUpdatedAt },
    });
  const denied = (result: { statusCode: number; body: string }) => {
    expect(result.statusCode).toBe(403);
    expect(result.body).not.toContain(privateNote);
    expect(result.body).not.toContain("baseValue");
  };

  try {
    denied(await create("denied-stale", staleDate));
    denied(await create("denied-current"));
    expect(store.state.calculationOverrides).toHaveLength(0);
    expect(currentActor().updatedAt).toBe(initialRevision);

    currentActor().ownerUserId = playerId;
    const created = await create("as-owner");
    expect(created.statusCode, created.body).toBe(201);
    const override = created.json() as CalculationOverride;
    expect(override).toMatchObject({ baseValue: 12, effectiveValue: 18, reason: privateNote, createdByUserId: playerId });
    expect((await create("as-owner")).headers["idempotency-replayed"]).toBe("true");

    const updatedRevision = currentActor().updatedAt;
    const clear = (key: string, expectedUpdatedAt = override.updatedAt, expectedActorUpdatedAt = updatedRevision) =>
      app.inject({
        method: "POST",
        url: `/api/v1/calculation-overrides/${override.id}/clear`,
        headers: { "x-user-id": playerId, "idempotency-key": key },
        payload: { reason: "Resolved at the table", expectedUpdatedAt, expectedActorUpdatedAt },
      });
    currentActor().ownerUserId = "usr_demo_gm";
    denied(await create("as-owner"));
    denied(await clear("denied-stale-override", staleDate));
    denied(await clear("denied-stale-actor", override.updatedAt, staleDate));
    denied(await clear("denied-clear"));
    expect(store.state.calculationOverrides).toEqual([override]);
    expect(currentActor().updatedAt).toBe(updatedRevision);

    currentActor().permissions[playerId] = ["actor.readPrivate"];
    const stale = await clear("allowed-stale", staleDate);
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json()).toMatchObject({ code: "stale_write", current: { id: override.id, reason: privateNote } });
    const cleared = await clear("shared-sheet");
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json()).toMatchObject({ id: override.id, clearedByUserId: playerId });
    expect((await clear("shared-sheet")).headers["idempotency-replayed"]).toBe("true");

    delete currentActor().permissions[playerId];
    denied(await clear("shared-sheet"));
    expect(store.state.auditLogs.filter((entry) => entry.targetId === override.id).map((entry) => entry.action)).toEqual([
      "calculation.override.create",
      "calculation.override.clear",
    ]);
  } finally {
    await app.close();
  }
});
