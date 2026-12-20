// From the repository root, after building the workspace packages:
// pnpm --filter @open-tabletop/api exec node --import tsx src/save-benchmark.ts
// Append --quick to check both backends with a smaller workload.
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { LocalAssetStorage } from "./asset-storage.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";

const demoPassword = "demo-password-123";
const defaultWorkload = { warmups: 20, tokenMoves: 200, actorHpChanges: 100 };
const quickWorkload = { warmups: 2, tokenMoves: 8, actorHpChanges: 4 };
type StoreKind = "sqlite" | "file";
type Store = SqliteStateStore | FileStateStore;
type Percentiles = { p50: number; p95: number; max: number };

function openStore(kind: StoreKind, directory: string, seedDemo: boolean): Store {
  return kind === "sqlite"
    ? new SqliteStateStore(join(directory, "state.sqlite"), { seedDemo })
    : new FileStateStore(join(directory, "state.json"), { seedDemo });
}

function token(store: Store) {
  const row = store.state.tokens.find((item) => item.id === "tok_valen");
  assert(row, "Expected the demo token");
  return row;
}

function actor(store: Store) {
  const row = store.state.actors.find((item) => item.id === "act_valen");
  assert(row, "Expected the demo actor");
  return row;
}

async function login(app: FastifyInstance, store: Store): Promise<string> {
  const user = store.state.users.find((item) => item.id === "usr_demo_gm");
  assert(user?.email, "Expected the demo GM");
  const salt = "test-password-salt";
  user.passwordHash = `scrypt:${salt}:${scryptSync(demoPassword, salt, 32).toString("base64url")}`;
  user.passwordResetRequired = false;
  user.mfa = undefined;
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email: user.email, password: demoPassword },
  });
  assert.equal(response.statusCode, 200, `Demo login returned ${response.statusCode}`);
  const { token } = response.json<{ token?: string }>();
  assert(token, "Demo login did not return a session token");
  return `Bearer ${token}`;
}

function percentiles(values: number[]): Percentiles {
  const sorted = values.sort((left, right) => left - right);
  const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
  return { p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) };
}

// Measure both stages. save() schedules the work and the durable response
// finalizer forces flush() before returning a successful mutation.
function measureStore(store: Store) {
  const totals = { save: 0, flush: 0 };
  for (const method of ["save", "flush"] as const) {
    const original = store[method].bind(store);
    store[method] = () => {
      const start = performance.now();
      try {
        original();
      } finally {
        totals[method] += performance.now() - start;
      }
    };
  }
  return totals;
}

const position = (index: number) => ({ x: 300 + index % 20, y: 350 + Math.floor(index / 20) });

async function exerciseRoutes(
  app: FastifyInstance,
  store: Store,
  timings: ReturnType<typeof measureStore>,
  workload: typeof defaultWorkload,
) {
  const authorization = await login(app, store);
  const measureRoute = async (
    method: "PATCH" | "POST",
    url: string,
    count: number,
    body: (index: number) => object,
  ) => {
    const total: number[] = [];
    const save: number[] = [];
    const flush: number[] = [];
    const other: number[] = [];
    for (let index = 1; index <= workload.warmups + count; index++) {
      const headers = { authorization, "idempotency-key": `benchmark-${method}-${index}` };
      const payload = body(index);
      const before = { ...timings };
      const start = performance.now();
      const response = await app.inject({ method, url, headers, payload });
      const elapsed = performance.now() - start;
      assert.equal(response.statusCode, 200, `${method} ${url} returned ${response.statusCode}: ${response.body.slice(0, 250)}`);
      assert.equal(response.headers["idempotency-replayed"], undefined);
      if (index <= workload.warmups) continue;
      const scheduled = timings.save - before.save;
      const committed = timings.flush - before.flush;
      total.push(elapsed);
      save.push(scheduled);
      flush.push(committed);
      other.push(Math.max(0, elapsed - scheduled - committed));
    }
    return { route: `${method} ${url}`, count, total: percentiles(total), save: percentiles(save), flush: percentiles(flush), other: percentiles(other) };
  };
  const movement = await measureRoute("PATCH", `/api/v1/tokens/${token(store).id}`, workload.tokenMoves, (index) => ({
    ...position(index), expectedUpdatedAt: token(store).updatedAt,
  }));
  const target = actor(store);
  const hp = await measureRoute(
    "POST",
    `/api/v1/campaigns/${target.campaignId}/systems/${target.systemId}/actors/${target.id}/combat-vitals`,
    workload.actorHpChanges,
    (index) => ({
      kind: "temporaryHitPoints", amount: index, expectedActorUpdatedAt: actor(store).updatedAt,
    }),
  );
  return { movement, hp };
}

