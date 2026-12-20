import { openApiSpec, type Wall } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("supports a blocked side on wall creation, flip and return to two-way sight with independent movement", async () => {
  const { Wall: record, WallInput: input } = openApiSpec.components.schemas;
  for (const type of [record, input]) {
    expect(type.properties.blocksVisionFrom).toMatchObject({ type: "string", enum: ["both", "left", "right"] });
  }
  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const barrier: Omit<Wall, "id"> = { x1: 100, x2: 100, y1: 0, y2: 300, blocksMovement: false, blocksVision: true, blocksVisionFrom: "left" };
  await client.createWall("map", { expectedUpdatedAt, ...barrier }, "place-wall");
  await client.updateWall("map", "wall", { expectedUpdatedAt, blocksVisionFrom: "right" }, "flip-direction");
  await client.updateWall("map", "wall", { expectedUpdatedAt, blocksVisionFrom: "both" }, "restore-direction");
  expect(sent).toEqual([{ expectedUpdatedAt, ...barrier }, { expectedUpdatedAt, blocksVisionFrom: "right" }, { expectedUpdatedAt, blocksVisionFrom: "both" }]);
});
