import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { emptyState } from "@open-tabletop/core";
import { buildApp } from "./app.js";
import { FileStateStore, MemoryStateStore } from "./store.js";

const token = "scim-integration-token";
const authorization = `Bearer ${token}`;

describe("durable SCIM idempotency", () => {
  const previousToken = process.env.OTTE_SCIM_BEARER_TOKEN;

  beforeEach(() => {
    process.env.OTTE_SCIM_BEARER_TOKEN = token;
  });

  afterEach(() => {
    if (previousToken === undefined) delete process.env.OTTE_SCIM_BEARER_TOKEN;
    else process.env.OTTE_SCIM_BEARER_TOKEN = previousToken;
  });

  it("supports SCIM media and unconditioned provisioning with bounded, fail-closed list filters", async () => {
    const store = new MemoryStateStore(emptyState());
    const app = await buildApp({ store });
    const prefix = "/api/v1/scim/v2/";
    const headers = { authorization, accept: "application/scim+json" };
    const send = (method: "POST" | "PATCH" | "PUT", path: string, payload: object) => app.inject({
      method, url: prefix + path, headers: { ...headers, "content-type": "application/scim+json; charset=utf-8" }, payload,
    });
    const list = (collection: string, filter: string, count = 100) => app.inject({
      method: "GET", headers, url: prefix + collection, query: { filter, count: String(count) },
    });
    try {
      const created = await send("POST", "Users", { userName: "alpha@example.test", displayName: "A and B" });
      expect(created.statusCode, created.body).toBe(201);
      expect(created.headers["content-type"]).toContain("application/scim+json");
      const path = "Users/" + created.json().id;
      expect((await send("POST", "Users", { userName: "beta@example.test" })).statusCode).toBe(201);
      const changed = await send("PATCH", path, { Operations: [{ op: "Replace", path: "active", value: false }] });
      expect(changed.statusCode, changed.body).toBe(200);
      const filter = 'userName co "@EXAMPLE" and active eq false and displayName eq "A and B"';
      const result = await list("Users", filter);
      expect(result.json(), result.body).toMatchObject({ totalResults: 1, Resources: [{ userName: "alpha@example.test" }] });
      expect((await list("Users", filter, 0)).json()).toMatchObject({ totalResults: 1, itemsPerPage: 0, Resources: [] });
      for (const bad of ['unknown eq "a"', 'userName eq "a" or', "name", 'active co "a"', 'displayName eq "unterminated']) {
        const invalid = await list("Users", bad);
        expect(invalid.statusCode, invalid.body).toBe(400);
        expect(invalid.json().scimType).toBe("invalidFilter");
      }
      const group = await send("POST", "Groups", { displayName: "Blue team", externalId: "team-12" });
      expect(group.statusCode, group.body).toBe(201);
      expect((await list("Groups", 'displayName co "blue" and externalId eq "team-12"')).json().totalResults).toBe(1);
      expect((await list("Groups", 'displayName co "red"')).json().totalResults).toBe(0);
      const groupPath = "Groups/" + group.json().id;
      expect((await send("PUT", groupPath, { displayName: "Blue" })).statusCode).toBe(200);
      expect((await app.inject({ method: "DELETE", url: prefix + groupPath, headers })).statusCode).toBe(204);
      expect((await app.inject({ method: "POST", url: "/api/v1/auth/login",
        headers: { "content-type": "application/scim+json" }, payload: {} })).statusCode).toBe(415);
    } finally { await app.close(); }
  });

  it("replays a persisted user creation after a full app and file-store restart", async () => {
    const directory = mkdtempSync(join(tmpdir(), "otte-scim-replay-"));
    const statePath = join(directory, "state.json");
    const request = {
      method: "POST" as const,
      url: "/api/v1/scim/v2/Users",
      headers: { authorization, "idempotency-key": "restart-user-create" },
      payload: { userName: "restart@example.test", displayName: "Restart User", active: true },
    };
    let firstStore: FileStateStore | undefined;
    let secondStore: FileStateStore | undefined;
    try {
      firstStore = new FileStateStore(statePath, { seedDemo: false });
      const firstApp = await buildApp({ store: firstStore });
      const first = await firstApp.inject(request);
      expect(first.statusCode).toBe(201);
      expect(first.headers.etag).toMatch(/^"scim-sha256-[a-f0-9]{64}"$/);
      expect(firstStore.state.users).toHaveLength(1);
      expect(firstStore.state.idempotencyRecords).toHaveLength(1);
      expect(firstStore.state.idempotencyRecords[0]?.userId).toMatch(/^scim:[a-f0-9]{64}$/);
      await firstApp.close();
      firstStore.close();
      firstStore = undefined;

      secondStore = new FileStateStore(statePath, { seedDemo: false });
      const secondApp = await buildApp({ store: secondStore });
      const replay = await secondApp.inject(request);
      expect(replay.statusCode).toBe(201);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.headers.etag).toBe(first.headers.etag);
      expect(replay.headers.location).toBe(first.headers.location);
      expect(replay.json()).toEqual(first.json());
      expect(secondStore.state.users).toHaveLength(1);
      await secondApp.close();
      secondStore.close();
      secondStore = undefined;
    } finally {
      firstStore?.close();
      secondStore?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 15_000);

  it("replays exact group mutations, binds replay to If-Match, and never mutates on stale validators", async () => {
    const store = new MemoryStateStore(emptyState());
    const app = await buildApp({ store });
    const createRequest = {
      method: "POST" as const,
      url: "/api/v1/scim/v2/Groups",
      headers: { authorization, "idempotency-key": "group-create" },
      payload: { displayName: "Operators", members: [] },
    };
    const created = await app.inject(createRequest);
    const createReplay = await app.inject(createRequest);
    expect(created.statusCode).toBe(201);
    expect(createReplay.statusCode).toBe(201);
    expect(createReplay.headers["idempotency-replayed"]).toBe("true");
    expect(createReplay.headers.etag).toBe(created.headers.etag);
    expect(createReplay.headers.location).toBe(created.headers.location);
    expect(store.state.scimGroups).toHaveLength(1);

    const groupId = created.json().id as string;
    const originalEtag = created.headers.etag!;
    const patchRequest = {
      method: "PATCH" as const,
      url: `/api/v1/scim/v2/Groups/${groupId}`,
      headers: { authorization, "idempotency-key": "group-patch", "if-match": originalEtag },
      payload: { Operations: [{ op: "replace", path: "displayName", value: "Operators Updated" }] },
    };
    const patched = await app.inject(patchRequest);
    const patchReplay = await app.inject(patchRequest);
    expect(patched.statusCode).toBe(200);
    expect(patchReplay.statusCode).toBe(200);
    expect(patchReplay.headers["idempotency-replayed"]).toBe("true");
    expect(patchReplay.headers.etag).toBe(patched.headers.etag);
    expect(store.state.scimGroups[0]?.displayName).toBe("Operators Updated");

    const changedValidatorSameKey = await app.inject({ ...patchRequest, headers: { ...patchRequest.headers, "if-match": patched.headers.etag! } });
    expect(changedValidatorSameKey.statusCode).toBe(409);
    const staleNewKey = await app.inject({ ...patchRequest, headers: { ...patchRequest.headers, "idempotency-key": "group-patch-stale" } });
    expect(staleNewKey.statusCode).toBe(412);
    expect(store.state.scimGroups[0]?.displayName).toBe("Operators Updated");

    const deleteRequest = {
      method: "DELETE" as const,
      url: `/api/v1/scim/v2/Groups/${groupId}`,
      headers: { authorization, "idempotency-key": "group-delete", "if-match": patched.headers.etag! },
    };
    const removed = await app.inject(deleteRequest);
    const removeReplay = await app.inject(deleteRequest);
    expect(removed.statusCode).toBe(204);
    expect(removeReplay.statusCode).toBe(204);
    expect(removeReplay.headers["idempotency-replayed"]).toBe("true");
    expect(store.state.scimGroups).toHaveLength(0);
    await app.close();
  });
});
