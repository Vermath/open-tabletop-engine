import type { AiProvider } from "@open-tabletop/ai-core";
import { emptyState } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codexAppServerLoginType } from "./ai-providers.js";
import { resolveAiInstallationPolicy, resolveEffectiveAiPolicy } from "./ai-safety.js";
import { buildApp } from "./app.js";
import type { AssetStorage } from "./asset-storage.js";
import { MemoryStateStore } from "./store.js";

const keys = ["NODE_ENV", "OTTE_AI_ENABLED", "OTTE_AI_CONTEXT_SCOPES", "OTTE_AI_RETENTION_DAYS", "OTTE_AI_PROVIDER_TRANSMISSION_DISCLOSURE", "OTTE_EMAIL_WEBHOOK_URL"] as const;
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

beforeEach(() => { for (const key of keys) if (key !== "NODE_ENV") delete process.env[key]; });
afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

const choice = (expectedRevision: number, change: object = {}) => ({
  expectedRevision, enabled: true, contextScopes: ["public"], retentionDays: 30, providerTransmissionDisclosure: "Public notes go to OpenAI.", ...change,
});
const saved = {
  id: "ai-installation", createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z",
  enabled: true, status: "enabled" as const, contextScopes: ["public" as const], retentionDays: 14, providerTransmissionDisclosure: "Public notes go to OpenAI.", revision: 2,
};

describe("installation AI policy", () => {
  it("opens production once a server admin has chosen, and stays closed until then", () => {
    expect(resolveAiInstallationPolicy({}, "production")).toMatchObject({ enabled: false, status: "unsafe_configuration", environmentEnabled: null, revision: 0 });
    expect(resolveAiInstallationPolicy({}, "production", saved)).toMatchObject({ enabled: true, status: "enabled", contextScopes: ["public"], retentionDays: 14, revision: 2, readinessIssues: [] });
    expect(resolveAiInstallationPolicy({}, "production", { ...saved, enabled: false })).toMatchObject({ enabled: false, status: "disabled" });
  });

  it("lets the server's own settings win, even mistyped ones", () => {
    expect(resolveAiInstallationPolicy({ OTTE_AI_ENABLED: "false" }, "production", saved)).toMatchObject({ enabled: false, status: "disabled", environmentEnabled: false });
    expect(resolveAiInstallationPolicy({ OTTE_AI_CONTEXT_SCOPES: "public", OTTE_AI_RETENTION_DAYS: "7" }, "production", { ...saved, contextScopes: ["public", "gm_private"] }))
      .toMatchObject({ enabled: true, contextScopes: ["public"], retentionDays: 7 });
    for (const env of [{ OTTE_AI_ENABLED: "flase" }, { OTTE_AI_CONTEXT_SCOPES: "publick" }, { OTTE_AI_RETENTION_DAYS: "soon" }]) {
      expect(resolveAiInstallationPolicy(env, "production", saved)).toMatchObject({ enabled: false, status: "unsafe_configuration" });
    }
    expect(resolveAiInstallationPolicy({ OTTE_AI_ENABLED: "flase" }, "production", saved).environmentEnabled).toBe(false);
  });

  it("only takes the choice from a server admin, once per revision", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store, aiProvider: provider() });
    const patch = (user: string | undefined, payload: object, key: string | undefined = JSON.stringify(payload)) => app.inject({
      method: "PATCH", url: "/api/v1/admin/ai/policy", payload,
      headers: { ...(user ? { "x-user-id": user } : {}), ...(key ? { "idempotency-key": key } : {}) },
    });
    try {
      expect((await patch(undefined, choice(0))).statusCode).toBe(401);
      expect((await patch("usr_demo_player", choice(0))).statusCode).toBe(403);
      makeAdmin(store);
      expect((await patch("usr_demo_gm", choice(0), "")).statusCode).toBe(400);
      expect((await patch("usr_demo_gm", choice(0, { contextScopes: ["everything"] }))).statusCode).toBe(400);
      expect(store.state.aiInstallationPolicies).toEqual([]);

      const accepted = await patch("usr_demo_gm", choice(0));
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(accepted.json()).toMatchObject({ enabled: true, contextScopes: ["public"], revision: 1 });
      expect(store.state.aiInstallationPolicies).toEqual([expect.objectContaining({ id: "ai-installation", updatedByUserId: "usr_demo_gm" })]);
      expect((await patch("usr_demo_gm", choice(0, { retentionDays: 9 }))).statusCode).toBe(409);

      process.env.OTTE_AI_ENABLED = "false";
      const refused = await patch("usr_demo_gm", choice(1));
      expect(refused.statusCode).toBe(409);
      expect(refused.json().message).toContain("OTTE_AI_ENABLED");
      expect((await patch("usr_demo_gm", choice(1, { enabled: false }))).json()).toMatchObject({ enabled: false, revision: 2 });
      expect(store.state.auditLogs.filter((row) => row.action === "admin.aiPolicy.update")).toHaveLength(2);
    } finally {
      await app.close();
    }
  });

  it("lets a fresh production server run AI after the owner's two choices", async () => {
    const store = new MemoryStateStore();
    makeAdmin(store);
    const app = await buildApp({ store, aiProvider: provider() });
    const save = async (url: string, payload: object) => {
      const response = await app.inject({ method: "PATCH", url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": url }, payload });
      expect(response.statusCode, response.body).toBe(200);
    };
    const inProduction = () => {
      const campaign = store.state.campaigns.find((row) => row.id === "camp_demo")!;
      return resolveEffectiveAiPolicy(campaign, resolveAiInstallationPolicy({}, "production", store.state.aiInstallationPolicies[0]), "production");
    };
    try {
      expect(inProduction()).toMatchObject({ enabled: false, status: "unsafe_configuration" });
      await save("/api/v1/admin/ai/policy", choice(0));
      expect(inProduction()).toMatchObject({ enabled: false, status: "unsafe_configuration" });
      await save("/api/v1/campaigns/camp_demo/ai/policy", choice(0, { contextScopes: ["public", "gm_private"] }));
      // The installation never offered GM notes, so the campaign can't widen it.
      expect(inProduction()).toMatchObject({ enabled: true, status: "enabled", contextScopes: ["public"], readinessIssues: [] });
    } finally {
      await app.close();
    }
  });
});

