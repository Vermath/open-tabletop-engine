import { expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

it("publishes the same seat-safe projection for table tools, actions and campaign snapshots", () => {
  expect(routes.tableTools("camp/a")).toBe("/api/v1/campaigns/camp%2Fa/table-tools");
  const { paths, components } = openApiSpec;
  const actions = paths["/api/v1/campaigns/{campaignId}/table-tools"]!;
  const view = { $ref: "#/components/schemas/TableTools" };
  expect(components.schemas.CampaignSnapshot.properties.tableTools).toEqual(view);
  for (const operation of [actions.get, actions.post]) {
    expect(operation?.responses["200"]?.content?.["application/json"]).toEqual({ schema: view });
  }
  expect(actions.post?.parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", required: true }));
  expect(actions.post?.requestBody?.content["application/json"]).toEqual({ schema: { $ref: "#/components/schemas/TableToolsCommand" } });
  const schemas = components.schemas;
  expect(schemas.TableTools.additionalProperties).toBe(false);
  expect(schemas.TableTools.properties).not.toHaveProperty("receipts");
  expect(schemas.TablePoll.required).not.toContain("votes");
  expect(schemas.TablePoll.required).not.toContain("counts");
  expect(schemas.TablePoll.properties).not.toHaveProperty("memberId");
  const commands = schemas.TableToolsCommand.oneOf;
  const signal = commands.find((shape) => shape.properties.action.enum.includes("pause.request"));
  expect(signal?.required).toEqual(["action"]);
  expect(signal?.additionalProperties).toBe(false);
  for (const shape of commands.filter((shape) => shape !== signal)) expect(shape.required).toContain("expectedUpdatedAt");
});
