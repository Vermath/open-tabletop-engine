import { describe, expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

describe("rollable table contracts", () => {
  it("encodes stable campaign/table IDs and reserves table attribution for server responses", () => {
    expect(routes.drawRollableTable("camp/a", "tbl/b")).toBe("/api/v1/campaigns/camp%2Fa/rollable-tables/tbl%2Fb/draw");
    const { schemas } = openApiSpec.components;
    expect(schemas.ChatMessage.properties).toHaveProperty("rollableTableId");
    expect(schemas.ChatMessageCreateRequest.properties).not.toHaveProperty("rollableTableId");
    const draw = openApiSpec.paths["/api/v1/campaigns/{campaignId}/rollable-tables/{tableId}/draw"]?.post;
    expect(draw?.parameters).toContainEqual(expect.objectContaining({ in: "header", name: "Idempotency-Key", required: true }));
    expect(draw?.responses["200"]).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/ChatMessage" } } } });
    expect(draw?.requestBody).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/RollableTableDraw" } } } });
  });

  it("restricts row links to typed records and keeps weighted tickets server-owned", () => {
    const { schemas } = openApiSpec.components;
    expect(schemas.RollableTableFields.properties.entries.items.properties.link).toMatchObject({
      additionalProperties: false, required: ["kind", "id"],
      properties: { kind: { enum: ["journal", "actor", "item"] }, id: { minLength: 1 } },
    });
    expect(schemas.ChatMessageCreateRequest.properties).not.toHaveProperty("tableDraws");
    expect(schemas.ChatMessage.properties.tableDraws).toMatchObject({
      minItems: 1, maxItems: 6, items: { $ref: "#/components/schemas/TableDrawReceipt" },
    });
    expect(schemas.TableDrawReceipt).toMatchObject({
      additionalProperties: false, required: ["tableId", "tableUpdatedAt", "entryIndex", "ticket", "ticketCount"],
      properties: {
        entryIndex: { minimum: 0, maximum: 99 },
        ticket: { minimum: 1, maximum: 1_000_000 },
        ticketCount: { minimum: 1, maximum: 1_000_000 },
      },
    });
  });

  it("retains single draws and requires exact revisions for both multi-result modes", () => {
    const modes = openApiSpec.components.schemas.RollableTableDraw.oneOf;
    expect(modes[0]?.required).toEqual(["visibility"]);
    expect(modes[1]).toMatchObject({ required: ["visibility", "expectedUpdatedAt", "count"], properties: { count: { minimum: 2, maximum: 6 } } });
    expect(modes[2]).toMatchObject({
      required: ["visibility", "expectedUpdatedAt", "linked"],
      properties: { linked: { maxItems: 2, items: { required: ["tableId", "expectedUpdatedAt"] } } },
    });
    expect(modes.every((mode) => mode.additionalProperties === false)).toBe(true);
  });
});
