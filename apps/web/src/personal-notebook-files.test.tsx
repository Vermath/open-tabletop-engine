import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { NotebookFiles } from "./personal-notebook-files.js";
import { sessionOnlyMarker, type Notebook } from "./personal-notebook-store.js";

// Render with no offline shortcut and no dependence on the host's storage settings.
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => null }); });
afterEach(() => { vi.unstubAllGlobals(); });

const at = "2026-12-18T00:00:00.000Z";
const seat: CampaignMemberInfo = {
  id: "seat", campaignId: "campaign", userId: "player", role: "player", active: true,
  user: { id: "player", displayName: "Player", email: "player@example.test" }, permissions: ["campaign.read", "journal.read"],
  createdAt: at, updatedAt: at,
};

function files(raw: string | null, problem?: Notebook["problem"], device = false) {
  return renderToStaticMarkup(<NotebookFiles book={{ key: "notes", device, notes: [], raw, problem }}
    seat={seat} changed={false} unsaved={false} discardDamaged={vi.fn()} clear={vi.fn()} save={vi.fn()} />);
}

it("only promises to remember session-only storage when the preference has been saved", () => {
  expect(files(sessionOnlyMarker)).toContain("remembers the session-only setting");
  for (const html of [files(null), files(null, "unavailable"), files("broken", "damaged")]) {
    expect(html).toContain("Download a copy before leaving");
    expect(html).not.toMatch(/remembers|future visits/);
  }
});

it("explains how to retry blocked storage without reloading or losing temporary writing", () => {
  const blocked = files(null, "unavailable");
  expect(blocked).toContain("close and reopen My notes in this tab");
  expect(blocked).toContain("Reloading the page erases temporary writing");
  expect(blocked).toContain("Keep on device");
  expect(blocked).not.toMatch(/<button\b[^>]*>Keep on device<\/button>|Remove damaged data/);
  expect(files("broken", "damaged")).toContain("Remove damaged data");
  expect(files(null)).toMatch(/<button\b[^>]*>Keep on device<\/button>/);
  expect(files(null, undefined, true)).toContain("sign out before handing it over");
});
