import type { UniversalVttImportResult } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "./api.js";
import {
  mergeUniversalVttImportResult, previewUniversalVttLayout,
  reviewUniversalVttFile, universalVttRecovery, universalVttSceneName
} from "./universal-vtt-import.js";
import { UniversalVttPreview } from "./universal-vtt-preview.js";

// A single pixel from the core parser's original blue fixture.
const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQCKj4DwADhAHwaWoWWwAAAABJRU5ErkJggg==";
const document = JSON.stringify({
  format: .3,
  resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 1, y: 1 }, pixels_per_grid: 1 },
  image, line_of_sight: [[{ x: 0, y: 0 }, { x: 1, y: 0 }]],
  portals: [{ closed: false, bounds: [{ x: .5, y: .25 }, { x: .5, y: .75 }] }],
  lights: [{ position: { x: .25, y: .5 }, range: .5 }]
});
const file = { name: "Vault.uvtt", size: document.length, text: async () => document };
const decode = async () => ({ width: 1, height: 1 });

describe("local Universal VTT review", () => {
  it.each([".uvtt", ".DD2VTT", ".df2vtt"])("checks %s on the device and preserves the exact input for approval", async (extension) => {
    const name = "Vault.1" + extension;
    const decoder = vi.fn(decode);
    const signal = new AbortController().signal;
    const review = await reviewUniversalVttFile({ ...file, name }, signal, decoder);
    expect(review).toMatchObject({ sourceFileName: name, document, plan: { width: 1, height: 1 } });
    expect(decoder).toHaveBeenCalledWith("data:image/png;base64," + image, signal);
    expect(universalVttSceneName(name)).toBe("Vault.1");
    expect(universalVttSceneName(extension)).toBe("Imported map");
  });

  it("rejects unsupported files and mismatched images before import", async () => {
    const signal = new AbortController().signal;
    const decoder = vi.fn(decode);
    for (const invalid of [{ name: "A.zip" }, { name: "A\n.uvtt" }, { size: 0 }, { size: 8 * 1024 * 1024 + 1 }, { text: async () => "invalid" }]) {
      await expect(reviewUniversalVttFile({ ...file, ...invalid }, signal, decoder)).rejects.toThrow();
    }
    expect(decoder).not.toHaveBeenCalled();
    await expect(reviewUniversalVttFile(file, signal, async () => ({ width: 100, height: 100 }))).rejects.toThrow(/dimensions/);
  });

  it("discards a superseded local read or decode", async () => {
    const first = new AbortController(), second = new AbortController();
    const decoder = vi.fn(decode);
    await expect(reviewUniversalVttFile({ ...file, text: async () => { first.abort(); return document; } }, first.signal, decoder))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(decoder).not.toHaveBeenCalled();
    await expect(reviewUniversalVttFile(file, second.signal, async () => { second.abort(); return decode(); }))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("retains correctable settings and draws the same geometry as the reviewed layout", async () => {
    const review = await reviewUniversalVttFile(file, new AbortController().signal, decode);
    for (const gridSize of [0, 4097, 1.5]) expect(previewUniversalVttLayout(review.plan, { gridSize }).error).toMatch(/whole number/);
    const oversized = { ...review.plan, width: 100, height: 100 };
    expect(previewUniversalVttLayout(oversized, { gridSize: 100 }).error).toMatch(/40 million/);
    const { layout } = previewUniversalVttLayout(review.plan, { rotation: 270, portals: "open_as_windows", gridSize: 40 });
    const html = renderToStaticMarkup(<UniversalVttPreview review={review} layout={layout!} />);
    expect(html).toContain("translate(0 40) rotate(270)");
    expect(html).toContain('data-segments="window"');
    expect(html).toContain('d="M10 20L30 20"');
    expect(html).toContain('cx="20" cy="30" r="20"');
    expect(html).not.toContain("Open doors");
    expect(html).not.toContain(document);
  });

  it("distinguishes uncertain responses from stale review, changed imports and rejected edits", () => {
    for (const status of [undefined, 408, 429, 500]) expect(universalVttRecovery("c", status).action).toBe("retry");
    for (const status of [400, 403, 409, 413, 422]) expect(universalVttRecovery("c", status).action).toBe("edit");
    const stale = { code: "stale_write", resourceType: "campaign", resourceId: "c", currentUpdatedAt: "2026-12-17T16:10:00.000Z", current: { name: "Vault" } };
    expect(universalVttRecovery("c", 409, stale)).toEqual({ action: "review", name: "Vault", updatedAt: stale.currentUpdatedAt });
    expect(universalVttRecovery("other", 409, stale).action).toBe("edit");
    expect(universalVttRecovery("c", 409, { error: "import_already_applied" }).action).toBe("applied");
  });

  it("preserves the active scene and newer live edits when confirmation arrives late", () => {
    const current: Pick<Snapshot, "campaigns" | "scenes" | "assets"> = {
      campaigns: [{ id: "c", updatedAt: "1", createdAt: "1", name: "Campaign", ownerUserId: "gm", defaultSystemId: "test", visibility: "private", description: "" }],
      scenes: [{ id: "live", name: "Current", active: true, campaignId: "c", updatedAt: "1", createdAt: "1", width: 100, height: 100, gridType: "square", gridSize: 10, sortOrder: 0, walls: [], lights: [], fog: [], annotations: [], metadata: {} }],
      assets: [],
    };
    const imported: UniversalVttImportResult = {
      scene: { ...current.scenes[0]!, id: "map", active: false, updatedAt: "2" },
      asset: { id: "asset", updatedAt: "2", createdAt: "2", campaignId: "c", name: "Map", sizeBytes: 100, url: "/map", mimeType: "image/png" },
      campaignUpdatedAt: "2", deduplicated: false, warnings: [],
    };
    const next = mergeUniversalVttImportResult(current, imported);
    expect(next.scenes).toEqual([...current.scenes, imported.scene]);
    expect(next.assets).toEqual([imported.asset]);
    expect(next.campaigns[0]?.updatedAt).toBe("2");
    const later = {
      campaigns: [{ ...next.campaigns[0]!, updatedAt: "3" }],
      scenes: [{ ...imported.scene, name: "Edited", updatedAt: "3" }],
      assets: [{ ...imported.asset, name: "Edited", updatedAt: "3" }]
    };
    expect(mergeUniversalVttImportResult(later, imported)).toEqual(later);
  });
});
