import { describe, expect, it } from "vitest";
import { workspaceEdits, workspaceDefaultFields, workspaceDefaultsSaved } from "./admin-workspace-defaults.js";

const saved = { ...workspaceDefaultFields(), name: "Bellwater" };
const submitted = { ...saved, defaultSceneName: "East landing" };

describe("organization workspace defaults", () => {
  it("keeps the save payload limited to editable fields and ignores metadata-only refreshes", () => {
    const workspace = { ...saved, id: "org", ownerUserId: "owner", createdAt: "first", updatedAt: "latest" };
    const fields = workspaceDefaultFields(workspace);
    expect(fields).toEqual(saved);
    expect(workspaceEdits(saved, fields)).toEqual({});
    expect(workspaceEdits(saved, { ...fields, defaultSceneGridSize: 80 })).toEqual({ defaultSceneGridSize: 80 });
  });

  it("acknowledges a clean save without keeping a local copy over the server values", () => {
    const pending = { draft: { base: saved, values: submitted }, saving: true, status: "Saving workspace defaults" };
    expect(workspaceDefaultsSaved(pending, submitted, submitted)).toEqual({ status: "Workspace defaults saved" });
  });

  it("keeps typing during a save and checks subsequent refreshes against the submitted values", () => {
    const newer = { ...submitted, defaultSceneName: "East landing steps" };
    const pending = { draft: { base: saved, values: newer }, saving: true, status: "Saving earlier changes" };
    const result = workspaceDefaultsSaved(pending, submitted, submitted);
    expect(result.status).toContain("latest edits are unsaved");
    expect(result.saving).toBeFalsy();
    expect(result.draft?.values).toEqual(newer);
    expect(result.draft?.base).toEqual(submitted);
  });

  it("retains the host's normalized fields alongside newer typing", () => {
    const sent = { ...submitted, defaultSceneFolder: "  chapter  " };
    const confirmed = { ...sent, defaultSceneFolder: "chapter" };
    const values = { ...sent, onboardingTitle: "Welcome to the pier" };
    const result = workspaceDefaultsSaved({ draft: { base: saved, values }, status: "Saving" }, sent, confirmed);
    expect(result.draft).toEqual({ base: confirmed, values: { ...confirmed, onboardingTitle: "Welcome to the pier" } });
  });

  it("reapplies only edited values when the host changed other defaults", () => {
    const current = { ...saved, defaultSceneName: "West ferry", defaultSceneFolder: "Docks" };
    expect({ ...current, ...workspaceEdits(saved, submitted) }).toEqual({ ...current, defaultSceneName: "East landing" });
  });
});
