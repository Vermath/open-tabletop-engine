import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appSource, nonAiRoutes, routeSources } from "./fixtures/route-inventory.js";

const accountAuthSource = readFileSync(new URL("./account-auth.ts", import.meta.url), "utf8");

const oidcCallbackPath = "/api/v1/auth/oidc/callback";

// Locked from the 2026-07-13 exhaustive route audit. A route may leave this
// list only after its handler is truly read-only and no read audit is required;
// additions require an explicit contract review.
const readSideEffectInventory = [
  "/api/v1/auth/sessions",
  "/api/v1/admin/users",
  "/api/v1/admin/users/:userId/sessions/revocation-plan",
  "/api/v1/admin/sessions",
  "/api/v1/admin/sessions/risk",
  "/api/v1/admin/auth/config",
  "/api/v1/admin/auth/operations",
  "/api/v1/admin/email-outbox",
  "/api/v1/admin/audit-logs",
  "/api/v1/admin/storage/operations",
  "/api/v1/admin/operations/metrics",
  "/api/v1/admin/retention/operations",
  "/api/v1/admin/jobs",
  "/api/v1/admin/jobs/operations",
  "/api/v1/admin/jobs/:jobId",
  "/api/v1/admin/plugins/reviews",
  "/api/v1/admin/plugins/operations",
  "/api/v1/admin/systems/operations",
  "/api/v1/admin/rendering/operations",
  "/api/v1/admin/scim/group-role-mappings",
  "/api/v1/admin/scim/group-role-mappings/preview",
  oidcCallbackPath,
  "/api/v1/assets/:assetId/blob",
  "/api/v1/admin/assets/storage",
  "/api/v1/admin/assets/integrity",
  "/api/v1/campaigns/:campaignId/chat/export"
] as const;

