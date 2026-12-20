import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import type { EngineEvent } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaign = "/api/v1/campaigns/camp_demo";
const targeted = { visibility: "specific_players", visibleToUserIds: [player] };

async function harness() {
  const store = new MemoryStateStore();
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
  const socket = new Socket();
  const peer = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
  const messages: EngineEvent[] = [];
  peer.on("message", (raw: unknown) => messages.push(JSON.parse(String(raw))));
  const events = (type: string) => messages.filter((event) => event.type === type);
  const headers = () => ({ "x-user-id": gm, "idempotency-key": randomUUID() });
  const create = async (resource: "journal" | "handouts", audience: object) => {
    const response = await app.inject({
      method: "POST", url: campaign + "/" + resource, headers: headers(),
      payload: {
        title: "The red watch", body: "First draft", ...audience,
        ...(resource === "handouts" && { expectedUpdatedAt: store.state.campaigns.find(({ id }) => id === "camp_demo")!.updatedAt })
      }
    });
    expect(response.statusCode, response.body).toBe(200);
    const entry = response.json() as { id: string; updatedAt: string };
    return { ...entry, url: "/api/v1/" + resource + "/" + entry.id };
  };
  const get = (url: string) => app.inject({ method: "GET", url, headers: { "x-user-id": player } });
  const read = (url: string) => app.inject({
    method: "POST", url: url + "/read", headers: { "x-user-id": player, "idempotency-key": "repeat-read" }
  });
  const patch = async (url: string, expectedUpdatedAt: string, changes: object, status = 200) => {
    const response = await app.inject({ method: "PATCH", url, headers: headers(), payload: { expectedUpdatedAt, ...changes } });
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  return {
    create, get, read, patch, events, store, app, headers,
    close: async () => { peer.terminate(); socket.destroy(); await app.close(); }
  };
}

function expectAnonymousRefresh(event: EngineEvent, id: string) {
  expect(event.payload).toEqual({ refreshRequired: true });
  expect(event).not.toHaveProperty("targetId");
  expect(event).not.toHaveProperty("actorUserId");
  expect(JSON.stringify(event)).not.toContain(id);
}

it("keeps opens specific to the reader and current edition, including during retries and audience edits", async () => {
  const { create, get, patch, events, app, store, headers, close } = await harness();
  try {
    const spoofed = await app.inject({
      method: "POST", url: campaign + "/handouts", headers: headers(),
      payload: { title: "Pretend read", body: "Test", visibility: "public", readByUserIds: [player],
        expectedUpdatedAt: store.state.campaigns.find(({ id }) => id === "camp_demo")!.updatedAt }
    });
    expect(spoofed.statusCode).toBe(400);
    expect(store.state.handouts.some((item) => item.title === "Pretend read")).toBe(false);
    const { id, url, updatedAt } = await create("handouts", { visibility: "public" });
    const opens = () => store.state.handouts.find((entry) => entry.id === id)?.readByUserIds;
    const acknowledge = (user: string, expectedUpdatedAt: string, extra?: object) => app.inject({
      method: "POST", url: url + "/read", headers: { "x-user-id": user, "idempotency-key": "repeat-read" },
      payload: { expectedUpdatedAt, ...extra }
    });
    expect(opens()).toEqual([]);
    expect((await acknowledge(player, updatedAt, { userId: gm })).statusCode).toBe(400);
    expect((await acknowledge(gm, updatedAt)).json().readByUserIds).toEqual([gm]);
    await expect.poll(() => events("handout.updated").length).toBe(1);
    expect(events("handout.updated")[0]!).not.toHaveProperty("actorUserId");
    expect(events("handout.updated")[0]?.payload).toMatchObject({ readByUserIds: [] });
    expect((await get(url)).json().readByUserIds).toEqual([]);
    expect((await get(campaign + "/snapshot")).json().handouts).toContainEqual(expect.objectContaining({ id, readByUserIds: [] }));
    expect((await acknowledge(player, updatedAt)).json().readByUserIds).toEqual([player]);
    expect((await acknowledge(player, updatedAt)).json().readByUserIds).toEqual([player]);
    expect(opens()).toEqual([gm, player]);
    await patch(url, updatedAt, { tags: ["letter"], readByUserIds: [] }, 400);
    const filed = await patch(url, updatedAt, { tags: ["letter"] });
    expect(filed.readByUserIds).toEqual([gm, player]);
    await patch(url, filed.updatedAt, { title: "Letter 2", readByUserIds: [gm, player] }, 400);
    const revised = await patch(url, filed.updatedAt, { title: "Letter 2" });
    expect(opens()).toEqual([]);
    expect((await acknowledge(player, filed.updatedAt)).statusCode).toBe(409);
    expect(opens()).toEqual([]);
    expect((await acknowledge(player, revised.updatedAt)).statusCode).toBe(200);
    expect(opens()).toEqual([player]);
    const privateCopy = await patch(url, revised.updatedAt, { visibility: "gm_only" });
    expect(opens()).toEqual([]);
    expect((await acknowledge(player, revised.updatedAt)).statusCode).toBe(404);
    const reshared = await patch(url, privateCopy.updatedAt, targeted);
    expect(reshared.readByUserIds).toEqual([]);
    expect((await acknowledge(player, reshared.updatedAt)).statusCode).toBe(200);
    await patch(url, reshared.updatedAt, { body: "The second edition" });
    expect(opens()).toEqual([]);
  } finally {
    await close();
  }
});

it.each(["journal", "handouts"] as const)("invalidates unpinned %s access without disclosing private revisions, then projects a fresh grant", async (resource) => {
  const { create, get, read, patch, events, app, headers, close } = await harness();
  const updated = () => events(resource === "journal" ? "journal.updated" : "handout.updated");
  try {
    const { id, url, updatedAt } = await create(resource, targeted);
    expect((await get(url)).json().body).toBe("First draft");
    if (resource === "handouts") {
      expect((await read(url)).json().readByUserIds).toEqual([player]);
      expect((await read(url)).json().readByUserIds).toEqual([player]);
      await expect.poll(() => updated().length).toBe(1);
    }

    const start = updated().length;
    const hidden = await patch(url, updatedAt, { visibility: "gm_only", body: "The hidden patron" });
    expect(hidden.visibleToUserIds).toEqual([]);
    await expect.poll(() => updated().length).toBe(start + 1);
    expectAnonymousRefresh(updated()[start]!, id);
    expect((await get(url)).statusCode).toBe(404);
    if (resource === "handouts") expect((await read(url)).statusCode).toBe(404);

    await patch(url, updatedAt, targeted, 409);
    await patch(url, hidden.updatedAt, { visibility: "specific_players" }, 400);
    const revision = await patch(url, hidden.updatedAt, { body: "Private again" });
    const shared = await patch(url, revision.updatedAt, { ...targeted, body: "Sunrise" });
    await expect.poll(() => updated().length).toBe(start + 2);
    expect(updated().at(-1)?.payload).toMatchObject({ id, body: "Sunrise" });
    expect((await get(url)).json().body).toBe("Sunrise");
    if (resource === "handouts") {
      expect((await read(url)).json().body).toBe("Sunrise");
    } else {
      const review = await app.inject({
        method: "POST", url: url + "/canon-review", headers: headers(),
        payload: { expectedUpdatedAt: shared.updatedAt, status: "canonical", note: "Private review" }
      });
      expect(review.statusCode, review.body).toBe(200);
      await expect.poll(() => updated().length).toBe(start + 3);
      expect((await get(url)).json()).not.toHaveProperty("canonReviewNote");
      expect(updated().at(-1)?.payload).not.toHaveProperty("revisions");
    }
    expect(JSON.stringify(updated())).not.toMatch(/hidden patron|Private again|Private review/);
  } finally {
    await close();
  }
});

it("refreshes both character audiences on ownership changes, even without a pin", async () => {
  const { create, get, patch, events, store, close } = await harness();
  try {
    const actor = store.state.actors.find(({ id }) => id === "act_valen")!;
    const audience = { visibility: "specific_characters", visibleToActorIds: [actor.id] };
    const journal = await create("journal", audience);
    const handout = await create("handouts", audience);
    const access = async () => [(await get(journal.url)).statusCode, (await get(handout.url)).statusCode];
    expect(await access()).toEqual([200, 200]);
    for (const [index, ownerUserId] of [gm, player].entries()) {
      await patch("/api/v1/actors/" + actor.id, actor.updatedAt, { ownerUserId });
      await expect.poll(() => events("actor.updated").length).toBe(index + 1);
      expectAnonymousRefresh(events("actor.updated")[index]!, actor.id);
      expect(await access()).toEqual(ownerUserId === player ? [200, 200] : [404, 404]);
    }
  } finally {
    await close();
  }
});
