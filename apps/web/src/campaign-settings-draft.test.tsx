import { Children, isValidElement, type ComponentProps, type ReactNode, type SetStateAction } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { campaignSettingsKey, validCampaignText } from "./campaign-settings-draft.js";
import { LazyCampaignRulesProfilePanel, LazyCampaignWebhooksPanel } from "./deferred-panels.js";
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
  disabled?: boolean;
  onChange?(event: { target: { value: string } }): void;
  onSubmit?(event: { preventDefault(): void }): void | Promise<void>;
  onClick?(): void | Promise<void>;
}

// Capture the real form callbacks. Each new render opens a fresh device copy, as on reload.
function panel(member?: api.CampaignMemberInfo, selectedCampaign = campaign, demo = false, prepare?: "duplicate" | "delete") {
  const snapshot = { ...original, campaigns: [selectedCampaign], members: member ? [member] : [] };
  const snapshotRef = { current: snapshot };
  const selection = { campaignId: campaign.id, sceneId: original.scenes[0]!.id, userId: seat.userId };
  const refresh = vi.fn(async () => snapshot);
  const selectWorkspaceContext = vi.fn((campaignId: string, sceneId = "") => {
    Object.assign(selection, { campaignId, sceneId });
  });
  const setWorkspaceMode = vi.fn();
  const selectInspectorTab = vi.fn();
  const setStatus = vi.fn();
  const setSnapshot = vi.fn<(next: SetStateAction<api.Snapshot>) => void>();
  let rules!: ComponentProps<typeof LazyCampaignRulesProfilePanel>;
  let webhooks!: ComponentProps<typeof LazyCampaignWebhooksPanel>;
  const reportError = vi.fn();
  let action: Promise<void>;
  const controls = new Map<string, Control>();
  function visit(node: ReactNode) {
    Children.forEach(node, (child) => {
      if (isValidElement<typeof rules>(child) && child.type === LazyCampaignRulesProfilePanel) rules = child.props;
      if (isValidElement<typeof webhooks>(child) && child.type === LazyCampaignWebhooksPanel) webhooks = child.props;
      if (!isValidElement<Control>(child)) return;
      const props = child.props;
      const label = props["aria-label"] ?? (typeof props.children === "string" ? props.children : props.className);
      if (label) controls.set(label, props);
      if (child.type === "button" && props.onClick) {
        const text = Children.toArray(props.children).filter((part) => typeof part === "string").join("").trim();
        if (text) controls.set(text, props);
      }
      visit(props.children);
    });
  }
  function Settings() {
    const { renderCampaignSettings } = useCampaignSettings({
      seat: member, selectedCampaign, demoAssets: demo ? new Set<string>() : undefined,
      sceneId: selection.sceneId, snapshotRef, realtimeSelectionRef: { current: selection },
      runSharedMutation: (task) => task(), refresh, setSnapshot, selectWorkspaceContext,
      setWorkspaceMode, selectInspectorTab, setStatus
    });
    const node = renderCampaignSettings({
      currentUserId: seat.userId, snapshot, hasPermission: () => true, reportError,
      campaignAction: { runAction: (_label, run) => { action = run(); return action; } },
    });
    visit(node);
    // Let React rerender the form with the confirmed name before capturing the submit callback.
    if (prepare) {
      const copy = prepare === "duplicate";
      prepare = undefined;
      controls.get(copy ? "Duplicate campaign name" : "Confirm campaign delete")!.onChange!({
        target: { value: copy ? "Table copy" : selectedCampaign.name }
      });
    }
    return node;
  }
  return {
    html: renderToStaticMarkup(<Settings />), snapshotRef, refresh, selection, selectWorkspaceContext,
    setWorkspaceMode, selectInspectorTab, setStatus, reportError, rules, webhooks, setSnapshot,
    applyUpdates: (initial: api.Snapshot = snapshotRef.current) => setSnapshot.mock.calls.reduce(
      (current, [next]) => typeof next === "function" ? next(current) : next, initial),
    duplicate: () => {
      controls.get("content-import-form")!.onSubmit!({ preventDefault() {} });
      return action;
    },
    delete: () => controls.get("ghost-button wide danger-button")!.onClick!(),
    edit: (label: string, value: string) => controls.get(label)!.onChange!({ target: { value } }),
    submit: () => controls.get("account-box campaign-settings")!.onSubmit!({ preventDefault() {} }),
    disabled: (label: string) => controls.get(label)?.disabled,
    click: (label: string) => controls.get(label)!.onClick!()
  };
}

