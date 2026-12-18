import { openApiSpec, routes, type TableRuleCommand, type TableRules } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("binds activation to the GM, exact preview and revision, preserving the retry key", async () => {
  const campaignId = "camp/one";
  const board: TableRules = { campaignId, rules: [], history: [], paused: false, pending: [], updatedAt: "2026-07-08T09:00:00.000Z" };
  const requests: Array<{ url: string; body?: unknown; key: string | null }> = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (path, init) => {
      requests.push({ url: String(path), body: init?.body ? JSON.parse(String(init.body)) : undefined,
        key: new Headers(init?.headers).get("idempotency-key") });
      return Response.json(board);
    },
  });
  const command: TableRuleCommand = {
    action: "arm", id: "alarm", expectedUserId: "gm", expectedUpdatedAt: board.updatedAt, previewKey: "reviewed",
  };
  expect(await client.tableRules(campaignId)).toEqual(board);
  expect(await client.updateTableRules(campaignId, command, "same-key")).toEqual(board);
  const url = "https://api.test/api/v1/campaigns/camp%2Fone/table-rules";
  expect(routes.tableRules(campaignId)).toBe(new URL(url).pathname);
  expect(requests).toEqual([{ url, key: null }, { url, body: command, key: "same-key" }]);
});

it("documents a private projection without authorizations or receipts in commands and optional snapshots", () => {
  const { paths, components } = openApiSpec;
  const route = paths["/api/v1/campaigns/{campaignId}/table-rules"]!;
  const view = { $ref: "#/components/schemas/TableRules" };
  for (const endpoint of [route.get, route.post]) {
    expect(endpoint?.responses["200"]?.content?.["application/json"]).toEqual({ schema: view });
  }
  expect(route.post?.parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", required: true }));
  expect(route.post?.requestBody?.content["application/json"]).toEqual({ schema: { $ref: "#/components/schemas/TableRuleCommand" } });
  const { CampaignSnapshot, TableRules, TableRuleCommand } = components.schemas;
  expect(CampaignSnapshot.properties.tableRules).toEqual(view);
  expect(CampaignSnapshot.required).not.toContain("tableRules");
  expect(JSON.stringify(TableRules)).not.toMatch(/authorization|receipts|sourceRevision/);
  for (const shape of TableRuleCommand.oneOf) {
    expect(shape.additionalProperties).toBe(false);
    expect(shape.required).toEqual(expect.arrayContaining(["action", "expectedUserId", "expectedUpdatedAt"]));
  }
});
