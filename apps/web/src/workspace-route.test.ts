import { describe, expect, it } from "vitest";
import {
  canOpenWorkspace, initialWorkspaceSelection, isWorkspaceAddress, parseWorkspaceHash, resolveWorkspaceRoute, workspaceHash, workspaceSharePath, type WorkspaceRoute
} from "./workspace-route.js";

const view = { campaignId: "camp_1", workspace: "live", sceneId: "scn_1" } satisfies WorkspaceRoute;
const seat = {
  campaignId: view.campaignId,
  campaigns: [{ id: view.campaignId }, { id: "camp_2" }],
  accessibleScenes: [{ id: view.sceneId, campaignId: view.campaignId }],
  actors: [{ id: "act_1", campaignId: view.campaignId }],
  journals: [{ id: "jnl_1", campaignId: view.campaignId }],
  canUsePrepWorkspace: false, canUseAiStudioWorkspace: false
};

describe("workspace history addresses", () => {
  it("uses this seat’s permissions for both open panels and links", () => {
    for (const canUsePrepWorkspace of [false, true]) {
      for (const canUseAiStudioWorkspace of [false, true]) {
        const access = { ...seat, canUsePrepWorkspace, canUseAiStudioWorkspace };
        const expected = { live: true, manage: true, prep: canUsePrepWorkspace, ai: canUseAiStudioWorkspace };
        for (const workspace of ["live", "manage", "prep", "ai"] as const) {
          expect(canOpenWorkspace(workspace, access)).toBe(expected[workspace]);
          expect(resolveWorkspaceRoute({ ...view, workspace }, access)).toBe(expected[workspace] ? "open" : "denied");
        }
      }
    }
  });

  it("opens the linked campaign first without carrying a scene from the previous table", () => {
    const address = { pathname: "/", search: "", hash: "#/c/camp_2/live/journal/jnl_book" };
    const saved = { campaignId: "camp_1", sceneId: "scn_left" };
    expect(initialWorkspaceSelection({}, saved, address)).toEqual({ campaignId: "camp_2", sceneId: "" });
    expect(initialWorkspaceSelection({}, saved, { ...address, hash: "#/c/camp_2/prep/scn_b" })).toEqual({ campaignId: "camp_2", sceneId: "scn_b" });
    expect(initialWorkspaceSelection({}, saved, { ...address, hash: "#/c/camp_1/live" })).toEqual(saved);
    expect(initialWorkspaceSelection({}, saved, { ...address, hash: "#/c/camp_2/live/%2F" })).toEqual(saved);
    expect(initialWorkspaceSelection({}, saved, { ...address, search: "?invite=abc" })).toEqual(saved);
    expect(initialWorkspaceSelection({ campaignId: "invite", sceneId: "" }, saved, address)).toEqual({ campaignId: "invite", sceneId: "" });
  });

  it("round-trips each workspace with optional scene and inspector destinations", () => {
    const routes: WorkspaceRoute[] = [
      view,
      { ...view, workspace: "prep", target: { kind: "journal", id: "jnl_1" } },
      { ...view, target: { kind: "handout", id: "hnd_1" } },
      { ...view, workspace: "manage" },
      { campaignId: "camp_1", workspace: "ai" },
      { ...view, target: { kind: "panel", id: "chat" } },
      { campaignId: "camp_1", workspace: "prep", target: { kind: "panel", id: "sessions" } },
      { campaignId: "camp_1", workspace: "live", target: { kind: "actor", id: "npc:demo.srd" } }
    ];
    for (const route of routes) expect(parseWorkspaceHash(workspaceHash(route))).toEqual(route);
  });

  it("builds record links without disclosing prep context or the GM’s current scene", () => {
    expect(workspaceSharePath("camp_1", "scene", "scn_1")).toBe("/#/c/camp_1/live/scn_1");
    expect(workspaceSharePath("camp_1", "journal", "jnl_1")).toBe("/#/c/camp_1/live/journal/jnl_1");
    expect(workspaceSharePath("camp_1", "handout", "hnd_1")).toBe("/#/c/camp_1/live/handout/hnd_1");
    expect(workspaceSharePath("camp_1", "actor", "act_1")).toBe("/#/c/camp_1/live/actor/act_1");
    expect(workspaceSharePath("camp_1?invite=secret", "actor", "act_1")).toBe("");
    expect(workspaceSharePath("camp_1", "actor", "")).toBe("");
  });

  it.each([
    "#/c/camp_1", "#/c//prep", "#/c/camp_1/live/", "#/c/camp_1/live/actor/%2F..", "#/c/camp_1/live/../actor/me",
    "#/c/camp_1/live/actor/%25zz", "#/c/camp_1/live/actor/%zz", "#/c/camp_1/live/journal/%23ssoToken%3Dsecret",
    "#/c/camp_1/live/a/b/c/d", "#/c/camp_1/manage/actor/act_1", "#/c/camp_1/live/panel/sessions",
    "#/c/camp_1/destroy", "#/c/camp_1/live/token/secret", "#/c/camp_1/live/" + "x".repeat(2048)
  ])("rejects malformed or unsupported fragments without throwing (%#)", (hash) => {
    expect(parseWorkspaceHash(hash)).toBeUndefined();
  });

  it("leaves all startup URLs to existing handlers", () => {
    for (const href of ["/join", "/reset-password", "/?invite=secret", "/?token=secret", "/?table-display",
      "/#ssoToken=otte-cookie-session", "/#readme", "/?invite=secret#/c/camp_1/live"]) {
      expect(isWorkspaceAddress(new URL(href, "https://table.example"))).toBe(false);
    }
    expect(isWorkspaceAddress(new URL("https://table.example/"))).toBe(true);
    expect(isWorkspaceAddress(new URL("https://table.example/#/c/camp_1/live"))).toBe(true);
  });

  it("resolves visible records in their own campaign only", () => {
    expect(resolveWorkspaceRoute(view, seat)).toBe("open");
    expect(resolveWorkspaceRoute({ ...view, target: { kind: "actor", id: "act_1" } }, seat)).toBe("open");
    expect(resolveWorkspaceRoute({ ...view, target: { kind: "journal", id: "jnl_1" } }, seat)).toBe("open");
    const link = { ...view, target: { kind: "handout" as const, id: "hnd_1" } };
    expect(resolveWorkspaceRoute(link, { ...seat, handouts: [{ id: "hnd_1", campaignId: "camp_1" }] })).toBe("open");
    expect(resolveWorkspaceRoute(link, { ...seat, handouts: [{ id: "hnd_1", campaignId: "camp_2" }] })).toBe("denied");
    expect(resolveWorkspaceRoute(link, seat)).toBe("denied");
    expect(resolveWorkspaceRoute({ ...view, campaignId: "camp_2" }, seat)).toBe("campaign");
    expect(resolveWorkspaceRoute({ ...view, campaignId: "camp_3" }, seat)).toBe("denied");
    expect(resolveWorkspaceRoute({ ...view, target: { kind: "journal", id: "jnl_1" } },
      { ...seat, journals: [{ id: "jnl_1", campaignId: "camp_2" }] })).toBe("denied");
  });

  it("denies inaccessible scenes, views and records without differentiating the reason", () => {
    const privateLinks: WorkspaceRoute[] = [
      { ...view, workspace: "prep" }, { ...view, workspace: "ai" }, { ...view, sceneId: "unpublished" },
      { ...view, target: { kind: "actor", id: "private" } }, { ...view, target: { kind: "journal", id: "missing" } }
    ];
    for (const link of privateLinks) expect(resolveWorkspaceRoute(link, seat)).toBe("denied");
    expect(resolveWorkspaceRoute({ ...view, workspace: "prep" }, { ...seat, canUsePrepWorkspace: true })).toBe("open");
  });
});