function directReadSideEffects(handlerSource: string): string[] {
  const checks: ReadonlyArray<readonly [RegExp, string]> = [
    [/\bstore\.save\s*\(/, "direct store.save"],
    [/\bpruneExpiredSessions\s*\(/, "session pruning"],
    [/\bstore\.state\.[A-Za-z0-9_]+\s*=/, "primary-state assignment"],
    [/\bstore\.state\.[A-Za-z0-9_]+\.(?:push|splice)\s*\(/, "primary-state collection mutation"],
    [/\bappendAssetDeliveryAuditLog\s*\(/, "direct asset-audit mutation"],
    [/\b(?:saveCampaignRecord|saveTableMessage)\s*\(/, "campaign record mutation"],
    [/\bsaveCharacter\s*\(/, "character creation"],
    [/\b(?:saveActorChange|applyCompendiumItem)\s*\(/, "actor or item mutation"],
    [/\b(?:createContentItem|advanceCampaignAggregateRevision)\s*\(/, "content revision"],
    [/\b(?:appendAudit|saveAdminJob)\s*\(/, "direct administration mutation"],
    [/\bappendServerAuditLog\s*\(/, "direct server-audit mutation"]
  ];
  return checks.flatMap(([pattern, label]) => (pattern.test(handlerSource) ? [label] : []));
}

describe("GET read-side-effect contract", () => {
  const getRoutes = nonAiRoutes.filter((route) => route.method === "GET");
  const byPath = new Map(getRoutes.map((route) => [route.path, route]));

  it("locks the audited GET inventory, including the delegated read audits", () => {
    expect(getRoutes).toHaveLength(146);
    expect(byPath.size).toBe(getRoutes.length);
    for (const { name, reads } of routeSources) {
      expect(getRoutes.filter((route) => route.sourceName === name), name).toHaveLength(reads);
    }
    expect(new Set(readSideEffectInventory).size).toBe(26);
    expect(readSideEffectInventory.filter((path) => !byPath.has(path))).toEqual([]);
    expect(getRoutes.filter((route) => route.sourceName === "calculation-override-routes.ts").map((route) => route.path)).toEqual([
      "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/calculation-explanation",
      "/api/v1/campaigns/:campaignId/actors/:actorId/calculation-overrides",
    ]);

    const unclassifiedWrites = getRoutes
      .filter((route) => directReadSideEffects(route.handlerSource).length > 0
        || /\bassetReadAudit\.record\s*\(/.test(route.handlerSource)
        || /\bappend(?:Serialized|Admin)?ReadAudit\s*\(/.test(route.handlerSource))
      .filter((route) => !readSideEffectInventory.includes(route.path as (typeof readSideEffectInventory)[number]))
      .map((route) => route.path);
    expect(unclassifiedWrites).toEqual([]);
  });

  it("queues asset reads for batched audit outside the GET", () => {
    const blob = byPath.get("/api/v1/assets/:assetId/blob")!;
    expect(blob.handlerSource).toContain("assetReadAudit.record(");
    expect(blob.handlerSource).not.toContain("assetReadAudit.flush(");
  });

  it("keeps the OIDC callback as the sole explicit state-mutating GET transaction", () => {
    const callback = byPath.get(oidcCallbackPath);
    expect(callback).toBeDefined();
    expect(callback!.handlerSource).toContain("completeOidcCallback");
    expect(callback!.handlerSource).not.toContain("appendSerializedReadAudit");
    const callbackHelperStart = accountAuthSource.indexOf("async function completeOidcCallback");
    expect(callbackHelperStart).toBeGreaterThanOrEqual(0);
    const callbackHelperSource = accountAuthSource.slice(callbackHelperStart, callbackHelperStart + 5_000);
    expect(callbackHelperSource).toContain("upsertOidcUser");
    expect(callbackHelperSource).toContain("createUserSession");
    expect(callbackHelperSource).toContain("store.save()");
    expect(callbackHelperSource).toContain("flushStore(store)");
  });

  it("requires every other audited GET to be read-only or use serialized append-only audit", () => {
    const failures: string[] = [];
    for (const path of readSideEffectInventory) {
      if (path === oidcCallbackPath) continue;
      const route = byPath.get(path)!;
      const directEffects = directReadSideEffects(route.handlerSource);
      if (directEffects.length > 0) failures.push(`${path}: ${directEffects.join(", ")}`);
      const hasLegacyAudit = /\bappendServerAuditLog\s*\(/.test(route.handlerSource);
      const usesSerializedAudit = /\bappendSerializedReadAudit\s*\(/.test(route.handlerSource);
      if (hasLegacyAudit && !usesSerializedAudit) failures.push(`${path}: read audit is not serialized through appendSerializedReadAudit`);
    }
    expect(failures).toEqual([]);
  });

  it("keeps the named read-audit helper narrow and serialized when it is used", () => {
    const usesHelper = getRoutes.some((route) => route.handlerSource.includes("appendSerializedReadAudit"));
    if (!usesHelper) return;
    const helperStart = Math.max(appSource.indexOf("function appendSerializedReadAudit"), appSource.indexOf("const appendSerializedReadAudit"));
    expect(helperStart).toBeGreaterThanOrEqual(0);
    const helperSource = appSource.slice(helperStart, helperStart + 5_000);
    expect(helperSource).toContain("runExclusive");
    expect(helperSource).toContain("appendServerAuditLog");
    expect(helperSource).toContain("store.save");
  });

  it("wires audited admin routes through the serialized read sink", () => {
    expect(appSource).toMatch(/const adminRoutes: AdminRouteDependencies = \{[^}]*appendReadAudit: appendSerializedReadAudit/);
    expect(appSource).toContain("registerAdminJobRoutes(app, { ...adminRoutes, assetStorage, durableMutations })");
    expect(appSource).toMatch(/registerAdminStorageRoutes\(app, \{\s*\.\.\.adminRoutes,/);
    for (const path of readSideEffectInventory) {
      const route = byPath.get(path)!;
      if (route.sourceName.startsWith("admin-")) expect(route.handlerSource, path).toContain("appendReadAudit(");
    }
  });
});