const rulesReceipt = { ...campaign, updatedAt: "2026-01-02T00:00:00.000Z",
  rulesProfile: { profileId: "custom", rulesVersion: "1", toggles: { flanking: true } } };
const webhookRevision = "2026-01-03T00:00:00.000Z";

it.each(["campaign", "account", "session", "seat"])("discards deferred campaign replies after a change of %s", async (change) => {
  const view = panel(seat);
  if (change === "campaign") view.selection.campaignId = "other";
  if (change === "account") view.selection.userId = "other";
  if (change === "session") vi.spyOn(api, "getSessionTransportEpoch").mockReturnValue(api.getSessionTransportEpoch() + 1);
  if (change === "seat") view.snapshotRef.current.members = [{ ...seat, permissions: [] }];
  view.rules.onSaved(rulesReceipt);
  await view.rules.onRefresh();
  view.webhooks.onCampaignUpdatedAt!(webhookRevision);
  view.webhooks.onStatus!("Webhook private plans updated");
  expect(view.setSnapshot).not.toHaveBeenCalled();
  expect(view.setStatus).not.toHaveBeenCalled();
  expect(view.refresh).not.toHaveBeenCalled();
});

it("applies deferred campaign replies to the same editor across scene navigation", async () => {
  const view = panel(seat);
  view.selection.sceneId = "next";
  view.rules.onSaved(rulesReceipt);
  view.webhooks.onCampaignUpdatedAt!(webhookRevision);
  view.webhooks.onStatus!("Campaign webhook created");
  expect(view.applyUpdates().campaigns).toEqual([{ ...rulesReceipt, updatedAt: webhookRevision }]);
  expect(view.setStatus.mock.calls).toEqual([["Campaign rules profile saved"], ["Campaign webhook created"]]);
  await view.rules.onRefresh();
  expect(view.refresh).toHaveBeenCalledExactlyOnceWith(campaign.id, "next", { syncStatus: false });
});

it("keeps newer campaign data when deferred campaign replies reach React late", () => {
  const view = panel(seat);
  const newer = { ...campaign, name: "Newer campaign", updatedAt: "2026-01-04T00:00:00.000Z" };
  view.rules.onSaved(rulesReceipt);
  view.webhooks.onCampaignUpdatedAt!(webhookRevision);
  const live = { ...view.snapshotRef.current, campaigns: [newer] };
  expect(view.applyUpdates(live).campaigns).toEqual([newer]);
  expect(view.applyUpdates({ ...live, campaigns: [campaign], members: [] }).campaigns).toEqual([campaign]);
});

const copy = { ...campaign, id: "copy", name: "Table copy" };
it.each(["duplicate", "delete"] as const)("does not follow a late %s response into another workspace", async operation => {
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({ campaign: copy });
  const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(campaign);
  const view = panel(seat, campaign, false, operation);
  const pending = view[operation]();
  view.selection.campaignId = "elsewhere";
  await pending;
  expect(operation === "delete" ? remove : post).toHaveBeenCalledOnce();
  expect(view.selectWorkspaceContext).not.toHaveBeenCalled();
  expect(view.refresh).not.toHaveBeenCalled();
  expect(view.setStatus).not.toHaveBeenCalledWith(expect.stringMatching(/deleted|duplicated/));
});

