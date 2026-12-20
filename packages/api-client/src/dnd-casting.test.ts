import { openApiSpec } from "@open-tabletop/api-contracts";
import { describe, expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient, type SystemActorRollInput } from "./index.js";

describe("D&D casting requests", () => {
  it.each(["ritualCast", "usePactSlot"] as const)("forwards %s in the reviewed request only", async (choice) => {
    expectTypeOf<SystemActorRollInput[typeof choice]>().toEqualTypeOf<boolean | undefined>();
    expect(openApiSpec.components.schemas.SystemActorActionRequest.properties[choice]).toMatchObject({ type: "boolean" });
    const captured: unknown[] = [];
    const client = new OpenTabletopClient("http://api.test", {
      fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        captured.push(body);
        return new Response(JSON.stringify(body.prepare
          ? { status: "ready", preparation: { request: body } } : { usage: { ritualCast: choice === "ritualCast" } }),
        { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch
    });
    const preview = await client.prepareDnd5eSrdAction("c", "a", {
      rollId: "spell-book-effect", [choice]: true, consumeResources: true, prepare: true, commit: false
    }, { idempotencyKey: "cast-preview" });
    expect(preview.preparation?.request[choice]).toBe(true);
    const commit = { preparedPreviewKey: "cast-preview", expectedUpdatedAt: "2026-01-01T00:00:00.000Z" };
    const result = await client.commitDnd5eSrdAction("c", "a", commit, { idempotencyKey: "cast-commit" });
    expect(result.usage?.ritualCast).toBe(choice === "ritualCast");
    expect(captured[1]).toEqual(commit);
  });
});
