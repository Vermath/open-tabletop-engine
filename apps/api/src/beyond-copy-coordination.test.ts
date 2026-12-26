import type { BeyondCopyFile } from "@open-tabletop/api-contracts";
import { seedState } from "@open-tabletop/core";
import fastify from "fastify";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate, setTimeout } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { createBeyondCopier } from "./beyond-copies.js";
import { campaign, campaignId, gm, player } from "./fixtures/area-spells.js";
import { beyondCookieForTests as cookie, beyondStandIn } from "./fixtures/beyond.js";
import { createOrganizationMember, createOrganizationWorkspace, createUserSession } from "./request-access.js";
import { DurableMutationCoordinator } from "./request-durability.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";

type Codec = "gzip" | "gunzip";
const compression = vi.hoisted(() => ({
  calls: [] as Codec[],
  hold: undefined as Codec | undefined,
  resume: undefined as (() => void) | undefined,
}));

// Let the real codec finish. Delay delivery of one result until another action has run.
vi.mock("node:zlib", async (original) => {
  const zlib = await original<typeof import("node:zlib")>();
  const track = (codec: Codec) => (...args: unknown[]) => {
    compression.calls.push(codec);
    if (compression.hold === codec) {
      compression.hold = undefined;
      const done = args.pop() as (...values: unknown[]) => void;
      args.push((...values: unknown[]) => { compression.resume = () => done(...values); });
    }
    return Reflect.apply(zlib[codec], zlib, args);
  };
  return { ...zlib, gzip: track("gzip"), gunzip: track("gunzip") };
});

function resume() {
  const done = compression.resume;
  compression.resume = undefined;
  done?.();
}

const waitForPause = () => vi.waitFor(() => expect(compression.resume).toBeDefined(), { timeout: 5_000, interval: 5 });
const close: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  compression.hold = undefined;
  resume();
  while (close.length) await close.pop()!();
  compression.calls.length = 0;
  vi.restoreAllMocks();
});

const pack = (value: unknown) => gzipSync(JSON.stringify(value)).toString("base64");
function file(...ids: number[]): BeyondCopyFile {
  return {
    format: "open-tabletop-dndbeyond-copy", version: 1, copiedAt: "2026-01-01T00:00:00Z", names: pack({}),
    books: ids.map((sourceId) => ({ sourceId, name: "Book " + sourceId, data: pack([{ kind: "feat", name: "Feat " + sourceId, data: { id: sourceId } }]) })),
  };
}

function signInProvider() {
  return { id: "test", label: "Test", startSignIn: vi.fn(async () => undefined), async *stream() { throw new Error("Unexpected model call"); } };
}

