import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import type { CampaignWebhookTransport } from "./campaign-webhooks.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const finish of cleanup.splice(0)) await finish();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function latch() {
  let release!: () => void;
  const wait = new Promise<void>((done) => { release = done; });
  return { wait, release };
}

function pausedTransport() {
  const entered = latch();
  const finish = latch();
  let calls = 0;
  const transport: CampaignWebhookTransport = {
    async validateTarget(url) { return { ok: true, normalizedUrl: url, resolvedAddresses: ["192.0.2.1"] }; },
    async send() {
      calls++;
      entered.release();
      await finish.wait;
      const responseBody = JSON.stringify({ status: "clean", findings: [] });
      return { ok: true, responseStatus: 200, responseBytes: responseBody.length, responseBody };
    },
  };
  return { transport, entered: entered.wait, finish: finish.release, calls: () => calls };
}

async function setup(mode: "scanner" | "cdn" | "webhook" | "email") {
  const store = new MemoryStateStore();
  const uploadDir = await mkdtemp(join(tmpdir(), "writer-test-"));
  const remote = pausedTransport();
  vi.stubEnv("OTTE_ADMIN_USER_IDS", gm["x-user-id"]);
  if (mode === "scanner" || mode === "cdn") {
    vi.stubEnv(mode === "scanner" ? "OTTE_ASSET_TRUST_WEBHOOK_URL" : "OTTE_ASSET_CDN_PURGE_WEBHOOK_URL", "https://example.test/inspect");
  }
  const validate = latch();
  const validated = latch();
  if (mode === "webhook") {
    remote.transport.validateTarget = async (url) => {
      validate.release();
      await validated.wait;
      return { ok: true, normalizedUrl: url, resolvedAddresses: ["192.0.2.1"] };
    };
  }
  if (mode === "email") vi.stubEnv("OTTE_EMAIL_WEBHOOK_URL", "https://mail.example.test/deliver");
  const app = await buildApp({ store, uploadDir, webhookTransport: remote.transport, assetScannerTransport: remote.transport, assetCdnPurgeTransport: remote.transport });
  cleanup.push(async () => { remote.finish(); validated.release(); await app.close(); await rm(uploadDir, { recursive: true, force: true }); });
  const scene = () => store.state.scenes.find((entry) => entry.id === "scn_vault_entry")!;
  const initial = scene().updatedAt;
  const upload = (setBackground = false) => app.inject({
    method: "POST", url: "/api/v1/campaigns/camp_demo/assets/upload" + (setBackground
      ? "?sceneId=scn_vault_entry&setAsBackground=true&expectedSceneUpdatedAt=" + encodeURIComponent(initial) : ""),
    headers: { ...gm, "content-type": "image/png", "idempotency-key": "scan-upload-example" },
    payload: Buffer.from("unrenderable-image"),
  }).then((response) => response);
  async function editScene() {
    const response = await app.inject({
      method: "PATCH", url: "/api/v1/scenes/scn_vault_entry", headers: { ...gm, "idempotency-key": "change-scene-name" },
      payload: { name: "Edited during delivery", expectedUpdatedAt: initial },
    });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
  }
  const files = async () => (await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  return { app, store, scene, remote, upload, editScene, files, validate, validated };
}

describe("unrelated writes during external work", () => {
  it("checks the current campaign revision after webhook target resolution", async () => {
    const { app, store, validate, validated } = await setup("webhook");
    const expectedUpdatedAt = store.state.campaigns[0]!.updatedAt;
    const creating = app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/webhooks", headers: { ...gm, "idempotency-key": "test-create-hook" },
      payload: { name: "Alerts", url: "https://example.test/hook", eventTypes: ["campaign.updated"], expectedCampaignUpdatedAt: expectedUpdatedAt },
    }).then((response) => response);
    await validate.wait;
    const edit = await app.inject({
      method: "PATCH", url: "/api/v1/campaigns/camp_demo", headers: { ...gm, "idempotency-key": "rename-during-lookup" },
      payload: { name: "Renamed", expectedUpdatedAt },
    });
    expect(edit.statusCode, edit.body).toBe(200);
    validated.release();
    expect((await creating).statusCode).toBe(409);
    expect(store.state.campaignWebhooks).toHaveLength(0);
    expect(store.state.campaigns[0]!.name).toBe("Renamed");
  });

  it("keeps the operator receipt through another commit and rejects a competing outbox send", async () => {
    const { app, store, editScene, validate, validated } = await setup("email");
    const send = vi.fn(async () => {
      validate.release();
      await validated.wait;
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", send);
    const user = store.state.users.find((row) => row.id === "usr_demo_player")!;
    const reset = app.inject({
      method: "POST", url: "/api/v1/admin/users/" + user.id + "/password-reset",
      headers: { ...gm, "idempotency-key": "operator-password-reset" }, payload: { expectedUpdatedAt: user.updatedAt },
    }).then((response) => response);
    await validate.wait;
    await editScene();
    const message = store.state.emailOutbox[0]!;
    const retry = await app.inject({
      method: "POST", url: "/api/v1/admin/email-outbox/" + message.id + "/retry",
      headers: { ...gm, "idempotency-key": "competing-email-retry" }, payload: { expectedUpdatedAt: message.updatedAt },
    });
    expect(retry.statusCode, retry.body).toBe(409);
    expect(retry.json().code).toBe("delivery_in_progress");
    validated.release();
    const result = await reset;
    expect(result.statusCode).toBe(200);
    expect(result.json().email.status).toBe("delivered");
    expect(store.state.emailOutbox[0]?.deliveryAttempts).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("admits an unrelated edit even with an identical upload awaiting the first receipt", async () => {
    const { remote, upload, editScene, store, scene } = await setup("scanner");
    const first = upload();
    await remote.entered;
    const second = upload();
    await editScene();
    remote.finish();
    const [saved, replay] = await Promise.all([first, second]);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(replay.json()).toEqual(saved.json());
    expect(remote.calls()).toBe(1);
    expect(store.state.assets).toHaveLength(1);
    expect(scene().name).toBe("Edited during delivery");
  });

  it("discards staged bytes if the background revision changed during the scan", async () => {
    const { remote, upload, editScene, store, scene, files } = await setup("scanner");
    const result = upload(true);
    await remote.entered;
    await editScene();
    remote.finish();
    const response = await result;
    expect(response.statusCode, response.body).toBe(409);
    expect(store.state.assets).toHaveLength(0);
    expect(await files()).toHaveLength(0);
    expect(scene().name).toBe("Edited during delivery");
    expect(scene().backgroundAssetId).toBeUndefined();
  });

  it("records the purge once after the CDN replies, without holding other edits", async () => {
    const { app, remote, upload, editScene, store } = await setup("cdn");
    const { asset } = (await upload()).json();
    const deliveryId = "purge-test-asset";
    const purge = app.inject({
      method: "POST", url: "/api/v1/admin/assets/" + asset.id + "/purge-cache",
      headers: { ...gm, "idempotency-key": deliveryId }, payload: { expectedUpdatedAt: asset.updatedAt, deliveryId },
    }).then((response) => response);
    await remote.entered;
    await editScene();
    remote.finish();
    const result = await purge;
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().status).toBe("purged");
    expect(store.state.auditLogs.filter((entry) => entry.action === "admin.asset.cdnPurge")).toHaveLength(1);
  });
});
