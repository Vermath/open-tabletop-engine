import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { campaignSettingsKey, validCampaignText } from "./campaign-settings-draft.js";
import { readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { useCampaignSettings } from "./use-campaign-settings.js";

const original = createBlankCanvasDemoSnapshot("2026-01-01T00:00:00.000Z");
const campaign = original.campaigns[0]!;
const seat: api.CampaignMemberInfo = { ...original.members[0]!, permissions: ["campaign.update", "campaign.delete"] };
const key = campaignSettingsKey(campaign, seat)!;
const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (id: string) => values.get(id) ?? null,
    setItem: (id: string, value: string) => values.set(id, value),
    removeItem: (id: string) => values.delete(id)
  } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

interface Control {
  "aria-label"?: string;
  className?: string;
  children?: ReactNode;
  onChange?(event: { target: { value: string } }): void;
  onSubmit?(event: { preventDefault(): void }): void;
  onClick?(): void;
}

// Capture the real form callbacks. Each new render opens a fresh device copy, as on reload.
function panel(member?: api.CampaignMemberInfo, selectedCampaign = campaign, demo = false) {
  const snapshot = { ...original, campaigns: [selectedCampaign], members: member ? [member] : [] };
  const snapshotRef = { current: snapshot };
  const selection = { campaignId: campaign.id, sceneId: original.scenes[0]!.id, userId: seat.userId };
  const refresh = vi.fn(async () => snapshot);
  const controls = new Map<string, Control>();
  function visit(node: ReactNode) {
    Children.forEach(node, (child) => {
      if (!isValidElement<Control>(child)) return;
      const props = child.props;
      const label = props["aria-label"] ?? (typeof props.children === "string" ? props.children : props.className);
      if (label) controls.set(label, props);
      visit(props.children);
    });
  }
  function Settings() {
    const { renderCampaignSettings } = useCampaignSettings({
      seat: member, selectedCampaign, demoAssets: demo ? new Set<string>() : undefined,
      sceneId: selection.sceneId, snapshotRef, realtimeSelectionRef: { current: selection },
      runSharedMutation: (task) => task(), refresh, setSnapshot: vi.fn(), selectWorkspaceContext: vi.fn(),
      setWorkspaceMode: vi.fn(), selectInspectorTab: vi.fn(), setStatus: vi.fn()
    });
    const node = renderCampaignSettings({
      currentUserId: seat.userId, snapshot, hasPermission: () => true, campaignAction: { runAction: vi.fn() }, reportError: vi.fn()
    });
    visit(node);
    return node;
  }
  return {
    html: renderToStaticMarkup(<Settings />), snapshotRef, refresh,
    edit: (label: string, value: string) => controls.get(label)!.onChange!({ target: { value } }),
    submit: () => controls.get("account-box campaign-settings")!.onSubmit!({ preventDefault() {} }),
    click: (label: string) => controls.get(label)!.onClick!()
  };
}

it("only recovers text for the authorized live campaign editor, never a preview, reassigned seat or local demo", () => {
  writeLocalDraft(key, { revision: campaign.updatedAt, name: "Private edit" });
  expect(panel(seat).html).toContain("Private edit");
  for (const member of [undefined, { ...seat, active: false }, { ...seat, permissions: [] },
    { ...seat, campaignId: "other" }, { ...seat, userId: "other" }, { ...seat, id: "other" }, { ...seat, updatedAt: "revoked" }]) {
    expect(panel(member).html).not.toContain("Private edit");
  }
  const demo = panel(seat, campaign, true);
  expect(demo.html).not.toContain("Private edit");
  demo.edit("Edit campaign name", "In this tab");
  expect(readLocalDraft(key)).toEqual({ revision: campaign.updatedAt, name: "Private edit" });
});

it("persists just modified text and the original revision, including an intentionally empty description", () => {
  const { edit } = panel(seat);
  edit("Edit campaign rules system", "private-system");
  edit("Edit campaign visibility", "public");
  edit("Confirm campaign delete", campaign.name);
  expect(values.size).toBe(0);
  edit("Edit campaign name", "Unpublished");
  edit("Edit campaign description", "");
  expect(readLocalDraft(key)).toEqual({ revision: campaign.updatedAt, name: "Unpublished", description: "" });
  edit("Edit campaign name", campaign.name);
  expect(readLocalDraft(key)).toEqual({ revision: campaign.updatedAt, description: "" });
  panel(seat).click("Discard draft");
  expect(values.size).toBe(0);
  for (const invalid of [{ visibility: "public" }, { defaultSystemId: "other" }, { description: false }, { revision: "" }]) {
    expect(validCampaignText({ name: "Old", revision: campaign.updatedAt, ...invalid })).toBe(false);
  }
});

it("publishes only touched fields and retires the submitted copy on success", async () => {
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...campaign, description: "", updatedAt: "next" });
  panel(seat).edit("Edit campaign description", "");
  const reopened = panel(seat);
  expect(reopened.html).toContain("Draft restored from this device");
  expect(patch).not.toHaveBeenCalled();
  reopened.submit();
  await vi.waitFor(() => expect(reopened.refresh).toHaveBeenCalledOnce());
  expect(patch.mock.calls[0]![1]).toEqual({ description: "", expectedUpdatedAt: campaign.updatedAt });
  expect(values.size).toBe(0);
});

it("blocks even direct stale submissions until explicit review and preserves edits made during a save", async () => {
  const newer = { ...campaign, name: "Other GM", description: "Current details", updatedAt: "2026-01-02T00:00:00.000Z" };
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(newer);
  panel(seat).edit("Edit campaign name", "Unpublished");
  const originalEditor = panel(seat);
  originalEditor.snapshotRef.current.campaigns = [newer];
  originalEditor.submit();
  const stale = panel(seat, newer);
  expect(stale.html).toContain("Other GM");
  expect(stale.html).toContain("Unpublished");
  expect(stale.html).toContain("Campaign settings changed");
  stale.submit();
  stale.click("Keep my text");
  expect(readLocalDraft(key)).toEqual({ name: "Unpublished", revision: newer.updatedAt });
  const reviewed = panel(seat, newer);
  expect(reviewed.html).toContain("Current details");
  expect(patch).not.toHaveBeenCalled();
  reviewed.submit();
  reviewed.edit("Edit campaign name", "Newer draft");
  await vi.waitFor(() => expect(reviewed.refresh).toHaveBeenCalledOnce());
  expect(patch).toHaveBeenCalledOnce();
  expect(patch.mock.calls[0]![1]).toEqual({ name: "Unpublished", expectedUpdatedAt: newer.updatedAt });
  expect(readLocalDraft(key)).toEqual({ name: "Newer draft", revision: newer.updatedAt });
});

it("rechecks the current seat on submit and on completion", async () => {
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(campaign);
  panel(seat).edit("Edit campaign name", "Retained");
  const revoked = panel(seat);
  revoked.snapshotRef.current.members = [];
  revoked.edit("Edit campaign name", "Unauthorized");
  revoked.submit();
  expect(patch).not.toHaveBeenCalled();
  expect(readLocalDraft(key)).toEqual({ name: "Retained", revision: campaign.updatedAt });
  const saving = panel(seat);
  saving.submit();
  saving.snapshotRef.current.members = [];
  await Promise.resolve();
  expect(patch).toHaveBeenCalledOnce();
  expect(saving.refresh).not.toHaveBeenCalled();
  expect(readLocalDraft(key)).toEqual({ name: "Retained", revision: campaign.updatedAt });
});
