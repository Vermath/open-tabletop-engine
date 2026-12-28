import { afterEach, describe, expect, it, vi } from "vitest";
import { hashSessionToken } from "./app-values.js";
import { buildApp } from "./app.js";
import { createPasswordResetRecords } from "./admin-identity-operations.js";
import { createUserSession } from "./request-access.js";
import { MemoryStateStore } from "./store.js";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const url = "/api/v1/auth/password-reset/";
const config = { rateLimit: { enabled: false }, requestLogStream: { write() {} } };

describe("password reset boundaries", () => {
  it("checks MFA before rotating credentials and consumes a recovery code and all old links once", async () => {
    const store = new MemoryStateStore();
    const user = store.state.users.find(row => row.id === "usr_demo_gm")!;
    const recoveryCode = "otr-12345678-87654321";
    user.mfa = { totpSecret: "JBSWY3DPEHPK3PXP", totpEnabledAt: new Date().toISOString(),
      recoveryCodeHashes: [hashSessionToken(recoveryCode)] };
    const oldSession = createUserSession(store, user.id);
    const older = createPasswordResetRecords(store, user, undefined, undefined, {});
    const { token, reset } = createPasswordResetRecords(store, user, undefined, undefined, {});
    store.save();
    store.flush();
    const app = await buildApp({ store, ...config });
    const confirm = (fields: object) => app.inject({ method: "POST", url: url + "confirm",
      payload: { token, password: "replacement-password", ...fields } });
    try {
      for (const fields of [{}, { recoveryCode: "wrong" }]) {
        const response = await confirm(fields);
        expect(response.statusCode).toBe(401);
        expect(response.headers["set-cookie"]).toBeUndefined();
        expect(response.json()).toMatchObject({ mfaRequired: true });
        expect(reset.usedAt).toBeUndefined();
        expect(user.passwordHash).toBeUndefined();
        expect(store.state.sessions).toContain(oldSession.session);
      }
      const results = await Promise.all([confirm({ recoveryCode }), confirm({ recoveryCode })]);
      expect(results.map(r => r.statusCode).sort()).toEqual([200, 401]);
      expect(store.state.sessions.filter(s => s.userId === user.id)).toHaveLength(1);
      expect(store.state.sessions.some(s => s.id === oldSession.session.id)).toBe(false);
      expect(store.state.users.find(row => row.id === user.id)!.mfa!.recoveryCodeHashes).toEqual([]);
      expect(older.reset.usedAt).toBeTruthy();
      expect(reset.usedAt).toBeTruthy();
    } finally { await app.close(); }
  });

  it("acknowledges requests and accepts other writes before the mail provider responds", async () => {
    vi.stubEnv("OTTE_EMAIL_WEBHOOK_URL", "https://mailer.example.test");
    vi.stubEnv("OTTE_LOGIN_RATE_LIMIT_PAIR_MAX", "1");
    let finish!: (value: Response) => void;
    const delivery = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal("fetch", delivery);
    const store = new MemoryStateStore();
    const app = await buildApp({ store, ...config });
    const send = (email: string) => app.inject({ method: "POST", url: url + "request", payload: { email } });
    try {
      const requested = await send("GM@example.test");
      expect(requested.statusCode).toBe(200);
      await vi.waitFor(() => expect(delivery).toHaveBeenCalledOnce());
      expect(store.state.emailOutbox[0]?.status).toBe("pending");
      const other = await send("absent@example.test");
      expect(other.body).toBe(requested.body);
      const write = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/scenes",
        headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "during-email" },
        payload: { name: "New Map", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
      expect(write.statusCode).toBe(200);
      for (const email of ["absent@example.test", "gm@example.test"]) {
        const denied = await send(email);
        expect(denied.statusCode).toBe(429);
        expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
      }
      expect(delivery).toHaveBeenCalledOnce();
      expect(store.state.passwordResetTokens).toHaveLength(1);
    } finally {
      finish?.(new Response(null, { status: 204 }));
      await app.close();
    }
    expect(store.state.emailOutbox[0]).toMatchObject({ status: "delivered", deliveryAttempts: 1 });
  });
});
