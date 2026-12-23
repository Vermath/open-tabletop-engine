import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { approvedArchiveImport, archiveImportOptions, archiveImportQuery, describeArchive, prepareArchiveFile, reviewArchive } from "./archive-import-plan.js";
import { ArchiveImportReport } from "./archive-import-review.js";
import { blankCanvasDemoCampaignId } from "./blank-canvas-demo.js";
import { archiveRecordLabel, summarizeImport, type CampaignImportResult } from "./content-import-data.js";
import type { ArchiveImportAttempt } from "./workspace-types.js";

const archive = (id = "source", scope = "campaign") => ({
  format: "ottx", version: "0.2.0", manifest: { campaignId: id, exportScope: scope },
  data: { campaigns: [{ id, name: "Night wind", defaultSystemId: "generic-fantasy" }] },
});
const input = (data = archive()) => new File([JSON.stringify(data)], "wind.ottx.json");
const attempt: ArchiveImportAttempt = { mode: "upsert", scope: "all", collections: ["actors"], transport: "json", idempotencyKey: "preview" };
const fingerprint = "7".repeat(64);
const target = { id: "source", name: "Before the wind", updatedAt: "2026-01-13T22:31:18Z" };
const report: CampaignImportResult = {
  dryRun: true, importScope: "all", assetFiles: 1, counts: { campaigns: 1, scenes: 2, assets: 1, tableClocks: 4 },
  importedCampaignIds: ["source"], conflicts: [{ collection: "campaigns", id: "source" }],
  review: { mode: "upsert", fingerprint, targets: [target] },
};

