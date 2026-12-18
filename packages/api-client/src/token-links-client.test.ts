import { openApiSpec, type Token, type TokenPatchInput as ContractPatch } from "@open-tabletop/api-contracts";
import { expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient, type TokenPatchInput } from "./index.js";

it("allows explicit unlinking only in a token patch and transmits omissions unchanged", async () => {
  expectTypeOf<TokenPatchInput>().toEqualTypeOf<ContractPatch>();
  expectTypeOf<TokenPatchInput["actorId"]>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<TokenPatchInput["imageAssetId"]>().toEqualTypeOf<string | null | undefined>();
  expectTypeOf<Token["actorId"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Token["imageAssetId"]>().toEqualTypeOf<string | undefined>();
  const schema = openApiSpec.components.schemas;
  for (const key of ["actorId", "imageAssetId"] as const) {
    for (const token of [schema.Token, schema.TokenCreateRequest]) expect(token.properties[key].type).toBe("string");
    expect(schema.TokenPatchRequest.properties[key]).toMatchObject({ type: ["string", "null"], minLength: 1 });
  }

  const requests: unknown[] = [];
  const client = new OpenTabletopClient("https://table.test", {
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(url), method: init?.method, key: new Headers(init?.headers).get("Idempotency-Key"),
        body: JSON.parse(String(init?.body)) });
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-12-18T00:00:00.000Z";
  await client.updateToken("hero", { expectedUpdatedAt, actorId: null }, "detach-actor");
  await client.updateToken("hero", { expectedUpdatedAt, imageAssetId: null }, "clear-art");
  const url = "https://table.test/api/v1/tokens/hero";
  expect(requests).toEqual([
    { url, method: "PATCH", key: "detach-actor", body: { expectedUpdatedAt, actorId: null } },
    { url, method: "PATCH", key: "clear-art", body: { expectedUpdatedAt, imageAssetId: null } },
  ]);
});
