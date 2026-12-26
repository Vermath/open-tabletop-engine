import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sceneCopyName } from "./scene-tabs.js";

const librarySource = readFileSync(resolve(__dirname, "use-scene-library.tsx"), "utf8").replace(/\r\n/g, "\n");
const editorSource = readFileSync(resolve(__dirname, "use-scene-editor.tsx"), "utf8").replace(/\r\n/g, "\n");
const campaignSource = readFileSync(resolve(__dirname, "use-campaign-settings.tsx"), "utf8").replace(/\r\n/g, "\n");

function functionSource(name: string, nextName: string, module: string): string {
  const start = module.indexOf(`  async function ${name}`);
  const end = module.indexOf(`function ${nextName}(`);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return module.slice(start, end);
}

describe("scene and campaign duplication UI", () => {
  it("uses the dedicated campaign duplication command instead of browser export/import", () => {
    const source = functionSource("duplicateSelectedCampaign", "deleteSelectedCampaign", campaignSource);
    expect(source).toContain("/duplicate");
    expect(source).toContain("expectedUpdatedAt: sourceCampaign.updatedAt");
    expect(source).not.toContain("/export?");
    expect(source).not.toContain("/api/v1/import/campaign");
  });

  it("previews and commits one selected scene graph command", () => {
    const source = functionSource("duplicateSelectedPrepScenes", "renderSceneFilters", librarySource);
    expect(source).toContain("/scene-duplications");
    expect(source).toContain("dryRun: true");
    expect(source).toContain("dryRun: false");
    expect(source).toContain("setSceneDuplicationReview({ request, plan: result.plan })");
    expect(source).not.toContain("for (const scene of selectedPrepScenes)");
    expect(source).not.toContain("/scenes`, payload");
  });

  it("uses a valid default for Work on a copy and honors the name entered in Prep", () => {
    expect(sceneCopyName("Tower", "  Sunset  ")).toBe("Sunset");
    expect(sceneCopyName("Tower")).toBe("Tower Copy");
    expect(sceneCopyName("x".repeat(160))).toHaveLength(160);
    const prefix = "x".repeat(154);
    expect(sceneCopyName(prefix + "🏰")).toBe(prefix + " Copy");
  });

  it("keeps single-scene duplication on the same atomic graph API and renders exact review controls", () => {
    const source = functionSource("duplicateSelectedScene", "deleteScene", editorSource);
    expect(source).toContain("/scene-duplications");
    expect(source).toContain("name: sceneCopyName(sourceScene.name, copyName)");
    expect(editorSource).toContain("duplicateSelectedScene(sceneDuplicateName)");
    expect(librarySource).toContain('aria-label="Scene duplication review"');
    expect(librarySource).toContain("Confirm duplicate selected scenes");
    expect(librarySource).toContain('aria-label="Skipped scene duplication references"');
  });
});
