import { expect, expectTypeOf, it } from "vitest";
import {
  OpenTabletopClient, type CharacterAdvancementHistory, type CharacterChangeReceipt, type CharacterDuplicatePreview,
} from "./index.js";

it("addresses a private character with encoded IDs and sends the reviewed copy and undo under separate keys", async () => {
  const sent: object[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({
        path: new URL(input.toString()).pathname, method: init?.method ?? "GET",
        key: new Headers(init?.headers).get("Idempotency-Key"),
        ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
      });
      return Response.json({});
    }) as typeof fetch,
  });
  const actor = ["camp/a", "one game", "act?#1"] as const;
  const path = "/api/v1/campaigns/camp%2Fa/systems/one%20game/actors/act%3F%231";
  const expectedUpdatedAt = "2026-12-19T00:00:00.000Z";
  const undo = { expectedUpdatedAt, entryId: "level-2" };
  const copy = { expectedUpdatedAt, reviewHash: "review-1", name: "Kestrel" };
  expectTypeOf(await client.characterAdvancementHistory(...actor)).toEqualTypeOf<CharacterAdvancementHistory>();
  expectTypeOf(await client.previewCharacterDuplicate(...actor)).toEqualTypeOf<CharacterDuplicatePreview>();
  expectTypeOf(await client.duplicateCharacter(...actor, copy, "copy-sheet")).toEqualTypeOf<CharacterChangeReceipt>();
  expectTypeOf(await client.undoCharacterAdvancement(...actor, undo, "undo-step")).toEqualTypeOf<CharacterChangeReceipt>();
  expect(sent).toEqual([
    { path: path + "/advancement/history", method: "GET", key: null },
    { path: path + "/duplicate", method: "GET", key: null },
    { path: path + "/duplicate", method: "POST", key: "copy-sheet", body: copy },
    { path: path + "/advancement/undo", method: "POST", key: "undo-step", body: undo },
  ]);
});
