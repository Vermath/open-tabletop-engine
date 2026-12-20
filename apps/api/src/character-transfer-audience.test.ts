import { createTimestamped, type CharacterTransfer } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const player = "usr_demo_player";
const campaign = "camp_demo";
const route = "/api/v1/campaigns/" + campaign;

function transfer(id: string, day: number, fields: Partial<CharacterTransfer>): CharacterTransfer {
  const createdAt = "2026-01-0" + day + "T00:00:00.000Z";
  return {
    id, campaignId: campaign, actorId: "actor_" + id, actorUpdatedAt: createdAt,
    fromUserId: "original", toUserId: "recipient", initiatedByUserId: "usr_demo_gm",
    createdAt, updatedAt: createdAt, status: "pending", ...fields,
  };
}

it("uses actor management and participation to filter both transfer rows and history counts", async () => {
  const store = new MemoryStateStore();
  store.state.characterTransfers.push(
    transfer("sent", 1, { fromUserId: player }),
    transfer("received", 2, { toUserId: player }),
    transfer("started", 3, { initiatedByUserId: player }),
    transfer("unrelated", 4, {}),
    transfer("elsewhere", 5, { toUserId: player, campaignId: "other_campaign" }),
  );
  const member = store.state.members.find(row => row.userId === player && row.campaignId === campaign)!;
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  const get = async (path: string, status = 200) => {
    const response = await app.inject({ method: "GET", url: route + path, headers: { "x-user-id": player } });
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  const compare = async (expected: string[]) => {
    const direct = await get("/character-transfers") as CharacterTransfer[];
    expect(direct.map(row => row.id)).toEqual(expected);
    const snapshot = await get("/snapshot");
    expect(snapshot.characterTransfers).toEqual(direct);
    expect(snapshot.history.collections.characterTransfers.total).toBe(expected.length);
  };
  try {
    // An assistant GM manages actors, even without campaign.update.
    member.role = "assistant_gm";
    await compare(["unrelated", "started", "received", "sent"]);

    member.role = "player";
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: campaign, subjectType: "user" as const, subjectId: player, permissions: ["campaign.update"],
    }));
    await compare(["started", "received", "sent"]);
    const bounded = await get("/snapshot?historyLimit=1");
    expect(bounded.characterTransfers).toMatchObject([{ id: "started" }]);
    expect(bounded.history.collections.characterTransfers).toEqual({ total: 3, returned: 1, truncated: true });

    // No actor.read, even for a transfer recipient with an explicit actor.update grant.
    store.state.members = store.state.members.filter(row => row.id !== member.id);
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: campaign, subjectType: "user" as const, subjectId: player, permissions: ["campaign.read", "actor.update"],
    }));
    await get("/character-transfers", 403);
    const restricted = await get("/snapshot");
    expect(restricted.characterTransfers).toEqual([]);
    expect(restricted.history.collections.characterTransfers.total).toBe(0);
  } finally {
    await app.close();
  }
});