async function table(remote = beyondStandIn()) {
  const store = new MemoryStateStore(seedState());
  const flush = vi.spyOn(store, "flush");
  const aiProvider = signInProvider();
  const app = await buildApp({ store, aiProvider, rateLimit: { enabled: false }, beyond: { fetch: remote.fetch, pauseMs: 0 }, requestLogStream: { write() {} } });
  const closing = vi.fn(async () => {});
  app.addHook("preClose", closing);
  close.push(() => app.close());
  await app.ready();
  const url = campaign + "/dnd/beyond-copy";
  const upload = async (payload: BeyondCopyFile, key: string = randomUUID(), user = gm) =>
    app.inject({ method: "POST", url: url + "/file", headers: { "x-user-id": user, "idempotency-key": "test-upload-" + key }, payload });
  const scene = async () => app.inject({
    method: "POST", url: campaign + "/scenes", headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
    payload: { name: "Unrelated", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
  });
  const actions = () => store.state.auditLogs.filter((row) => row.action.startsWith("dnd.beyond_copy.")).map((row) => row.action);
  const session = (userId = gm) => {
    const { session, token } = createUserSession(store, userId);
    session.lastSeenAt = "2020-01-01T00:00:00.000Z";
    store.save();
    store.flush();
    return { session, token, headers: { authorization: "Bearer " + token, "idempotency-key": randomUUID() } };
  };
  return { app, store, url, upload, scene, actions, flush, session, closing, startSignIn: aiProvider.startSignIn };
}

describe("D&D Beyond upload coordination", () => {
  async function storageTable() {
    const directory = await mkdtemp(join(tmpdir(), "beyond-recovery-"));
    const store = new SqliteStateStore(join(directory, "state.sqlite"), { seedDemo: true });
    close.push(async () => {
      store.close();
      await rm(directory, { recursive: true, force: true });
    });
    store.state.users.find(user => user.id === gm)!.serverAdmin = true;
    store.state.assets = [];
    const { token } = createUserSession(store, gm);
    store.save();
    store.flush();
    const aiProvider = signInProvider();
    const app = await buildApp({
      store, aiProvider, seedDemoPresentation: false, uploadDir: join(directory, "media"), pluginRoot: join(directory, "plugins"),
      rateLimit: { enabled: false }, requestLogStream: { write() {} },
    });
    close.push(() => app.close());
    const post = async (url: string, payload: object | undefined, key: string = randomUUID(), session = token) => app.inject({
      method: "POST", url, headers: { authorization: "Bearer " + session, "idempotency-key": key }, payload,
    });
    return { store, post, startSignIn: aiProvider.startSignIn };
  }

  it.each([true, false])("orders a backup and sign-in sharing an upload key (valid upload %s)", async valid => {
    const { store, post, startSignIn } = await storageTable();
    const { token } = createUserSession(store, gm);
    const { token: third } = createUserSession(store, gm);
    store.save();
    store.flush();
    const key = randomUUID(), payload = file(501);
    if (!valid) payload.names = "AAAA";
    const path = campaign + "/dnd/beyond-copy/file";
    compression.hold = "gunzip";
    const upload = post(path, payload, key);
    await waitForPause();
    const backupPath = "/api/v1/admin/storage/backup";
    const backup = () => post(backupPath, { requireAssetSnapshot: true }, key, token);
    const competing = backup();
    await setImmediate();
    const signIn = post("/api/v1/admin/ai/sign-in", undefined, key, third);
    await setImmediate();
    resume();
    expect((await upload).statusCode).toBe(valid ? 200 : 400);
    expect((await competing).statusCode).toBe(valid ? 409 : 200);
    expect((await signIn).statusCode).toBe(409);
    expect(startSignIn).not.toHaveBeenCalled();
    const retry = await backup();
    if (valid) expect(retry.statusCode).toBe(409);
    else expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(store.storageOperations().backups.count).toBe(valid ? 0 : 1);
    expect(store.state.idempotencyRecords.filter(row => row.key === key).map(row => row.path))
      .toEqual([valid ? path : backupPath]);
  });

  it.each(["active", "queued", "later", "backup"] as const)("preserves upload order across storage operations (%s)", async (order) => {
    const { store, post } = await storageTable();
    const backup = () => post("/api/v1/admin/storage/backup", { reason: "before import", requireAssetSnapshot: true });
    const target = await backup();
    expect(target.statusCode).toBe(200);
    const { fileName, recoveryPoint } = target.json();
    const selected = () => store.state.campaigns.find(row => row.id === campaignId)!;
    selected().description = "After backup";
    store.save();
    store.flush();
    const expectedStateRevision = store.storageOperations().restoreStateRevision;
    const restore = () => post("/api/v1/admin/storage/restore", {
      backupFileName: fileName, confirmFileName: fileName, expectedStateRevision,
      requireAssetSnapshot: true, expectedAssetSnapshot: recoveryPoint.manifest.assetSnapshot,
    });

    // A damaged upload must release its reservation without invalidating the
    // restore confirmation. A good one invalidates it only if it was earlier.
    const upload = (payload: BeyondCopyFile) => post(campaign + "/dnd/beyond-copy/file", payload);
    compression.hold = "gunzip";
    const damaged = order === "queued" || order === "later";
    const first = upload(damaged ? { ...file(501), names: "AAAA" } : file(501));
    await waitForPause();
    let second = order === "queued" ? upload(file(502)) : undefined;
    await setImmediate();
    const storage = order === "backup" ? backup() : restore();
    await setImmediate();
    if (order === "later") second = upload(file(502));
    await setImmediate();
    resume();
    expect((await first).statusCode).toBe(damaged ? 400 : 200);
    const result = await storage;
    if (second) expect((await second).statusCode).toBe(200);
    expect(store.state.beyondBooks.map(row => row.sourceId)).toEqual([damaged ? 502 : 501]);
    if (order === "backup") {
      expect(result.statusCode).toBe(200);
      const db = new DatabaseSync(join(store.backupArtifactDirectory(), result.json().fileName), { readOnly: true });
      try {
        expect(db.prepare("SELECT COUNT(*) AS count FROM engine_records WHERE collection = 'beyondBooks'").get()).toEqual({ count: 1 });
      } finally {
        db.close();
      }
    } else if (order === "later") {
      expect(result.statusCode).toBe(200);
      expect(selected().description).not.toBe("After backup");
    } else {
      expect(result.statusCode).toBe(409);
      expect(result.json().actionReasons).toContain("restore_state_revision_mismatch");
      expect(selected().description).toBe("After backup");
    }
  });

  it("keeps reservations, saved books and legacy access audits separate for each owner and app", async () => {
    const t = await table(), other = await table();
    t.store.state.members.find(row => row.campaignId === campaignId && row.userId === player)!.role = "gm";
    t.store.save();
    t.store.flush();
    const audit = () => t.store.state.auditLogs.filter(row => row.action === "auth.legacyUserHeader").map(row => row.actorUserId);
    const books = (owner: string) => {
      const copyId = t.store.state.beyondCopies.find(row => row.ownerUserId === owner)?.id;
      return t.store.state.beyondBooks.filter(row => row.copyId === copyId).map(row => row.sourceId);
    };
    compression.hold = "gunzip";
    const first = t.upload(file(501), "common");
    await waitForPause();
    expect((await t.upload(file(502), "common", player)).statusCode).toBe(200);
    expect((await other.upload(file(503), "common")).statusCode).toBe(200);
    await other.app.close();
    expect(audit()).toEqual([player]);
    expect(books(gm)).toEqual([]);
    resume();
    expect((await first).statusCode).toBe(200);
    expect((await t.upload(file(501), "common")).headers["idempotency-replayed"]).toBe("true");
    expect(audit()).toEqual([player, gm]);
    expect(books(gm)).toEqual([501]);
    expect(books(player)).toEqual([502]);
    expect(other.store.state.beyondBooks.map(row => row.sourceId)).toEqual([503]);
  });

  it("checks cookie origin and required keys before unpacking and touches the session on success, replay and conflict", async () => {
    const t = await table();
    const { session, token, headers } = t.session();
    const active = () => t.store.state.sessions.find(row => row.id === session.id)!;
    const key = headers["idempotency-key"];
    const browser = { cookie: "otte_session=" + token, origin: "http://localhost" };
    const upload = (headers: Record<string, string>, payload = file(501)) => t.app.inject({ method: "POST", url: t.url + "/file", headers, payload });
    expect((await upload({ cookie: browser.cookie, "idempotency-key": key })).statusCode).toBe(403);
    expect((await upload(browser)).statusCode).toBe(400);
    expect(compression.calls).toEqual([]);
    const authorized = { ...browser, "idempotency-key": key };
    expect((await upload(authorized)).statusCode).toBe(200);
    expect(active().lastSeenAt).not.toBe("2020-01-01T00:00:00.000Z");
    active().lastSeenAt = "2020-01-01T00:00:00.000Z";
    expect((await upload(authorized)).headers["idempotency-replayed"]).toBe("true");
    expect(active().lastSeenAt).not.toBe("2020-01-01T00:00:00.000Z");
    active().lastSeenAt = "2020-01-01T00:00:00.000Z";
    expect((await upload(authorized, file(502))).statusCode).toBe(409);
    expect(active().lastSeenAt).not.toBe("2020-01-01T00:00:00.000Z");
    expect(compression.calls).toHaveLength(4);
    expect(t.actions()).toEqual(["dnd.beyond_copy.load"]);
    expect(t.store.state.idempotencyRecords.filter(row => row.key === key)).toHaveLength(1);
  });

  it.each([true, false])("reserves the user’s receipt across sessions until the upload resolves (valid %s)", async (valid) => {
    const t = await table();
    const a = t.session(), b = t.session(), c = t.session();
    const payload = file(500);
    if (!valid) payload.names = "AAAA";
    const key = a.headers["idempotency-key"];
    compression.hold = "gunzip";
    const initial = t.app.inject({ method: "POST", url: t.url + "/file", headers: a.headers, payload }).then(r => r.statusCode);
    await waitForPause();
    const competing = t.app.inject({
      method: "POST", url: campaign + "/scenes", headers: { ...b.headers, "idempotency-key": key },
      payload: { name: "Competing", expectedUpdatedAt: t.store.state.campaigns[0]!.updatedAt },
    }).then(r => r.statusCode);
    await setImmediate();
    // A queued collision may not hold the shared gate. A read with a stale
    // session timestamp needs that gate and proves it still opens.
    const read = await t.app.inject({ method: "GET", url: t.url, headers: c.headers });
    expect(read.statusCode).toBe(200);
    expect(t.store.state.scenes.some(row => row.name === "Competing")).toBe(false);
    expect(a.session.lastSeenAt).toBe("2020-01-01T00:00:00.000Z");
    resume();
    expect(await Promise.all([initial, competing])).toEqual(valid ? [200, 409] : [400, 200]);
    expect(a.session.lastSeenAt).not.toBe("2020-01-01T00:00:00.000Z");
    expect(t.store.state.idempotencyRecords.filter(row => row.key === key).map(row => row.path))
      .toEqual([valid ? t.url + "/file" : campaign + "/scenes"]);
  });

  it.each(["simultaneous", "valid", "damaged", "failed flush"])("orders phased requests from a second session behind the same upload key (%s)", async outcome => {
    const t = await table();
    t.store.state.users.find(user => user.id === gm)!.serverAdmin = true;
    const first = t.session(), second = t.session();
    const key = first.headers["idempotency-key"];
    const valid = outcome === "valid" || outcome === "simultaneous";
    const payload = file(500);
    if (outcome === "damaged") payload.names = "AAAA";
    const url = "/api/v1/admin/ai/sign-in";
    const signIn = async (key: string) => t.app.inject({
      method: "POST", url, headers: { ...second.headers, "idempotency-key": key },
    });
    compression.hold = "gunzip";
    const upload = t.app.inject({ method: "POST", url: t.url + "/file", headers: first.headers, payload }).then(r => r.statusCode);
    if (outcome !== "simultaneous") await waitForPause();
    const conflicting = signIn(key);
    if (outcome === "simultaneous") await waitForPause();
    // A different receipt can still run its provider and commit both phases.
    expect((await signIn(randomUUID())).statusCode).toBe(200);
    expect(t.startSignIn).toHaveBeenCalledOnce();
    if (outcome === "failed flush") t.flush.mockImplementationOnce(() => { throw new Error("save failed"); });
    resume();
    expect(await upload).toBe(valid ? 200 : outcome === "damaged" ? 400 : 500);
    expect((await conflicting).statusCode).toBe(valid ? 409 : 200);
    const retry = await signIn(key);
    if (valid) expect(retry.statusCode).toBe(409);
    else expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(t.startSignIn).toHaveBeenCalledTimes(valid ? 1 : 2);
    expect(t.store.state.idempotencyRecords.filter(row => row.key === key).map(row => row.path))
      .toEqual([valid ? t.url + "/file" : url]);
  });

  it.each(["scene", "sign-in"])("honors the first queued request after a damaged upload (%s first)", async first => {
    const t = await table();
    t.store.state.users.find(user => user.id === gm)!.serverAdmin = true;
    const a = t.session(), b = t.session(), c = t.session();
    const key = a.headers["idempotency-key"];
    compression.hold = "gunzip";
    const upload = t.app.inject({ method: "POST", url: t.url + "/file", headers: a.headers, payload: { ...file(503), names: "AAAA" } }).then(r => r.statusCode);
    await waitForPause();
    const scene = () => t.app.inject({
      method: "POST", url: campaign + "/scenes", headers: { ...b.headers, "idempotency-key": key },
      payload: { name: "Queued scene", expectedUpdatedAt: t.store.state.campaigns[0]!.updatedAt },
    }).then(r => r.statusCode);
    const signIn = () => t.app.inject({
      method: "POST", url: "/api/v1/admin/ai/sign-in", headers: { ...c.headers, "idempotency-key": key },
    }).then(r => r.statusCode);
    const earlier = first === "scene" ? scene() : signIn();
    await setImmediate();
    const later = first === "scene" ? signIn() : scene();
    await setImmediate();
    resume();
    expect(await Promise.all([upload, earlier, later])).toEqual([400, 200, 409]);
    expect(t.startSignIn).toHaveBeenCalledTimes(first === "scene" ? 0 : 1);
  });

  it.each([true, false])("honors an earlier sign-in with the same key (provider succeeds %s)", async succeeds => {
    const t = await table();
    t.store.state.users.find(user => user.id === gm)!.serverAdmin = true;
    const first = t.session(), second = t.session();
    const key = first.headers["idempotency-key"];
    const signInPath = "/api/v1/admin/ai/sign-in";
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    t.startSignIn.mockImplementationOnce(async () => {
      await hold;
      if (!succeeds) throw new Error("provider failed");
      return undefined;
    });
    const signIn = t.app.inject({ method: "POST", url: signInPath, headers: first.headers }).then(r => r.statusCode);
    let upload: Promise<number>;
    try {
      await vi.waitFor(() => expect(t.startSignIn).toHaveBeenCalledOnce());
      upload = t.app.inject({
        method: "POST", url: t.url + "/file", headers: { ...second.headers, "idempotency-key": key }, payload: file(502),
      }).then(r => r.statusCode);
      expect((await t.scene()).statusCode).toBe(200);
      expect(compression.calls).toHaveLength(0);
    } finally {
      release();
    }
    expect(await signIn).toBe(succeeds ? 200 : 502);
    expect(await upload).toBe(succeeds ? 409 : 200);
    expect(t.store.state.idempotencyRecords.filter(row => row.key === key).map(row => row.path))
      .toEqual([succeeds ? signInPath : t.url + "/file"]);
  });

  it("does not start a disconnected phased request after an upload releases its key", async () => {
    const t = await table();
    t.store.state.users.find(user => user.id === gm)!.serverAdmin = true;
    const first = t.session(), second = t.session();
    const key = first.headers["idempotency-key"];
    const address = await t.app.listen({ host: "127.0.0.1", port: 0 });
    compression.hold = "gunzip";
    const upload = t.app.inject({ method: "POST", url: t.url + "/file", headers: first.headers, payload: { ...file(501), names: "AAAA" } }).then(r => r.statusCode);
    await waitForPause();
    const accepted = once(t.app.server, "request");
    const client = request(address + "/api/v1/admin/ai/sign-in", {
      method: "POST", headers: { ...second.headers, "idempotency-key": key, connection: "close" },
    });
    client.on("error", () => {});
    client.end();
    const [, response] = await accepted;
    const disconnected = once(response, "close");
    client.destroy();
    await disconnected;
    resume();
    expect(await upload).toBe(400);
    await t.app.close();
    expect(t.startSignIn).not.toHaveBeenCalled();
    expect(t.store.state.idempotencyRecords.some(row => row.key === key)).toBe(false);
  });

  it("starts a queued refresh in order, rejects damaged files as busy without unpacking, and allows retry after stop", async () => {
    let release!: () => void;
    const held = new Promise<Response>(resolve => { release = () => resolve(new Response(null, { status: 401 })); });
    const remote = beyondStandIn(() => held);
    const t = await table(remote);
    compression.hold = "gunzip";
    const first = t.upload(file(500));
    await waitForPause();
    const headers = { "x-user-id": gm, "idempotency-key": randomUUID() };
    const refresh = t.app.inject({ method: "POST", url: t.url, headers, payload: { cookie } }).then(r => r.statusCode);
    await setImmediate();
    const next = t.upload({ ...file(501), names: "AAAA" }, "later");
    await setImmediate();
    expect(t.actions()).toEqual([]);
    resume();
    expect((await first).statusCode).toBe(200);
    expect(await refresh).toBe(202);
    expect((await next).statusCode).toBe(409);
    expect(compression.calls).toHaveLength(4);
    await vi.waitFor(() => expect(remote.calls).toHaveLength(1), { interval: 5 });
    const stop = await t.app.inject({ method: "DELETE", url: t.url + "/run", headers });
    release();
    expect(stop.statusCode).toBe(200);
    expect((await t.upload(file(501), "later")).statusCode).toBe(200);
    expect(t.actions()).toEqual(["dnd.beyond_copy.load", "dnd.beyond_copy.start", "dnd.beyond_copy.load"]);
    expect(t.store.state.beyondBooks.map(row => row.sourceId)).toEqual([500, 501]);
  });

  it("drains the accepted file and prevents new background work when a refresh is queued at shutdown", async () => {
    const remote = beyondStandIn();
    const t = await table(remote);
    compression.hold = "gunzip";
    const first = t.upload(file(500));
    await waitForPause();
    const refresh = t.app.inject({
      method: "POST", url: t.url, headers: { "x-user-id": gm, "idempotency-key": randomUUID() }, payload: { cookie },
    }).then(r => ({ status: r.statusCode, copying: r.json().copying }));
    await setImmediate();
    let closed = false;
    const stopping = t.app.close().then(() => { closed = true; });
    await vi.waitFor(() => expect(t.closing).toHaveBeenCalled(), { interval: 5 });
    await setImmediate();
    expect(closed).toBe(false);
    resume();
    expect((await first).statusCode).toBe(200);
    expect(await refresh).toEqual({ status: 202, copying: { step: "Signing in", done: 0, total: 7 } });
    await stopping;
    // A started refresh would call the stand-in via a zero-delay timer.
    await setTimeout(0);
    expect(remote.calls).toHaveLength(0);
    expect(t.actions()).toEqual(["dnd.beyond_copy.load", "dnd.beyond_copy.start"]);
    expect(t.store.state.beyondBooks.map(row => row.sourceId)).toEqual([500]);
  });

  it.each(["revoked", "organization", "archived"])("discards the prepared copy after an access change (%s)", async (change) => {
    const t = await table();
    const { session, headers } = t.session();
    const campaignRecord = t.store.state.campaigns.find(row => row.id === campaignId)!;
    if (change === "organization") {
      const initial = createOrganizationWorkspace(gm);
      t.store.state.organizations.push(initial);
      t.store.state.organizationMembers.push(createOrganizationMember(initial.id, gm, "owner"));
      campaignRecord.organizationId = session.activeOrganizationId = initial.id;
    }
    t.store.save();
    t.store.flush();
    compression.hold = "gunzip";
    const waiting = t.app.inject({ method: "POST", url: t.url + "/file", headers, payload: file(501) }).then(r => r.statusCode);
    await waitForPause();
    if (change === "revoked") {
      t.store.state.sessions = t.store.state.sessions.filter(row => row.id !== session.id);
    } else if (change === "organization") {
      const other = createOrganizationWorkspace(gm);
      t.store.state.organizations.push(other);
      t.store.state.organizationMembers.push(createOrganizationMember(other.id, gm, "owner"));
      session.activeOrganizationId = other.id;
    } else campaignRecord.archivedAt = new Date().toISOString();
    t.store.save();
    t.store.flush();
    resume();
    expect(await waiting).toBe(change === "archived" ? 409 : change === "organization" ? 403 : 401);
    expect(t.store.state.beyondCopies).toEqual([]);
    expect(t.store.state.beyondBooks).toEqual([]);
    expect(t.actions()).toEqual([]);
    expect(t.store.state.idempotencyRecords.some(row => row.key === headers["idempotency-key"])).toBe(false);
  });

  it("keeps part order, replay, key conflicts and a later deletion while an unrelated scene write completes", async () => {
    const t = await table();
    compression.hold = "gunzip";
    const input = file(501);
    const first = t.upload(input, "first");
    await waitForPause();
    const replay = t.upload(input, "first");
    await setImmediate();
    const conflict = t.upload(file(502), "first");
    await setImmediate();
    const second = t.upload(file(502));
    await setImmediate();
    const drop = t.app.inject({ method: "DELETE", url: t.url, headers: { "x-user-id": gm, "idempotency-key": "test-upload-drop" } }).then((response) => response);
    const write = t.scene();
    await vi.waitFor(() => expect(t.store.state.scenes.some(({ name }) => name === "Unrelated")).toBe(true));
    expect((await write).statusCode).toBe(200);
    expect(t.actions()).toEqual([]);
    expect(compression.calls).toEqual(["gunzip"]);
    resume();
    const [a, b, c, d, e] = await Promise.all([first, replay, conflict, second, drop]);
    expect([a.statusCode, b.statusCode, c.statusCode, d.statusCode, e.statusCode]).toEqual([200, 200, 409, 200, 200]);
    expect(b.headers["idempotency-replayed"]).toBe("true");
    expect(b.body).toBe(a.body);
    expect(d.json().books).toMatchObject([{ sourceId: 501 }, { sourceId: 502 }]);
    expect(t.actions()).toEqual(["dnd.beyond_copy.load", "dnd.beyond_copy.load", "dnd.beyond_copy.delete"]);
    expect(t.store.state.beyondCopies).toEqual([]);
    expect(t.store.state.beyondBooks).toEqual([]);
    expect(compression.calls).toHaveLength(8);
  });

  it("checks authority before unpacking and checks again before committing", async () => {
    const t = await table();
    expect((await t.upload(file(501), "denied", player)).statusCode).toBe(403);
    expect(compression.calls).toEqual([]);
    compression.hold = "gzip";
    const accepted = t.upload(file(501), "revoked");
    await waitForPause();
    t.store.state.members = t.store.state.members.filter((row) => row.userId !== gm);
    t.store.save();
    t.store.flush();
    resume();
    expect((await accepted).statusCode).toBe(403);
    expect(t.store.state.beyondBooks).toEqual([]);
    expect(t.actions()).toEqual([]);
    expect(t.store.state.idempotencyRecords.some((row) => row.key === "test-upload-revoked")).toBe(false);
  });

  it("refuses a stale version and releases a damaged part's reservation for a retry", async () => {
    const t = await table();
    expect((await t.upload(file(500))).statusCode).toBe(200);
    compression.hold = "gunzip";
    const stale = t.upload(file(501));
    await waitForPause();
    t.store.state.beyondCopies[0]!.updatedAt = "2040-01-01T00:00:00.000Z";
    t.store.save();
    t.store.flush();
    resume();
    expect((await stale).statusCode).toBe(409);
    expect((await t.upload({ ...file(501), names: "AAAA" }, "retry")).statusCode).toBe(400);
    expect(t.store.state.beyondBooks.map(({ sourceId }) => sourceId)).toEqual([500]);
    const valid = file(501, 501);
    valid.books[1]!.name = "  Last  ";
    expect((await t.upload(valid, "retry")).statusCode).toBe(200);
    expect(t.store.state.beyondBooks.at(-1)).toMatchObject({ name: "Last", data: valid.books[1]!.data, counts: { feat: 1 } });
    expect(t.actions()).toEqual(["dnd.beyond_copy.load", "dnd.beyond_copy.load"]);
    expect(t.store.state.auditLogs.filter((row) => row.action === "dnd.beyond_copy.load").at(-1)?.after).toEqual({ books: 2 });
  });

  it.each([true, false])("rolls back the upload and receipt without reverting an intervening write (native rollback %s)", async (native) => {
    const t = await table();
    if (!native) Object.defineProperty(t.store, "restoreDurableState", { value: undefined });
    compression.hold = "gunzip";
    const failed = t.upload(file(501), "failure");
    await waitForPause();
    // The compatibility snapshot for the upload must be taken again after this commit.
    expect((await t.scene()).statusCode).toBe(200);
    t.flush.mockImplementationOnce(() => { throw new Error("write failed"); });
    resume();
    expect((await failed).statusCode).toBe(500);
    expect(t.store.state.scenes.some(({ name }) => name === "Unrelated")).toBe(true);
    expect(t.store.state.beyondBooks).toEqual([]);
    expect(t.actions()).toEqual([]);
    expect(t.store.state.idempotencyRecords.some((row) => row.key === "test-upload-failure")).toBe(false);
    expect((await t.upload(file(501), "failure")).statusCode).toBe(200);
    expect(t.actions()).toEqual(["dnd.beyond_copy.load"]);
  });
});

describe("stopping a D&D Beyond copy", () => {
  it.each(["gzip", "gunzip", "commit"] as const)("starts no more work after a stop during %s, and allows another copy", async (pause) => {
    const store = new MemoryStateStore(seedState()), gate = new DurableMutationCoordinator(), app = fastify();
    const remote = beyondStandIn((url) => pause === "gunzip" && url.pathname.endsWith("/feats") ? new Response(null, { status: 500 }) : undefined);
    const service = createBeyondCopier({ app, store, durableMutations: gate, fetch: remote.fetch, pauseMs: 0 });
    close.push(async () => { service.close(); await app.close(); });
    await service.load(gm, file(500, 501));
    store.save();
    store.flush();
    const before = service.file(gm);
    compression.calls.length = 0;
    const write = vi.spyOn(gate, "runExclusive");
    const release = pause === "commit" ? await gate.acquire() : undefined;
    if (pause !== "commit") compression.hold = pause;
    service.start(gm, campaignId, cookie);
    if (release) await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    else await waitForPause();
    service.stop(gm);
    expect(service.busy(gm)).toBe(false);
    release?.();
    resume();
    await setImmediate();
    if (pause !== "commit") {
      expect(compression.calls).toEqual([pause]);
      expect(write).not.toHaveBeenCalled();
    }
    expect(service.file(gm)).toEqual(before);
    service.start(gm, campaignId, cookie);
    await vi.waitFor(() => expect(service.busy(gm)).toBe(false), { timeout: 5_000, interval: 5 });
    expect(service.info(gm).books.some((row) => row.sourceId === 200)).toBe(true);
  });
});
