import { openApiSpec } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient, type AudioCueCommand, type SceneSoundZone } from "./index.js";

it("passes revisioned daylight settings and an explicit reset through the scene client", async () => {
  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      sent.push({ key: new Headers(init?.headers).get("Idempotency-Key"), ...payload });
      return Response.json(payload);
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const scene = await client.updateScene("bank", { daylight: "dusk", expectedUpdatedAt }, "evening");
  expect(scene.daylight).toBe("dusk");
  await client.updateScene("bank", { daylight: null, expectedUpdatedAt }, "clear");
  expect(sent).toEqual([{ key: "evening", daylight: "dusk", expectedUpdatedAt }, { key: "clear", daylight: null, expectedUpdatedAt }]);
});

it("saves private map sounds, plays the reviewed scene and clears the setup", async () => {
  const schemas = openApiSpec.components.schemas;
  for (const schema of [schemas.SceneCreateRequest, schemas.ScenePatchRequest, schemas.Scene]) {
    expect(schema.properties.soundZones).toMatchObject({ maxItems: 12, items: { $ref: "#/components/schemas/SceneSoundZone" } });
  }
  expect(schemas.VisionSnapshot.properties.mapAmbience).toMatchObject({ $ref: "#/components/schemas/MapAmbience" });
  expect(schemas.MapAmbience.properties.layers).toMatchObject({ maxItems: 3, items: { additionalProperties: false, required: ["sound", "volume"] } });
  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const soundZones: SceneSoundZone[] = [{ sound: "forge", walls: "muffle", volume: .75, radius: 400, x: 90, y: 250 }];
  const command: AudioCueCommand = {
    mode: "play", expectedPlaying: [], layers: [{ sound: "map", volume: .6 }],
    scene: { sceneId: "map", expectedUpdatedAt, expectedActiveSceneId: "map", activate: false },
  };
  await client.updateScene("map", { soundZones, expectedUpdatedAt }, "place");
  await client.applyAudioCue("campaign", command, "play");
  await client.updateScene("map", { soundZones: [], expectedUpdatedAt }, "clear");
  expect(sent).toEqual([{ soundZones, expectedUpdatedAt }, command, { soundZones: [], expectedUpdatedAt }]);
});