it.each(["duplicate", "delete"] as const)("distinguishes a committed %s from a failure to load its destination", async operation => {
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({ campaign: copy });
  const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(campaign);
  const view = panel(seat, campaign, false, operation);
  view.refresh.mockRejectedValueOnce(new Error("Offline"));
  await view[operation]();
  expect(operation === "delete" ? remove : post).toHaveBeenCalledOnce();
  expect(view.refresh).toHaveBeenCalledWith(operation === "delete" ? "" : copy.id, "", { syncStatus: false });
  expect(view.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/^Campaign load failed.*was (duplicated|deleted)/));
  expect(view.setWorkspaceMode).not.toHaveBeenCalled();
  expect(view.reportError).not.toHaveBeenCalled();
});

it.each(["opened", "superseded", "fallback"])("only opens Prep for a loaded copy in the same seat (%s)", async outcome => {
  vi.spyOn(api, "apiPost").mockResolvedValue({ campaign: copy });
  const view = panel(seat, campaign, false, "duplicate");
  view.refresh.mockImplementationOnce(async () => {
    const campaignId = outcome === "fallback" ? campaign.id : copy.id;
    view.snapshotRef.current = {
      ...view.snapshotRef.current, campaigns: [campaign, copy], members: [{ ...seat, campaignId }],
      membershipScope: { userId: seat.userId, campaignId, sessionEpoch: api.getSessionTransportEpoch() }
    };
    if (outcome === "superseded") view.selection.campaignId = "elsewhere";
    return view.snapshotRef.current;
  });
  await view.duplicate();
  expect(view.selectWorkspaceContext).toHaveBeenCalledWith(copy.id, "");
  if (outcome === "opened") {
    expect(view.setWorkspaceMode).toHaveBeenCalledWith("prep");
    expect(view.selectInspectorTab).toHaveBeenCalledWith("sessions");
    expect(view.setStatus).toHaveBeenLastCalledWith("Table copy duplicated and opened in Prep");
  } else {
    expect(view.setWorkspaceMode).not.toHaveBeenCalled();
    expect(view.setStatus).not.toHaveBeenCalledWith(expect.stringContaining("opened in Prep"));
  }
});

it("leaves a rejected copy in the original editor for an idempotent retry", async () => {
  vi.spyOn(api, "apiPost").mockRejectedValue(new Error("Not permitted"));
  const view = panel(seat, campaign, false, "duplicate");
  await expect(view.duplicate()).rejects.toThrow("Not permitted");
  expect(view.setStatus).toHaveBeenLastCalledWith("Campaign duplication failed: Not permitted");
  expect(view.selectWorkspaceContext).not.toHaveBeenCalled();
  expect(view.refresh).not.toHaveBeenCalled();
});

it("only recovers text for the authorized live campaign editor, never a preview, reassigned seat or local demo", () => {
  writeLocalDraft(key, { revision: campaign.updatedAt, name: "Private edit" });
  expect(panel(seat).html).toContain("Private edit");
  for (const member of [undefined, { ...seat, active: false }, { ...seat, permissions: [] },
    { ...seat, campaignId: "other" }, { ...seat, userId: "other" }, { ...seat, id: "other" }, { ...seat, updatedAt: "revoked" }]) {
    expect(panel(member).html).not.toContain("Private edit");
  }
  const demo = panel(seat, campaign, true);
  expect(demo.html).not.toContain("Private edit");
  expect(demo.html).not.toContain("Archive Campaign");
  expect(demo.html).toContain("Save in this tab");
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
  expect(reopened.setStatus).toHaveBeenLastCalledWith(`${campaign.name} updated`);
  expect(reopened.refresh).toHaveBeenCalledWith(campaign.id, reopened.selection.sceneId, { syncStatus: false });
  expect(patch.mock.calls[0]![1]).toEqual({ description: "", expectedUpdatedAt: campaign.updatedAt });
  expect(values.size).toBe(0);
});

