import { openApiSpec, type TokenFace, type TokenFaceCommand } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("keeps token face setup and flips on the normal revisioned token methods", async () => {
  const { TokenCreateRequest, TokenPatchRequest, TokenFaceList, CampaignSnapshot } = openApiSpec.components.schemas;
  expect(TokenCreateRequest.properties.tokenFaces).toHaveProperty("$ref");
  expect(TokenPatchRequest.properties.faceChange).toHaveProperty("$ref");
  expect(TokenFaceList).toMatchObject({ minItems: 2, maxItems: 12 });
  expect(CampaignSnapshot.properties.tokenFaceSets).toMatchObject({ type: "array" });
  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ payload: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get("idempotency-key") });
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const tokenFaces: TokenFace[] = [{ label: "One", imageAssetId: "a" }, { label: "Two", imageAssetId: "b" }];
  const commands: TokenFaceCommand[] = [{ action: "next" }, { action: "roll" }, { action: "show", imageAssetId: "b" },
    { action: "set", faces: tokenFaces }, { action: "set", faces: null }];
  await client.createToken("map", { expectedUpdatedAt, tokenFaces }, "create-token");
  for (const faceChange of commands) await client.updateToken("token", { expectedUpdatedAt, faceChange }, "flip-" + faceChange.action);
  expect(sent).toEqual([
    { payload: { expectedUpdatedAt, tokenFaces }, key: "create-token" },
    ...commands.map((faceChange) => ({ payload: { expectedUpdatedAt, faceChange }, key: "flip-" + faceChange.action })),
  ]);
});
