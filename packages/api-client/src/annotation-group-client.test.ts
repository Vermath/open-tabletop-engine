import { openApiSpec, type Scene } from "@open-tabletop/api-contracts";
import { expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient, type SceneAnnotationGroupRequest } from "./index.js";

it("uses one typed annotation collection PATCH with a revision and retry identity per group", async () => {
  const operation = openApiSpec.paths["/api/v1/scenes/{sceneId}/annotations"]!.patch!;
  expect(operation.requestBody).toMatchObject({ content: { "application/json": { schema: { oneOf: [
    { required: ["annotationIds", "expectedUpdatedAt", "action", "delta"], additionalProperties: false },
    { required: ["annotationIds", "expectedUpdatedAt", "action", "color"], additionalProperties: false },
    { required: ["annotationIds", "expectedUpdatedAt", "action"], additionalProperties: false,
      properties: { annotationIds: { maxItems: 100, minItems: 1, uniqueItems: true } } },
  ] } } } });
  const calls: Array<{ url: string; method?: string; body: unknown; key: string | null }> = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: url.toString(), method: init?.method, body: JSON.parse(String(init?.body)),
        key: new Headers(init?.headers).get("Idempotency-Key") });
      return Response.json({});
    }) as typeof fetch,
  });
  const reviewed = { annotationIds: ["mark/1", "mark/2"], expectedUpdatedAt: "2026-12-07T12:00:00.000Z" };
  const commands: SceneAnnotationGroupRequest[] = [
    { ...reviewed, action: "move", delta: { x: 12.75, y: 0 } },
    { ...reviewed, action: "recolor", color: "#abc123" },
    { ...reviewed, action: "delete" },
  ];
  for (const command of commands) {
    const result = client.editSceneAnnotationGroup("map/one", command, "group-" + command.action);
    expectTypeOf(result).toEqualTypeOf<Promise<Scene>>();
    await result;
  }
  expect(calls).toEqual(commands.map((body) => ({
    url: "https://api.test/api/v1/scenes/map%2Fone/annotations", method: "PATCH", key: "group-" + body.action, body,
  })));
});
