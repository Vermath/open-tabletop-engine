import type { AiProvider, AiProviderRequest } from "@open-tabletop/ai-core";
import { seedState, type Scene } from "@open-tabletop/core";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { drawMapPicture, groundUnder, mapReadingPrompt, mapSquares, parseMapReading, readMapWithAi, savedMapReading, settleFootprint } from "./map-reading.js";
import { scenePayloadForUser } from "./scene-payloads.js";
import { MemoryStateStore } from "./store.js";

const scene = { id: "s", campaignId: "camp", width: 500, height: 300, gridSize: 50, gridType: "square", backgroundAssetId: "map", metadata: {} } as unknown as Scene;
/** Two banks, a river between them, and a bridge across the middle. */
const river = ["...~~~~...", "...~~~~...", "..........", "...~~~~...", "...~~~~...", "#..~~~~..."];
const answer = (rows = river, more: object = {}) => JSON.stringify({ rows, party: { column: 1, row: 2 }, enemies: { column: 8, row: 2 }, ...more });
const reading = parseMapReading(answer(), scene, "map")!;
const at = (column: number, row: number, cells = 1) => ({ x: column * 50, y: row * 50, width: cells * 50, height: cells * 50 });

describe("reading a battle map", () => {
  it("asks about the squares the grid has, and joins cells on huge maps", () => {
    expect(mapSquares(scene)).toMatchObject({ columns: 10, rows: 6, step: 1 });
    expect(mapReadingPrompt(scene)).toContain("10 columns (0 to 9");
    expect(mapSquares({ ...scene, width: 5_000, height: 5_000 })).toMatchObject({ step: 4, size: 200, columns: 25, rows: 25 });
    expect(mapSquares({ ...scene, gridOrigin: { x: 75, y: 25 } })).toMatchObject({ x: 25, y: 25, columns: 9, rows: 5 });
  });

  it("forgives a miscounted row and drops an answer about some other map", () => {
    expect(reading).toMatchObject({ assetId: "map", step: 1, rows: river, party: { column: 1, row: 2 } });
    expect(parseMapReading(answer(river.map((row, index) => index ? row : row.slice(1))), scene, "map")!.rows.every((row) => row.length === 10)).toBe(true);
    expect(parseMapReading(answer(river.slice(1)), scene, "map")!.rows).toHaveLength(6);
    expect(parseMapReading(answer(river, { party: { column: 40, row: 2 } }), scene, "map")!.party).toBeUndefined();
    for (const useless of ["The map shows a river.", answer(river.slice(3)), answer(river.map(() => "~~~~~~~~~~"))]) expect(parseMapReading(useless, scene, "map")).toBeUndefined();
  });

  it("knows the bank from the river and the bridge from the wall", () => {
    expect([groundUnder(scene, reading, at(1, 0)), groundUnder(scene, reading, at(4, 0)), groundUnder(scene, reading, at(4, 2)), groundUnder(scene, reading, at(0, 5))]).toEqual(["clear", "hazard", "clear", "solid"]);
    // A large creature needs room for all of it.
    expect(groundUnder(scene, reading, at(2, 0, 2))).toBe("hazard");
  });

  it("moves people to the nearest free ground and leaves everybody else alone", () => {
    expect(settleFootprint(scene, at(1, 1), [], reading)).toEqual(at(1, 1));
    expect(settleFootprint(scene, at(3, 1), [], reading)).toEqual(at(2, 1));
    expect(settleFootprint(scene, at(3, 1), [at(2, 1)], reading)).toEqual(at(3, 2));
    const ogre = settleFootprint(scene, at(4, 3, 2), [], reading);
    expect(groundUnder(scene, reading, ogre)).toBe("clear");
    expect(settleFootprint(scene, at(4, 0), [], reading, true)).toEqual(at(4, 0));
  });

  it("only trusts a saved reading for the map it was made from", () => {
    const saved = { ...scene, metadata: { mapReading: reading } } as unknown as Scene;
    expect(savedMapReading(saved)).toEqual(reading);
    expect(savedMapReading({ ...saved, backgroundAssetId: "another" })).toBeUndefined();
    expect(savedMapReading({ ...saved, gridSize: 25 })).toBeUndefined();
  });

  it("keeps the notes from players, who would learn where enemies start", () => {
    const store = new MemoryStateStore(seedState());
    const place = store.state.scenes[0]!;
    place.metadata = { ...place.metadata, mapReading: reading, mood: "grim" };
    expect(scenePayloadForUser(store, "usr_demo_gm", place)).toMatchObject({ metadata: { mapReading: reading } });
    const seen = scenePayloadForUser(store, "usr_demo_player", place);
    expect(seen).toMatchObject({ metadata: { mood: "grim" } });
    expect(JSON.stringify(seen)).not.toContain("mapReading");
  });

  it("draws the grid and the people onto the picture the model sees", async () => {
    const map = await sharp({ create: { width: 50, height: 30, channels: 3, background: "#2244aa" } }).png().toBuffer();
    const drawn = await drawMapPicture(scene, map, [{ ...at(1, 1), disposition: "hostile" }]);
    expect(await sharp(drawn.body).metadata()).toMatchObject({ format: "png", width: drawn.width, height: drawn.height });
    const pixel = async (x: number, y: number) => [...await sharp(drawn.body).removeAlpha().extract({ left: Math.round(x), top: Math.round(y), width: 1, height: 1 }).raw().toBuffer()];
    const scale = (drawn.width - 68) / 500;
    const [red, , blue] = await pixel(34 + 62 * scale, 34 + 75 * scale);
    expect(red).toBeGreaterThan(blue!);
    const [water, , deep] = await pixel(34 + 225 * scale, 34 + 25 * scale);
    expect(deep).toBeGreaterThan(water!);
  });

  it("asks the campaign's model, and places without a reading when that fails", async () => {
    const map = await sharp({ create: { width: 50, height: 30, channels: 3, background: "#2244aa" } }).png().toBuffer();
    const seen: AiProviderRequest[] = [];
    const provider = (content: string) => ({ id: "eyes", label: "Eyes", async *stream(request: AiProviderRequest) { seen.push(request); if (!content) throw new Error("offline"); yield { type: "message.completed", content }; } }) as unknown as AiProvider;
    const read = (content: string) => readMapWithAi({ provider: provider(content), scene, assetId: "map", map, model: { model: "flagship" } });
    expect(await read(answer())).toEqual(reading);
    expect(seen[0]).toMatchObject({ surface: "map_reading", model: "flagship", tools: [], messages: [{ parts: [{ type: "image_url", mimeType: "image/png" }] }] });
    expect(await read("")).toBeUndefined();
    expect(await readMapWithAi({ provider: undefined, scene, assetId: "map", map, model: {} })).toBeUndefined();
  });
});