function directCalls(store: Store) {
  const directSave = percentiles(Array.from({ length: 50 }, () => {
    const start = performance.now();
    store.save();
    return performance.now() - start;
  }));
  const unchangedFlush = percentiles(Array.from({ length: 20 }, () => {
    store.save();
    const start = performance.now();
    store.flush();
    return performance.now() - start;
  }));
  return { directSave, unchangedFlush };
}

export async function runSaveBenchmark(kind: StoreKind, workload = defaultWorkload) {
  const directory = mkdtempSync(join(tmpdir(), `otte-save-benchmark-${kind}-`));
  const uploadDir = join(directory, "uploads");
  let store: Store | undefined;
  let app: FastifyInstance | undefined;
  try {
    store = openStore(kind, directory, true);
    const timings = measureStore(store);
    app = await buildApp({
      store,
      uploadDir,
      assetStorage: new LocalAssetStorage(uploadDir),
      requestLogStream: { write() {} },
      rateLimit: { maxRequests: 1 + 2 * workload.warmups + workload.tokenMoves + workload.actorHpChanges },
    });
    const routes = await exerciseRoutes(app, store, timings, workload);
    // Verify through a new reader before any direct save, explicit flush or
    // close could mask a missing commit in the mutation response path.
    const reader = openStore(kind, directory, false);
    try {
      const { x, y, updatedAt } = token(reader);
      assert.deepEqual({ x, y }, position(workload.warmups + workload.tokenMoves));
      assert.equal(updatedAt, token(store).updatedAt);
      assert.equal(actor(reader).data.temporaryHitPoints, workload.warmups + workload.actorHpChanges);
      assert.equal(actor(reader).updatedAt, actor(store).updatedAt);
      for (const key of [`benchmark-PATCH-${workload.warmups + workload.tokenMoves}`, `benchmark-POST-${workload.warmups + workload.actorHpChanges}`]) {
        assert(reader.state.idempotencyRecords.some((row) => row.key === key), `Missing durable receipt: ${key}`);
      }
    } finally {
      reader.close();
    }
    return { kind, ...routes, ...directCalls(store) };
  } finally {
    try {
      await app?.close();
    } finally {
      try {
        store?.close();
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  }
}

function format({ p50, p95, max }: Percentiles): string {
  return `p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms max=${max.toFixed(3)}ms`;
}

async function main() {
  const workload = process.argv.includes("--quick") ? quickWorkload : defaultWorkload;
  for (const kind of ["sqlite", "file"] as const) {
    const result = await runSaveBenchmark(kind, workload);
    console.log(`\n${kind.toUpperCase()} store (reopened and verified)`);
    for (const route of [result.movement, result.hp]) {
      console.log(`${route.route} (${route.count} sequential)`);
      for (const part of ["total", "save", "flush", "other"] as const) console.log(`  ${part.padEnd(8)} ${format(route[part])}`);
    }
    console.log(`direct store.save()     ${format(result.directSave)}`);
    console.log(`unchanged store.flush() ${format(result.unchangedFlush)}`);
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
