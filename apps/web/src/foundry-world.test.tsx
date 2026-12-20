import { foundryAdapterId, foundryLimits, foundryNameKey, wallBlocksMovement, wallBlocksVision, type MapAsset } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FoundryRecordInspector } from "./foundry-world-inspector.js";
import {
  emptyFoundryEdits, foundryPreviewRequest, inspectFoundrySelection, reviewFoundryWorld, uniqueFoundryNames,
  type FoundryCandidate
} from "./foundry-world-review.js";
import { availableWorldArt, defaultWorldChoices, plainText, readFoundryFiles, type WorldSource } from "./foundry-world-source.js";

const abort = new AbortController().signal;
const file = (name: string, data: unknown) => {
  const body = typeof data === "string" ? data : JSON.stringify(data);
  return { name, size: new TextEncoder().encode(body).length, text: async () => body };
};
const from = (value: unknown) => readFoundryFiles([file("world.json", value)], abort);
const review = (source: WorldSource) => reviewFoundryWorld(source, [], defaultWorldChoices);
const scene = {
  name: "Marsh", width: 600, height: 400, padding: .1,
  grid: { type: 3, size: 50, distance: 10, offsetX: 5, offsetY: -2 },
  walls: [
    { c: [90, 150, 700, 150] }, { c: [200, 150, 200, 250], door: 1, ds: 2 },
    { c: [200, 250, 200, 300], door: 1, ds: 1 }, { c: [200, 300, 200, 350], sight: 0 },
    { c: [200, 350, 200, 450], door: 2, ds: 1 }, { c: [50, 0, 55, 50] },
  ],
  lights: [
    { x: 275, y: 200, config: { dim: 12, bright: 5, color: 0xffdd77, angle: 90 } },
    { x: 300, y: 250, config: { dim: 5, luminosity: -.5 } }, { x: 450, y: 400, hidden: true, dim: 2 }
  ],
  tokens: [{ name: "Guide", x: 200, y: 300, width: 2, height: 1, rotation: -90, hidden: true, sight: { enabled: true, range: 30 },
    disposition: -1, actorId: "a1", ownership: { externalPlayer: 2 } }]
};
const guide = {
  _id: "a1", name: "Guide", type: "character", flags: { foreign: true }, ownership: { somebody: 3 },
  system: {
    attributes: { hp: { value: 7, max: 11 }, ac: { value: 14 }, movement: { walk: 25 } },
    details: { biography: { value: "<p>Knows the river.</p>" } },
    abilities: { str: { value: 9 }, int: { value: 17, proficient: 1 } },
    skills: { ste: { value: 2 }, arc: { value: 1 }, ath: { value: .5 } },
    currency: { gp: 15, sp: 7 }, spells: { spell1: { value: 2, max: 3 }, pact: { level: 3 } }
  },
  items: [
    { name: "Wizard", type: "class", system: { levels: 3, hitDice: "d6", hitDiceUsed: 2 } },
    { name: "Swift", type: "spell", system: { level: 1, preparation: { prepared: true }, activities: { run: "doSomething()" } } },
    { name: "Whistle", type: "tool", data: { data: { quantity: 4, weight: { value: 1, units: "kg" }, price: { value: 5, denomination: "sp" } } } },
    { name: "Ignored", type: "script", command: "invoked()" }
  ]
};

function inspect(row: FoundryCandidate) {
  return renderToStaticMarkup(<FoundryRecordInspector row={row} choices={defaultWorldChoices} edits={emptyFoundryEdits}
    setChoices={vi.fn()} setEdits={vi.fn()} />);
}