describe("starting the AI provider's sign-in", () => {
  it("gives the code to server admins only and hides what went wrong", async () => {
    const store = new MemoryStateStore();
    let state: "out" | "in" | "down" = "out";
    let started = 0;
    const app = await buildApp({ store, aiProvider: provider(async () => {
      if (state === "down") throw new Error("connect ECONNREFUSED 10.0.0.1:4500");
      if (state === "in") return undefined;
      started += 1;
      return { type: "chatgptDeviceCode", userCode: `CODE-${started}`, verificationUrl: "https://auth.openai.test/codex/device" };
    }) });
    const start = (user?: string) => app.inject({ method: "POST", url: "/api/v1/admin/ai/sign-in", headers: user ? { "x-user-id": user } : {} });
    try {
      expect((await start()).statusCode).toBe(401);
      expect((await start("usr_demo_player")).statusCode).toBe(403);
      expect(started).toBe(0);
      makeAdmin(store);
      const first = await start("usr_demo_gm");
      expect(first.json()).toEqual({ signedIn: false, codexAuth: { type: "chatgptDeviceCode", userCode: "CODE-1", verificationUrl: "https://auth.openai.test/codex/device" } });
      expect(first.headers["cache-control"]).toBe("no-store");
      expect(JSON.stringify(store.state)).not.toContain("CODE-1");
      state = "in";
      expect((await start("usr_demo_gm")).json()).toEqual({ signedIn: true });
      state = "down";
      const down = await start("usr_demo_gm");
      expect(down.statusCode).toBe(502);
      expect(down.body).not.toContain("10.0.0.1");
    } finally {
      await app.close();
    }
  });
});

