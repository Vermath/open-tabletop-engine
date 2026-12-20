import { openApiSpec, validSceneMix } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient, type AudioCueCommand, type SceneMixLayer } from "./index.js";

const sceneMix: SceneMixLayer[] = [
  { kind: "ambient", sound: "stream", volume: 1 },
  { kind: "music", trackId: "aud_lute", volume: .6 },
  { kind: "sfx", sound: "shimmer", volume: 0 },
];

it("keeps named cues and URLs off the wire and separates preparing, playing and clearing a scene mix", async () => {
  const schemas = openApiSpec.components.schemas;
  for (const schema of [schemas.SceneCreateRequest, schemas.ScenePatchRequest, schemas.Scene]) {
    expect(schema.properties.sceneMix).toMatchObject({ maxItems: 3, items: { $ref: "#/components/schemas/SceneMixLayer" } });
  }
  expect(schemas.SceneMixLayer.oneOf).toMatchObject([
    { additionalProperties: false, required: ["kind", "sound", "volume"] },
    { additionalProperties: false, required: ["kind", "trackId", "volume"] },
  ]);

  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      sent.push({ key: new Headers(init?.headers).get("Idempotency-Key"), ...payload });
      return Response.json(payload);
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-11-12T14:00:00.000Z";
  const cue: AudioCueCommand = {
    mode: "mix", expectedPlaying: [], layers: [
      { sound: "stream", volume: 1 }, { trackId: "aud_lute", expectedUpdatedAt, volume: .6 }, { sound: "shimmer", volume: 0 },
    ],
    scene: { sceneId: "glen", expectedUpdatedAt, expectedActiveSceneId: "glen", activate: false },
  };
  await client.createScene("campaign", { name: "Glen", expectedUpdatedAt, sceneMix }, "add");
  const result = await client.updateScene("glen", { sceneMix, expectedUpdatedAt }, "prepare");
  expect(result.sceneMix).toEqual(sceneMix);
  await client.applyAudioCue("campaign", cue, "run");
  await client.updateScene("glen", { expectedUpdatedAt, sceneMix: [] }, "clear");
  expect(sent).toEqual([{ key: "add", name: "Glen", expectedUpdatedAt, sceneMix }, { key: "prepare", expectedUpdatedAt, sceneMix },
    { key: "run", ...cue }, { key: "clear", expectedUpdatedAt, sceneMix: [] }]);
});

it("accepts one source per layer and rejects ambiguous, overlong, invalid or decorated sources", () => {
  expect(validSceneMix(sceneMix)).toBe(true);
  expect(validSceneMix([])).toBe(true);
  for (const value of [null, {}, [null], [...sceneMix, ...sceneMix], [sceneMix[0], sceneMix[0]],
    [{ ...sceneMix[0], sound: "shimmer" }], [{ ...sceneMix[0], sound: "constructor" }], [{ ...sceneMix[0], volume: NaN }],
    [{ ...sceneMix[0], trackId: "abc" }], [{ ...sceneMix[1], trackId: "/a/b" }], [{ ...sceneMix[1], trackId: "a".repeat(201) }],
    [{ ...sceneMix[1], trackId: "https://example.com/cue" }], [{ ...sceneMix[1], name: "Hidden" }],
  ]) expect(validSceneMix(value)).toBe(false);
});