const archived = { ...campaign, archivedAt: campaign.updatedAt };
it.each([
  ["Archive Campaign", campaign, archived],
  ["Restore Campaign", archived, campaign]
] as const)("requires the original authorized editor and matching state before %s", async (button, selected, changed) => {
  const post = vi.spyOn(api, "apiPost").mockResolvedValue(changed);
  const preview = panel(undefined, selected);
  expect(preview.disabled(button)).toBe(true);
  await preview.click(button);
  const view = panel(seat, selected);
  expect(view.disabled(button)).toBe(false);
  view.selection.userId = "another-account";
  await view.click(button);
  view.selection.userId = seat.userId;
  view.snapshotRef.current.campaigns = [changed];
  await view.click(button);
  view.snapshotRef.current.campaigns = [selected];
  view.snapshotRef.current.members = [{ ...seat, permissions: [] }];
  await view.click(button);
  expect(post).not.toHaveBeenCalled();
});

it.each([false, true])("reports a rejected settings save only to its editor and retains the draft (switched %s)", async switched => {
  const failure = new Error("Save failed");
  const patch = vi.spyOn(api, "apiPatch").mockRejectedValue(failure);
  panel(seat).edit("Edit campaign name", "Unpublished");
  const view = panel(seat);
  const pending = view.submit();
  if (switched) view.selection.userId = "another-account";
  await pending;
  expect(patch).toHaveBeenCalledOnce();
  if (switched) expect(view.reportError).not.toHaveBeenCalled();
  else expect(view.reportError).toHaveBeenCalledExactlyOnceWith(failure);
  expect(readLocalDraft(key)).toEqual({ name: "Unpublished", revision: campaign.updatedAt });
});

it("drops an archive refresh error after an account switch", async () => {
  vi.spyOn(api, "apiPost").mockResolvedValue(archived);
  const view = panel(seat);
  view.refresh.mockImplementationOnce(async () => {
    view.selection.userId = "another-account";
    throw new Error("Refresh failed");
  });
  await view.click("Archive Campaign");
  expect(view.refresh).toHaveBeenCalledOnce();
  expect(view.reportError).not.toHaveBeenCalled();
});

it.each([
  ["Archive Campaign", campaign, "archive", "archived"],
  ["Restore Campaign", archived, "restore", "restored"]
] as const)("preserves the named confirmation for %s while refreshing the current scene", async (button, selected, action, result) => {
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({ ...campaign, name: "Ember" });
  const view = panel(seat, selected);
  const pending = view.click(button);
  view.selection.sceneId = "latest";
  await pending;
  expect(post).toHaveBeenCalledExactlyOnceWith(`/api/v1/campaigns/${campaign.id}/${action}`,
    expect.objectContaining({ expectedUpdatedAt: selected.updatedAt }), expect.objectContaining({ idempotencyKey: expect.any(String) }));
  expect(view.setStatus).toHaveBeenCalledExactlyOnceWith(`Ember ${result}`);
  expect(view.refresh).toHaveBeenCalledExactlyOnceWith(campaign.id, "latest", { syncStatus: false });
});

it.each(["campaign", "session", "seat"] as const)("ignores an archive receipt after a change of %s", async change => {
  const post = vi.spyOn(api, "apiPost").mockResolvedValue(archived);
  const view = panel(seat);
  const pending = view.click("Archive Campaign");
  if (change === "campaign") view.selection.campaignId = "elsewhere";
  if (change === "session") vi.spyOn(api, "getSessionTransportEpoch").mockReturnValue(api.getSessionTransportEpoch() + 1);
  if (change === "seat") view.snapshotRef.current.members = [];
  await pending;
  expect(post).toHaveBeenCalledOnce();
  expect(view.setStatus).not.toHaveBeenCalled();
  expect(view.refresh).not.toHaveBeenCalled();
});

it.each([false, true])("only reports a failed restore in the original editor (switched %s)", async switched => {
  const failure = new Error("Restore failed");
  vi.spyOn(api, "apiPost").mockRejectedValue(failure);
  const view = panel(seat, archived);
  const pending = view.click("Restore Campaign");
  if (switched) view.selection.campaignId = "elsewhere";
  await pending;
  if (switched) expect(view.reportError).not.toHaveBeenCalled();
  else expect(view.reportError).toHaveBeenCalledExactlyOnceWith(failure);
  expect(view.setStatus).not.toHaveBeenCalled();
  expect(view.refresh).not.toHaveBeenCalled();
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
