import { seedState, type Scene, type SceneActivationHistoryEntry } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SceneComparisonPanel } from "./scene-comparison-panel.js";
import { formatDateTime } from "./sheet-format.js";

const vault = seedState().scenes[0]!;
const camp: Scene = { ...vault, id: "scn_camp", name: "Camp" };
const created: SceneActivationHistoryEntry = {
  id: "sact_created", sceneId: camp.id, source: "create",
  activatedAt: "2026-07-18T10:00:00.000Z", deactivatedSceneIds: []
};
const activated: SceneActivationHistoryEntry = {
  ...created, id: "sact_activated", source: "activate", activatedAt: "2026-07-20T11:00:00.000Z",
  previousActiveSceneId: vault.id, deactivatedSceneIds: [vault.id]
};

function render(activationHistory: SceneActivationHistoryEntry[], accessibleScenes: Scene[] = [vault]) {
  return renderToStaticMarkup(
    <SceneComparisonPanel selectedScene={{ ...camp, activationHistory }} accessibleScenes={accessibleScenes}
      snapshot={{ tokens: [], assets: [] }} annotationExpiryNow={0} />
  );
}

describe("Scene activation history", () => {
  it("shows the exact count and omits the disclosure until there are earlier activations", () => {
    const empty = render([]);
    expect(empty).toContain("<strong>0 activations</strong>");
    expect(empty).toContain("No recorded activations yet.");
    expect(empty).not.toContain("<details");

    const single = render([activated]);
    expect(single).toContain("<strong>1 activation</strong>");
    expect(single).toContain("Previous scene · Vault Entry");
    expect(single).not.toContain(vault.id);
    expect(single).not.toContain("<details");
  });

  it("sorts by time and labels creation separately in the collapsed history", () => {
    const rows = [activated, created];
    const [latest, earlier] = render(rows).split("<details>");
    expect(latest).toContain("<strong>2 activations</strong>");
    expect(latest).toContain("<strong>Activated</strong>");
    expect(latest).toContain(formatDateTime(activated.activatedAt));
    expect(earlier).toContain("Earlier activations");
    expect(earlier).toContain("Created and activated");
    expect(earlier).toContain(formatDateTime(created.activatedAt));
    expect(earlier).not.toContain("Previous scene");
    expect(rows).toEqual([activated, created]);
  });

  it("shows the last write first at the 20-row cap without disclosing missing or cross-campaign scenes", () => {
    const other = { ...vault, campaignId: "other", id: "scn_other", name: "Private map" };
    const rows = Array.from({ length: 20 }, (_, index) => ({
      ...activated, id: `sact_${index}`,
      previousActiveSceneId: index === 19 ? "scn_deleted" : index === 0 ? other.id : vault.id
    }));
    const html = render(rows, [vault, other]);
    const [latest, earlier] = html.split("<details>");
    expect(latest).toContain("<strong>Latest 20 activations</strong>");
    expect(latest).toContain("Previous scene unavailable");
    expect(earlier?.match(/<li>/g)).toHaveLength(19);
    expect(earlier).toContain("Previous scene · Vault Entry");
    expect(earlier).toContain("Previous scene unavailable");
    expect(html).not.toMatch(/scn_|sact_|Private map/);
    expect(rows[19]?.previousActiveSceneId).toBe("scn_deleted");
  });
});