describe("campaign archive decisions", () => {
  it("shows the migration note for D&D sheets in mixed-system campaigns", () => {
    const source = archive();
    expect(describeArchive(source).dnd).toBe(false);
    expect(describeArchive({ ...source, data: { ...source.data, actors: [{ systemId: "dnd-5e-srd" }] } }).dnd).toBe(true);
  });

  it("calls out installations, storage and unsettled plugin work only when present", () => {
    const source = archive();
    const inspect = (data: object) => describeArchive({ ...source, data: { ...source.data, ...data } }).hasInstallations;
    expect(inspect({ permissionGrants: [{ subjectType: "plugin" }] })).toBe(true);
    expect(inspect({ pluginStorage: [{ key: "map" }] })).toBe(true);
    expect(inspect({ proposals: [{ createdByType: "plugin", status: "approved" }] })).toBe(true);
    expect(inspect({ proposals: [{ createdByType: "plugin", status: "applied" }, { createdByType: "ai", status: "pending" }] })).toBe(false);
  });

  it.each(["upsert", "reject_conflicts", "skip_conflicts", "dry_run", "copy"] as const)("starts %s as a dry run on both transports", (mode) => {
    const request = { ...attempt, mode };
    const expected = mode === "copy" ? "reject_conflicts" : mode === "dry_run" ? undefined : mode;
    expect(archiveImportOptions(request).mode).toEqual("dry_run");
    expect(archiveImportOptions(request).reviewFor).toBe(expected);
    const params = new URLSearchParams(archiveImportQuery(request));
    expect(params.get("mode")).toEqual("dry_run");
    expect(params.get("reviewFor")).toBe(expected ?? null);
    expect(params.has("expectedReviewFingerprint")).toBe(false);
  });

  it("requires a matching preview and refuses unreviewed revisions, cross-campaign conflicts and partial creation", () => {
    const preview = (result: CampaignImportResult = report, options = attempt) =>
      reviewArchive(input(), describeArchive(archive()), options, result);
    expect(() => preview({ ...report, review: undefined })).toThrow(/current import review/);
    expect(() => preview({ ...report, dryRun: false })).toThrow(/current import review/);
    expect(() => preview(report, { ...attempt, mode: "skip_conflicts" })).toThrow(/current import review/);
    const blocked = [
      preview({ ...report, review: { ...report.review!, targets: [{ ...target, id: "other" }] } }),
      preview({ ...report, importedCampaignIds: ["other", "source"] }),
      preview({ ...report, review: { ...report.review!, targets: [] } }, { ...attempt, scope: "assets_only" }),
      preview({ ...report, review: { ...report.review!, mode: "reject_conflicts" } }, { ...attempt, mode: "reject_conflicts" }),
    ];
    for (const item of blocked) expect(() => approvedArchiveImport(item, "commit")).toThrow(item.blocked);
  });

  it("keeps a retry bound to the reviewed actor list, revision and new idempotency key", () => {
    const options: ArchiveImportAttempt = { ...attempt, scope: "selected_collections", collections: ["actors", "journals"] };
    const reviewed = reviewArchive(input(), describeArchive(archive()), options, {
      ...report, importedCampaignIds: [], importScope: options.scope, importCollections: options.collections,
    });
    const approved = approvedArchiveImport(reviewed, "commit");
    const retry = structuredClone(approved);
    expect(retry.idempotencyKey).toBe("commit");
    expect(retry.expectedCampaignId).toBe("source");
    expect(archiveImportOptions(retry)).toEqual({
      mode: "upsert", scope: "selected_collections", collections: ["actors", "journals"],
      expectedUpdatedAt: target.updatedAt, expectedReviewFingerprint: fingerprint,
    });
    expect(archiveImportQuery(retry)).toBe(archiveImportQuery(approved));
    const fields = new URLSearchParams(archiveImportQuery(retry));
    expect(fields.get("collections")).toEqual("actors,journals");
    expect(fields.get("expectedUpdatedAt")).toBe(target.updatedAt);
    expect(fields.get("expectedReviewFingerprint")).toBe(fingerprint);
    expect(fields.has("reviewFor")).toBe(false);
    expect(archiveImportOptions(reviewed.attempt).mode).toBe("dry_run");
  });

  it("turns a local demo into a fresh owner's campaign, retaining explicit dry runs", async () => {
    const file = input(archive(blankCanvasDemoCampaignId));
    const prepared = await prepareArchiveFile(file, { ...attempt, scope: "selected_collections" });
    expect(prepared.attempt).toMatchObject({ mode: "copy", scope: "all", copyName: "Night wind" });
    expect(archiveImportOptions(prepared.attempt)).toEqual({
      mode: "dry_run", scope: "all", copyName: "Night wind", reviewFor: "reject_conflicts", regenerateIds: true,
    });
    const plan = reviewArchive(file, prepared.source, prepared.attempt, {
      ...report, importedCampaignIds: ["temporary"], conflicts: [], review: { mode: "reject_conflicts", fingerprint, targets: [] },
    });
    const commit = approvedArchiveImport(plan, "new");
    expect(archiveImportOptions(commit)).toMatchObject({ mode: "reject_conflicts", regenerateIds: true, copyName: "Night wind" });
    expect(new URLSearchParams(archiveImportQuery(commit)).has("expectedUpdatedAt")).toBe(false);
    expect((await prepareArchiveFile(file, { ...attempt, mode: "dry_run" })).attempt.mode).toBe("dry_run");
  });

  it("rejects partial copies, oversized JSON, empty files and a mismatched manifest before transfer", async () => {
    const opts = { ...attempt, mode: "copy" as const };
    await expect(prepareArchiveFile(input(archive("source", "world")), opts)).rejects.toThrow("full campaign");
    const text = vi.fn();
    const huge = { name: "large.ottx.json", type: "", size: 270_000_000, text } as unknown as File;
    await expect(prepareArchiveFile(huge, opts)).rejects.toThrow("256 MiB");
    expect(text).not.toHaveBeenCalled();
    await expect(prepareArchiveFile(new File([], "file"), opts)).rejects.toThrow("empty");
    expect(() => describeArchive({ ...archive(), manifest: { campaignId: "other" } })).toThrow(/manifest/);
  });

  it("lists the full in-scope record counts, renders late warnings safely, and limits one conflict page", () => {
    const rows = Array.from({ length: 49 }, (_, i) => ({ collection: "tokens", id: "row-" + i }));
    const warnings = ["One", "Two", "Three", "<strong>Four</strong>"];
    const rendered = renderToStaticMarkup(<ArchiveImportReport report={{ ...report, conflicts: rows, importWarnings: warnings }} fileName="table.ottx" />);
    expect(rendered).toContain("checked, nothing changed");
    expect(rendered).toContain("progress clocks");
    expect(rendered).toContain("Everything");
    expect(summarizeImport(report)).toBe("1 campaign, 2 scenes, 1 asset, 4 progress clocks · 1 asset file");
    expect(archiveRecordLabel("contentImports", 1)).toBe("import batch");
    expect(archiveRecordLabel("aiMemory", 1)).toBe("AI memory entry");
    expect(archiveRecordLabel("members", 1)).toBe("member");
    expect(rendered).toContain("&lt;strong&gt;Four&lt;/strong&gt;");
    expect(rendered).toContain("row-19");
    expect(rendered).not.toContain("row-20");
    expect(rendered).toContain("Next");
    expect(summarizeImport(report)).not.toMatch(/restored|changed/);
  });
});