describe("first owner", () => {
  const owner = { email: "owner@example.test", displayName: "Owner", password: "correct horse", campaignName: "Ember Nights" };
  const bootstrap = (app: Awaited<ReturnType<typeof buildApp>>, change: object = {}) => app.inject({ method: "POST", url: "/api/v1/auth/bootstrap", payload: { ...owner, ...change } });

  it("can start inside the Ember Vault, pictures and all", async () => {
    const store = new MemoryStateStore(emptyState());
    const files = new Set<string>();
    const app = await buildApp({ store, assetStorage: memoryAssets(files) });
    try {
      expect((await bootstrap(app, { starterAdventure: "a-vault" })).statusCode).toBe(400);
      expect((await bootstrap(app, { starterAdventure: "ember-vault", defaultSystemId: "generic-fantasy" })).statusCode).toBe(400);
      expect(store.state.users).toEqual([]);

      const created = await bootstrap(app, { starterAdventure: "ember-vault" });
      expect(created.statusCode, created.body).toBe(200);
      const { campaign, scene } = created.json();
      expect(campaign.name).toBe("Ember Nights");
      expect(scene).toMatchObject({ name: "Vault Entry", campaignId: campaign.id, active: true });
      expect(store.state.scenes).toHaveLength(1);
      expect(store.state.actors.filter((actor) => actor.type === "character").map((actor) => actor.name).sort()).toEqual(["Mira Vale", "Valen Ash"]);
      expect(store.state.assets.some((asset) => asset.id === scene.backgroundAssetId)).toBe(true);
      expect(files.size).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });

  it("leaves no pictures behind when someone else finishes first", async () => {
    const store = new MemoryStateStore(emptyState());
    const files = new Set<string>();
    const app = await buildApp({ store, assetStorage: memoryAssets(files) });
    try {
      const slow = bootstrap(app, { starterAdventure: "ember-vault", email: "slow@example.test" });
      const fast = bootstrap(app);
      const codes = [(await slow).statusCode, (await fast).statusCode].sort();
      expect(codes).toEqual([200, 409]);
      expect(store.state.users).toHaveLength(1);
      expect(files.size > 0).toBe(store.state.assets.length > 0);
    } finally {
      await app.close();
    }
  });

  it("says whether the server can send email", async () => {
    const app = await buildApp({ store: new MemoryStateStore(emptyState()) });
    try {
      const status = async () => (await app.inject({ method: "GET", url: "/api/v1/auth/bootstrap" })).json().emailDelivery;
      expect(await status()).toBe(false);
      process.env.OTTE_EMAIL_WEBHOOK_URL = "https://mail.example.test/send";
      expect(await status()).toBe(true);
    } finally {
      await app.close();
    }
  });
});

function makeAdmin(store: MemoryStateStore) {
  store.state.users.find((user) => user.id === "usr_demo_gm")!.serverAdmin = true;
  // A refused request puts back the last written state.
  store.save();
  store.flush();
}

function provider(startSignIn?: AiProvider["startSignIn"]): AiProvider {
  return { id: "codex-app-server", label: "Codex", ...(startSignIn ? { startSignIn } : {}), async *stream() { yield { type: "message.completed", content: "Ready" }; } };
}

function memoryAssets(files: Set<string>): AssetStorage {
  return {
    provider: "local",
    async put(asset) { files.add(asset.id); return { provider: "local", key: asset.id }; },
    async read() { return undefined; },
    async delete(asset) { files.delete(asset.id); return true; },
  };
}

describe("the kind of OpenAI sign-in", () => {
  it("uses a code whenever the browser may be on another computer", () => {
    expect(codexAppServerLoginType({})).toBe("chatgpt");
    expect(codexAppServerLoginType({ OTTE_WEB_ORIGIN: "http://127.0.0.1:5173" })).toBe("chatgpt");
    expect(codexAppServerLoginType({ OTTE_WEB_ORIGIN: "http://localhost:5173", OTTE_PUBLIC_URL: "https://table.example.test" })).toBe("chatgptDeviceCode");
    expect(codexAppServerLoginType({ OTTE_WEB_ORIGIN: "http://192.168.1.20:5173" })).toBe("chatgptDeviceCode");
    expect(codexAppServerLoginType({ OTTE_PUBLIC_URL: "https://table.example.test", OTTE_CODEX_APP_SERVER_LOGIN_TYPE: "chatgpt" })).toBe("chatgpt");
  });
});