describe("local Foundry files", () => {
  it("recognizes JSON wrappers and typed documents, UTF-8 text collections and legacy revisions", async () => {
    const source = await readFoundryFiles([
      file("actors.json", { actors: [guide] }),
      file("world.json", { adventure: { journal: [{ name: "One", content: "Page" }], users: [{ password: "ignored" }] } }),
      file("index.jsonl", '\uFEFF{"type":"backpack","name":"Pack"}\n{"results":[],"name":"Table"}'),
      file("scenes.db", [
        { $$indexCreated: { fieldName: "x" } }, { _id: "a", name: "Earlier" }, { _id: "b", name: "Deleted" },
        { _id: "a", name: "Latest" }, { _id: "b", $$deleted: true }
      ].map((row) => JSON.stringify(row)).join("\r\n")),
      file("export.json", { documentName: "JournalEntry", data: { name: "Labelled" } }),
      file("macros.ndjson", { command: "ignored" })
    ], abort);
    expect(source.documents.map(({ kind, record }) => [kind, record.name])).toEqual([
      ["actor", "Guide"], ["journal", "One"], ["item", "Pack"], ["rollable_table", "Table"],
      ["scene", "Latest"], ["journal", "Labelled"]
    ]);
    expect(source.ignored).toEqual(expect.arrayContaining(["world.json.adventure.users", "macros.ndjson"]));
    expect(JSON.stringify(source)).not.toContain("Earlier");
  });

  it("rejects binaries, malformed lines, package manifests and oversized files, and aborts superseded selection", async () => {
    await expect(from({ title: "Manifest", systems: ["game"] })).rejects.toThrow(/No supported documents/);
    await expect(from({ command: "ignored()", type: "character" })).rejects.toThrow(/No supported documents/);
    await expect(from([{ type: "script", command: "run" }, { password: "no" }])).rejects.toThrow(/No supported documents/);
    await expect(from("{}\n\nbad")).rejects.toThrow(/line 3/);
    await expect(from("x\u0000")).rejects.toThrow(/UTF-8 JSON text/);
    await expect(from(Array.from({ length: 1001 }, () => guide))).rejects.toThrow(/1,000/);
    const text = vi.fn(async () => "");
    for (const source of [{ name: "file.zip", size: 2 }, { name: "data.json", size: foundryLimits.bytes + 1 }]) {
      await expect(readFoundryFiles([{ ...source, text }], abort)).rejects.toThrow(/Choose/);
    }
    expect(text).not.toHaveBeenCalled();
    const cancel = new AbortController();
    await expect(readFoundryFiles([{ name: "doc.json", size: 2, text: async () => { cancel.abort(); return "{}"; } }], cancel.signal))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("extracts labels and prose as inert text without dereferencing external links", () => {
    const input = 'Data: notes<p>Read @UUID[Scene.foo]{the sign} &amp; &#x1f985;.</p><script>run()</script>' +
      '<img src="https://never-fetch.invalid">[[1d20]]\n![seal](file.png) <svg><title>secret</title></svg>' +
      'javascript:run data:image/png;base64,remote';
    expect(plainText(input)).toBe("Data: notes\nRead the sign & 🦅.\n\nseal");
    expect(plainText("&#60;script&#62; &lt;safe&gt;")).toBe("‹script› ‹safe›");
  });
});

describe("map preview and image choices", () => {
  it("uses image-relative coordinates, clips geometry and preserves door state, vision and basic lighting", async () => {
    const source = await from(scene);
    const row = review(source).rows[0]!;
    expect(row.error).toBeUndefined();
    expect(row.document?.data).toMatchObject({
      gridType: "hex-pointy", gridOrigin: { x: 30, y: -2 }, gridSize: 50,
      walls: [
        { kind: "wall", x1: 0, y1: 100, x2: 600, y2: 100 },
        { kind: "door", locked: true, open: false, blocksVision: true },
        { kind: "door", locked: false, open: true, blocksMovement: true, blocksVision: true },
        { kind: "window", blocksVision: false, blocksMovement: true },
        { kind: "door", concealed: true, locked: false, open: false, blocksVision: true, blocksMovement: true }
      ],
      lights: [
        { kind: "light", x: 175, y: 150, radius: 60, brightRadius: 25, color: "#ffdd77" },
        { kind: "darkness", x: 200, y: 200, radius: 25 }
      ],
      tokens: [{ x: 100, y: 250, width: 100, height: 50, rotation: 270, actorSourceId: "a1",
        hidden: true, visionEnabled: true, visionRadius: 150, disposition: "hostile" }]
    });
    if (row.document?.kind !== "scene") throw new Error("Expected a scene");
    const door = { ...row.document.data.walls[2]!, id: "door" };
    expect([wallBlocksMovement(door), wallBlocksVision(door)]).toEqual([false, false]);
    const shut = { ...door, open: false };
    expect([wallBlocksMovement(shut), wallBlocksVision(shut)]).toEqual([true, true]);
    expect(row.notes.unsupported).toContain("tokens.ownership");
    const html = inspect(row);
    expect(html).toContain('aria-label="Map preview from Marsh"');
    expect(html).toContain('data-segments="closed"');
    expect(html).toContain('data-segments="open"');
    expect(html).toContain('data-segments="window"');
    expect(html).toContain('cx="150" cy="275"');
    expect(html).not.toContain("externalPlayer");
    const kept = reviewFoundryWorld(source, [], { ...defaultWorldChoices, subtractPadding: false, walls: false, lights: false });
    expect(kept.rows[0]!.document?.data).toMatchObject({ walls: [], lights: [], tokens: [{ x: 200, y: 300 }] });
  });

  it("accepts legacy grid and light data and lets the GM omit an oversized layer", async () => {
    const source = await from({
      name: "Old", gridType: 5, grid: 40, gridDistance: 5, width: 1000, height: 600, tokenVision: false,
      dimensions: { sceneX: 40, sceneY: 80 }, walls: Array(513).fill({ c: [100, 200, 300, 400] }),
      ambientLights: [{ x: 100, y: 200, dim: -10, bright: 5, walls: false }]
    });
    expect(review(source).rows[0]!.error).toMatch(/513 walls/);
    const { rows } = reviewFoundryWorld(source, [], { ...defaultWorldChoices, walls: false });
    expect(rows[0]!.document?.data).toMatchObject({
      gridSize: 40, gridType: "hex-flat", gridOrigin: { x: 0, y: 20 }, visibilityMode: "fog", walls: [],
      lights: [{ x: 60, y: 120, kind: "darkness", shadows: false, radius: 80, brightRadius: 40 }]
    });
  });

  it("restricts automatic matches to unique clean campaign images and requires an active choice for each tile", async () => {
    const image: MapAsset = {
      id: "a", campaignId: "camp", name: "My map.PNG", url: "/assets/example", mimeType: "image/png", sizeBytes: 45,
      storage: { provider: "local", key: "a" }, security: { status: "clean", scanner: "local", scannedAt: "", findings: [] },
      createdAt: "", updatedAt: ""
    };
    const other = { ...image, id: "b" };
    const art = availableWorldArt([
      image, { ...image, campaignId: "elsewhere" }, { ...image, storage: undefined }, { ...image, security: undefined },
      { ...image, lifecycle: { status: "archived" } }, { ...image, lifecycle: { status: "active", expiresAt: "2021-01-01" } },
      { ...image, mimeType: "video/webm" }
    ], "camp");
    expect(art).toEqual([image]);
    const path = "gallery/My%20map.png";
    const source = await from({ ...scene, background: { src: path + "?q=ignore" },
      tiles: [{ x: 110, y: 125, width: 20, height: 40, hidden: true, texture: { src: path } }],
      foreground: "https://never-fetch.invalid/roof.png" });
    const { rows, media } = reviewFoundryWorld(source, art, defaultWorldChoices);
    expect(media.map(({ assetId }) => assetId)).toEqual(["a", undefined]);
    expect(rows[0]?.document?.data).toMatchObject({ backgroundAssetId: "a", tiles: [{ imageAssetId: "a", hidden: true, x: 10, y: 75 }] });
    const ambiguous = reviewFoundryWorld(source, [image, other], defaultWorldChoices);
    expect(ambiguous.rows[0]?.document?.data).toMatchObject({ tiles: [] });
    expect([...ambiguous.rows[0]!.notes.warnings].join(" ")).toContain("Missing art");
    const manual = reviewFoundryWorld(source, [image, other], { ...defaultWorldChoices, links: new Map([[path, "b"]]) });
    expect(manual.rows[0]?.document?.data).toMatchObject({ backgroundAssetId: "b", tiles: [{ imageAssetId: "b" }] });
    expect(JSON.stringify(manual.rows[0]?.document)).not.toContain("never-fetch");
  });
});

describe("actor, inventory, journal and table conversion", () => {
  it("reads skills, resources and both system data formats, then strips unsupported fields from preview", async () => {
    const { rows } = review(await from(guide));
    const row = rows[0]!;
    expect(row.document?.data).toMatchObject({
      sourceId: "a1", hp: { current: 7, max: 11 }, armorClass: 14, speed: 25, attributes: { strength: 9, intelligence: 17 },
      class: "Wizard", level: 3, hitDice: { current: 1, max: 3, size: "d6" }, notes: "Knows the river.",
      currency: { gp: 15, sp: 7 }, saveProficiencies: ["intelligence"], skillProficiencies: ["arcana", "stealth"],
      skillExpertise: ["stealth"], spellSlots: { level1: { current: 2, max: 3 } },
      items: [{ type: "class" }, { type: "spell", prepared: true, level: 1 }, { type: "tool", quantity: 4, weight: 2.205, priceGp: .5 }]
    });
    expect(row.notes.unsupported).toEqual(expect.objectContaining({ size: 4 }));
    expect(row.notes.unsupported).toContain("items.system.activities");
    const selection = inspectFoundrySelection(rows, { ...emptyFoundryEdits, omittedItems: new Map([[0, new Set([2])]]), matchSrd: false }, new Set(), "dnd-5e-srd");
    const request = foundryPreviewRequest(selection.selected, "  Walk  ");
    expect(request.source).toMatchObject({ sourceType: "adapter", adapterId: foundryAdapterId, sourceName: "Walk", license: { usage: "private_home_game" } });
    expect(request.entities[0]?.data).toMatchObject({ items: [{ matchSrd: false }, { matchSrd: false }] });
    for (const skipped of ["Whistle", "ownership", "somebody", "flags", "activities", "invoked()", "Ignored", "pact"]) {
      expect(JSON.stringify(request)).not.toContain(skipped);
    }
    expect(inspect(row)).toContain("Include Whistle");
  });

  it("combines ordered journal pages and maps weighted results, while reporting unreadable records independently", async () => {
    const { rows } = review(await from({
      journal: [
        { name: "Lore", pages: [{ name: "Later", type: "text", text: { markdown: "Wait" }, sort: 12 },
          { name: "First", text: { content: "<p>Start here.</p>" } }, { type: "image", src: "local" }] },
        { name: "Blank", pages: [] }
      ],
      tables: [{ name: "Wind", results: [{ text: "<b>North</b>", weight: 2 }, { name: "East", range: [3, 7] }, {}] },
        { name: "Void", results: [{ text: "Bad", weight: 0 }] }]
    }));
    expect(rows[0]!.document?.data).toEqual({ body: "First\nStart here.\n\nLater\nWait" });
    expect(rows[1]!.error).toMatch(/no readable text/);
    expect(rows[2]!.document?.data).toMatchObject({ entries: [{ text: "North", weight: 2 }, { text: "East", weight: 5 }] });
    expect(rows[3]!.error).toMatch(/weights/);
    const selection = inspectFoundrySelection(rows, { ...emptyFoundryEdits, categories: new Map([[2, "encounter"]]) }, new Set(), "any");
    expect(selection.selected).toHaveLength(2);
    expect(selection.selected[1]!.data).toMatchObject({ category: "encounter" });
  });

  it("distinguishes duplicate names and actor references, updates token link counts and blocks unsupported systems", async () => {
    const { rows } = review(await from([scene, guide, { ...guide, name: "Other" }, { type: "tool", name: " Guide " }]));
    const existing = new Set([foundryNameKey("actor", " Ｇuide ")]);
    const initial = inspectFoundrySelection(rows, emptyFoundryEdits, existing, "generic-fantasy");
    expect(initial.conflicts.get(1)).toMatch(/Name already/);
    expect(initial.conflicts.get(2)).toMatch(/source actor/);
    expect(initial.conflicts.has(3)).toBe(false);
    const edits = uniqueFoundryNames(rows, { ...emptyFoundryEdits, omitted: new Set([2]) }, existing);
    const selected = inspectFoundrySelection(rows, edits, existing, "generic-fantasy");
    expect(selected.conflicts.size).toBe(0);
    expect(selected.unlinked).toBe(0);
    expect(selected.selected[1]?.name).toBe("Guide (2)");
    expect(inspectFoundrySelection(rows, { ...edits, omitted: new Set([1, 2]) }, existing, "generic-fantasy").unlinked).toBe(1);
    expect(inspectFoundrySelection(rows, edits, existing, "unsupported").conflicts.size).toBe(2);
  });

  it("bounds request count and converted size after selection", async () => {
    const many = review(await from(Array.from({ length: 251 }, (_, i) => ({ name: String(i), content: "abc" }))));
    const heavy = review(await from(Array.from({ length: 16 }, (_, i) => ({ name: String(i), content: "x".repeat(59_000) }))));
    const inspect = (rows: FoundryCandidate[]) => inspectFoundrySelection(rows, emptyFoundryEdits, new Set(), "generic-fantasy");
    expect(inspect(many.rows).limit).toMatch(/250/);
    expect(inspect(heavy.rows).limit).toMatch(/900 KiB/);
    expect(inspect(heavy.rows.slice(0, 15)).limit).toBe("");
  });
});
