import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo, SystemRuntimeInfo } from "./api.js";
import { builderDraftKey } from "./builder-device-draft.js";
import { FieldsEditor, RollsEditor, SystemEditor } from "./sheet-builder-editors.js";
import { readSheetFile, recoverableSheet, reopenSheet, sheetIdentity } from "./sheet-builder-files.js";
import {
  checkSheet, fieldKind, linkedRolls, makeField, makeRoll, moveEntry, nextKey, safeKey, sheetLimits, systemKey,
  type SheetDraft,
} from "./sheet-builder-model.js";
import { startingPoints } from "./sheet-builder-presets.js";
import { SheetBuilderPreview } from "./sheet-builder-preview.js";
import { sampleRolls, sampleValue, trySampleRoll } from "./sheet-builder-sample.js";
import { versionState } from "./sheet-builder-setup.js";
import { SheetStartingPoints } from "./sheet-builder.js";

function example(index = 0) {
  return structuredClone(startingPoints[index]!.draft);
}

function review(draft = example()) {
  const result = checkSheet(draft);
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe("sheet design and practice", () => {
  it("can start with a single read-only field and derives permissions as capabilities are added", () => {
    const draft = example(3);
    expect(checkSheet(draft)).toMatchObject({ ok: false, step: "system" });
    draft.name = "Île d’Ambre";
    draft.id = systemKey(draft.name);
    expect(draft.id).toBe("ile-d-ambre");
    expect(checkSheet(draft)).toMatchObject({ ok: false, step: "fields" });
    const field = makeField(nextKey("field", []), "integer", "Focus");
    field.editable = false;
    draft.fields = [field];
    expect(review(draft).manifest).toMatchObject({
      permissions: ["actor.read"], capabilities: ["data-model", "actor-sheet"], entrypoints: {},
      definition: { actorDefaults: { "field-1": 3 }, actorTypes: ["character"], quickRolls: [] },
    });
    const roll = makeRoll("cast", "Cast");
    draft.rolls = [roll];
    expect(review(draft).manifest.permissions).toEqual(["actor.read", "dice.roll", "chat.write"]);
    roll.cost = { path: field.path, amount: 2 };
    expect(review(draft).manifest).toMatchObject({
      permissions: ["actor.read", "actor.updateOwned", "dice.roll", "chat.write"],
      capabilities: ["data-model", "actor-sheet", "quick-rolls", "actions"],
    });
  });

  it("keeps roll references attached through renames and reorders", () => {
    const draft = example();
    draft.fields[0]!.label = "Resolve";
    const reordered = moveEntry(draft.fields, 0, 1);
    expect(reordered[1]!.path).toEqual(["nerve"]);
    expect(moveEntry(draft.fields, 0, -1)).toBe(draft.fields);
    expect(draft.fields[0]!.label).toBe("Resolve");
    draft.fields = reordered;
    expect(linkedRolls(draft, "nerve")).toEqual(linkedRolls(draft, "spark"));
    expect(review(draft).manifest.schemas.actor.required.slice(0, 2)).toEqual(["wit", "nerve"]);
    expect(nextKey("field", ["field-1", "field-3"])).toBe("field-2");
    expect(fieldKind(draft.fields[3]!)).toBe("choice");
  });

  it("applies multiple modifiers and costs locally without touching the package defaults", () => {
    const draft = example(1);
    const inputs = { rig: "5", air: "3", tether: true };
    const roll = sampleRolls(draft, inputs).rolls[0]!;
    expect(roll).toMatchObject({ formula: "1d20+5", cost: { before: 3, after: 1, amount: 2, label: "Air" } });
    const result = trySampleRoll(roll, inputs, () => 0);
    expect(result).toMatchObject({ faces: [1], total: 6, inputs: { rig: "5", air: "1", tether: true } });
    const blocked = sampleRolls(draft, result.inputs).rolls[0]!;
    expect(() => trySampleRoll(blocked, inputs)).toThrow("Need 2 Air");
    expect(inputs.air).toBe("3");
    expect(review(draft).manifest.definition.actorDefaults.air).toBe(8);
    expect(sampleValue("tether", true, { tether: false })).toBe(false);
  });

  it("matches the live resource floor and checks all edited values before a practice roll", () => {
    const draft = example();
    draft.fields[2]!.schema = { type: "integer", minimum: 2, maximum: 5 };
    draft.rolls[0]!.dice.bonus = -3;
    const roll = sampleRolls(draft, {}).rolls[0]!;
    expect(roll.formula).toBe("2d6-1");
    const result = trySampleRoll(roll, {}, () => 0);
    expect(result).toMatchObject({ faces: [1, 1], total: 1, inputs: { spark: "2" } });
    expect(sampleRolls(draft, result.inputs).rolls[0]?.problem).toContain("Need 3 Spark");
    expect(sampleRolls(draft, { nerve: "3.2" }).problem).toContain("Nerve");
    expect(sampleRolls(draft, { station: "Cabin" }).problem).toContain("Station");
  });

  it("renders the editor with linked fields protected, all starter options and local practice controls", () => {
    const draft = example();
    const props = { draft, change: vi.fn(), select: vi.fn() };
    const start = renderToStaticMarkup(<SheetStartingPoints choose={vi.fn()} />);
    for (const point of startingPoints) expect(start).toContain(point.draft.name || "Blank sheet");
    expect(renderToStaticMarkup(<SystemEditor {...props} />)).toContain("System ID");
    const fields = renderToStaticMarkup(<FieldsEditor {...props} />);
    expect(fields).toMatch(/aria-label="Remove field"[^>]*disabled/);
    expect(fields).toContain("Used by Ride the gale");
    expect(renderToStaticMarkup(<RollsEditor {...props} />)).toContain("Spend resource");
    draft.fields[0]!.editable = false;
    const preview = renderToStaticMarkup(<SheetBuilderPreview draft={draft} />);
    expect(preview).toMatch(/aria-label="Sample Nerve"[^>]*disabled/);
    expect(preview).toContain("2d6+2");
    expect(preview).toContain("Spend 1 Spark");
    expect(preview).toContain("Nothing goes to chat");
  });
});

describe("local design recovery", () => {
  it("keeps incomplete designs for a campaign manager in their own active seat", () => {
    const seat = { id: "m", user: { id: "u" }, userId: "u", createdAt: "now", role: "gm", campaignId: "c", active: true,
      permissions: ["campaign.read", "campaign.update"] } as CampaignMemberInfo;
    const access = { kind: "sheet-builder" as const, seat, userId: "u", campaignId: "c", canManage: true };
    const key = builderDraftKey(access);
    expect(key).toContain("otte:draft:sheet-builder:v1:c:u:m:gm:now");
    expect(builderDraftKey({ ...access, userId: "other" })).toBeUndefined();
    expect(builderDraftKey({ ...access, campaignId: "elsewhere" })).toBeUndefined();
    expect(builderDraftKey({ ...access, canManage: false })).toBeUndefined();
    expect(builderDraftKey({ ...access, seat: { ...seat, active: false } })).toBeUndefined();
    expect(builderDraftKey({ ...access, seat: { ...seat, permissions: ["campaign.read"] } })).toBeUndefined();
    expect(builderDraftKey({ ...access, seat: { ...seat, role: "owner" } })).not.toBe(key);
    expect(builderDraftKey({ ...access, seat: { ...seat, createdAt: "later" } })).not.toBe(key);
    for (const point of startingPoints) expect(recoverableSheet(point.draft)).toBe(true);
    const draft = example();
    draft.fields[0]!.label = "";
    draft.rolls[0]!.label = "";
    draft.rolls[0]!.cost = undefined;
    expect(checkSheet(draft).ok).toBe(false);
    expect(recoverableSheet(draft)).toBe(true);
  });

  it("rejects unsupported data, links and oversized or malformed local designs", () => {
    const draft = example();
    expect(recoverableSheet({ ...draft, character: { id: "real" } })).toBe(false);
    expect(recoverableSheet({ ...draft, fields: [...draft.fields, draft.fields[0]] })).toBe(false);
    expect(recoverableSheet({ ...draft, rolls: [...draft.rolls, draft.rolls[0]] })).toBe(false);
    expect(recoverableSheet({ ...draft, rolls: Array(33).fill(draft.rolls[0]) })).toBe(false);
    const [first] = draft.fields;
    const [roll] = draft.rolls;
    for (const value of ["blob:private-id", "https://host/copy", "data:text/plain,abc", "[link](local)", "file:/path", "x".repeat(1_001)]) {
      const field = { ...makeField("memo", "string", "Text"), value };
      expect(recoverableSheet({ ...draft, fields: [field] })).toBe(false);
    }
    expect(recoverableSheet({ ...draft, fields: [{ ...first, path: ["constructor"] }] })).toBe(false);
    expect(recoverableSheet({ ...draft, fields: [{ ...first, value: Number.NaN }] })).toBe(false);
    expect(recoverableSheet({ ...draft, rolls: [{ ...roll, dice: { ...roll!.dice, sides: 22 } }] })).toBe(false);
    const large = Array.from({ length: 32 }, (_, i) => ({ ...makeField("field-" + i, "string"), value: "髙".repeat(1_000) }));
    expect(recoverableSheet({ ...draft, fields: large })).toBe(false);
  });
});

describe("sheet files", () => {
  it.each(startingPoints.slice(0, 3))("round trips $draft.name with a closed schema", async ({ draft }) => {
    const { json, bytes, manifest } = review(draft);
    expect(bytes).toBe(new TextEncoder().encode(json).length);
    expect(bytes).toBeLessThanOrEqual(sheetLimits.bytes);
    expect(manifest.schemas.item).toEqual({ type: "object", additionalProperties: false, properties: {}, required: [] });
    expect(reopenSheet(json)).toEqual(draft);
    expect(await readSheetFile(new File([json], "draft.sheet.json"))).toEqual(draft);
    const reordered = Object.fromEntries(Object.entries(manifest).reverse());
    expect(review(reopenSheet(JSON.stringify(reordered))).json).toBe(json);
  });

  it("matches the server's exact SHA-256 for a known package and detects revised data", async () => {
    const { manifest } = review();
    const identity = await sheetIdentity(manifest);
    expect(identity).toEqual({
      systemId: "cloudbreak-crew", version: "1.0.0",
      checksum: "f7dfac2d6313f3a123b03fb8c548d21ce741240ca7787b1c5a21f7750b2e8703",
    });
    manifest.definition.actorDefaults.nerve = 3;
    const changed = await sheetIdentity(manifest);
    expect(changed.checksum).not.toEqual(identity.checksum);
    const system: SystemRuntimeInfo = {
      id: manifest.id, version: manifest.version, name: manifest.name, active: true, source: "api",
      definition: manifest.definition, installedVersions: [identity], binding: identity,
    };
    expect(versionState([system], identity)).toMatchObject({ registered: true, bound: true, active: true });
    expect(versionState([system], changed)).toMatchObject({ registered: false, collision: true, bound: false, active: false });
    expect(versionState([{ ...system, binding: undefined }], identity)).toMatchObject({ bound: false, active: false });
    expect(versionState([system], { ...identity, version: "1.0.1" })).toMatchObject({ registered: false, collision: false });
    expect(versionState([{ ...system, source: "bundled" }], identity).taken).toBe(true);
  });

  it("rejects unknown data instead of silently discarding it on reopen", () => {
    const { manifest } = review();
    for (const patch of [
      { entrypoints: { client: "anything.js" } },
      { permissions: ["campaign.update"] },
      { capabilities: [...manifest.capabilities, "conditions"] },
      { definition: { ...manifest.definition, actorTypes: ["monster"] } },
      { definition: { ...manifest.definition, itemDefaults: { secret: "unsupported" } } },
      { script: "ignored" },
    ]) expect(() => reopenSheet(JSON.stringify({ ...manifest, ...patch }))).toThrow(/saved by Sheet builder/);
    expect(() => reopenSheet("invalid")).toThrow("valid JSON");
    expect(() => reopenSheet(review().json.replace('"sides":6', '"sides":21'))).toThrow();
    for (const path of [["nerve", "more"], ["constructor"], ["__proto__"], ["prototype"]]) {
      manifest.definition.sheet.fields[0]!.path = path;
      expect(() => reopenSheet(JSON.stringify(manifest))).toThrow();
    }
    expect(["constructor", "x y", "__proto__", "a--b", "a".repeat(65)].some(safeKey)).toBe(false);
  });

  it("checks the UTF-8 byte budget during editing, before reading a file, and when reopening text", async () => {
    const draft = example();
    draft.fields = Array.from({ length: 32 }, (_, index) => ({
      ...makeField("field-" + index, "string", "Notes " + index),
      schema: { type: "string", maxLength: 1000 }, value: "🦊".repeat(500),
    }));
    draft.rolls = [];
    expect(checkSheet(draft)).toMatchObject({ ok: false, message: expect.stringContaining("64 KiB") });
    const file = new File([" ".repeat(sheetLimits.bytes + 1)], "big.json");
    const read = vi.spyOn(file, "arrayBuffer");
    await expect(readSheetFile(file)).rejects.toThrow("64 KiB");
    expect(read).not.toHaveBeenCalled();
    expect(() => reopenSheet("⚄".repeat(25_000))).toThrow("64 KiB");
    await expect(readSheetFile(new File([new Uint8Array([0xff])], "bad.json"))).rejects.toThrow("UTF-8");
  });

  const invalid: Array<[string, string, (draft: SheetDraft) => void]> = [
    ["ID", "system", (d) => { d.id = "Bad Key"; }],
    ["version", "system", (d) => { d.version = "1.00.0"; }],
    ["duplicate field key", "fields", (d) => { d.fields.push(d.fields[0]!); }],
    ["field count", "fields", (d) => { d.fields = Array(33).fill(d.fields[0]); }],
    ["field range", "fields", (d) => { d.fields[0]!.value = 9; }],
    ["choice labels", "fields", (d) => { d.fields[3]!.schema = { type: "string", maxLength: 64, enum: ["Helm", "Helm"] }; }],
    ["integer bounds", "fields", (d) => { d.fields[0]!.schema = { type: "integer", minimum: 0, maximum: 1e20 }; }],
    ["duplicate roll key", "rolls", (d) => { d.rolls.push(d.rolls[0]!); }],
    ["roll count", "rolls", (d) => { d.rolls = Array(33).fill(d.rolls[0]); }],
    ["die count", "rolls", (d) => { d.rolls[0]!.dice.count = 21; }],
    ["aggregate overflow", "rolls", (d) => { d.rolls[0]!.dice.bonus = Number.MAX_SAFE_INTEGER - 12; }],
    ["duplicate modifier", "rolls", (d) => { d.rolls[0]!.dice.addFields.push(["nerve"]); }],
    ["modifier count", "rolls", (d) => { d.rolls[0]!.dice.addFields = Array(5).fill(["nerve"]); }],
    ["text modifier", "rolls", (d) => { d.rolls[0]!.dice.addFields = [["cargo"]]; }],
    ["unknown modifier", "rolls", (d) => { d.rolls[0]!.dice.addFields = [["gone"]]; }],
    ["invalid cost", "rolls", (d) => { d.rolls[0]!.cost!.amount = 0; }],
    ["cost ceiling", "rolls", (d) => { d.rolls[0]!.cost!.amount = 6; }],
    ["resource floor", "rolls", (d) => { d.fields[2]!.schema = { type: "integer", minimum: -1, maximum: 4 }; }],
  ];
  it.each(invalid)("guides the user back to the affected step for %s", (_title, step, edit) => {
    const draft = example();
    edit(draft);
    expect(checkSheet(draft)).toMatchObject({ ok: false, step });
    expect(sampleRolls(draft, {}).rolls).toEqual([]);
  });
});
