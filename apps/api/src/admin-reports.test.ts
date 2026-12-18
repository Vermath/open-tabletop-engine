import { type AuditLog } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";
import {
  characterTemplatesForSystem,
  compendiumEntryForSystem,
  UnsupportedSystemCapabilityError,
} from "./system-catalog.js";

const headers = { "x-user-id": "usr_demo_gm" };

function adminStore() {
  const store = new MemoryStateStore();
  store.state.users.find((user) => user.id === "usr_demo_gm")!.serverAdmin = true;
  return store;
}

describe("server operation reports", () => {
  it("includes both time boundaries, orders equivalent dates by ID and filters before limiting", async () => {
    const store = adminStore();
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-02T00:00:00.000Z";
    const entry = (id: string, createdAt: string, campaignId = "camp_demo"): AuditLog => ({
      id,
      campaignId,
      actorType: "user",
      actorUserId: "usr_demo_gm",
      action: "campaign.report",
      targetType: "actor",
      targetId: "target",
      createdAt,
      updatedAt: createdAt,
    });
    const fixtures = [
      entry("row_1", start),
      entry("row_2", end),
      entry("row_3", "2026-01-02T02:00:00.000+02:00"),
      entry("row_4", end, "other"),
      entry("row_5", "2026-01-02T00:00:00.001Z"),
      entry("row_6", "2025-12-31T23:59:59.999Z"),
    ];
    store.state.auditLogs.push(...fixtures);
    const app = await buildApp({ store });
    const path = "/api/v1/admin/audit-logs";
    const filters = new URLSearchParams({
      campaignId: " camp_demo ",
      actorUserId: "usr_demo_gm",
      actorType: "user",
      action: "campaign.report",
      targetType: "actor",
      targetId: "target",
      since: start,
      until: end,
    });
    try {
      const result = await app.inject({ method: "GET", url: `${path}?${filters}`, headers });
      expect(result.statusCode).toBe(200);
      expect(result.json().auditLogs.map((log: AuditLog) => log.id)).toEqual(["row_3", "row_2", "row_1"]);
      expect(result.json().summary.byCampaign).toEqual([{ code: "camp_demo", count: 3 }]);
      const ndjson = await app.inject({
        method: "GET",
        url: `${path}?${filters}&limit=2&format=ndjson`,
        headers,
      });
      expect(ndjson.statusCode).toBe(200);
      expect(
        ndjson.body
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line).id),
      ).toEqual(["row_3", "row_2"]);
      expect(store.state.auditLogs.filter((log) => log.id.startsWith("row_"))).toEqual(fixtures);
      const repeated = await app.inject({
        method: "GET",
        url: `${path}?campaignId=A&campaignId=B`,
        headers,
      });
      expect(repeated.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it("keeps uninstalled IDs in usage totals without inventing supported runtimes", async () => {
    const store = adminStore();
    const actor = store.state.actors[0]!;
    store.state.actors.push(
      { ...actor, id: "actor_uninstalled", systemId: "uninstalled" },
      { ...actor, id: "actor_special", systemId: "generic-fantasy", type: "constructor" },
    );
    const app = await buildApp({ store });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/admin/systems/operations",
        headers,
      });
      expect(response.statusCode).toBe(200);
      const report = response.json();
      expect(report.actorSystemCounts.uninstalled).toBe(1);
      expect(report.systems.map((system: { id: string }) => system.id)).not.toContain("uninstalled");
      expect(
        report.systems.find((system: { id: string }) => system.id === "generic-fantasy").usage
          .actorTypeCounts.constructor,
      ).toBe(1);
    } finally {
      await app.close();
    }
  });

  it.each(["constructor", "__proto__", "uninstalled"])("rejects non-runtime catalog IDs (%s)", (id) => {
    expect(() => characterTemplatesForSystem(id)).toThrow(UnsupportedSystemCapabilityError);
    expect(() => compendiumEntryForSystem(id, "fire-bolt")).toThrow(UnsupportedSystemCapabilityError);
  });
});
