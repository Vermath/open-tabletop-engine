import type { CampaignPluginInstallation, CampaignPluginReview } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PluginRuntimeInfo } from "./api.js";
import { CampaignPluginMarketplace, canInstallVersion } from "./campaign-plugin-marketplace.js";
import { PluginConfirmation, PluginInstallationCard } from "./campaign-plugin-manager.js";
import {
  campaignPluginReviewPath, preparePluginDecision, pluginReceiptSummary, storageLabel, type PluginDecision,
} from "./campaign-plugin-review.js";

const campaignId = "table/one";
const campaignUpdatedAt = "2026-12-18T02:00:00.000Z";
const item: CampaignPluginInstallation = {
  pluginId: "plugin #2", name: "Fog Bell", version: "1.3.0", grantCount: 1,
  revision: "b".repeat(64), permissions: ["chat.write", "plugin.configure"],
  storage: { entries: 1, bytes: 2380 }, pending: 2, approved: 1,
};
const saved: CampaignPluginInstallation = {
  ...item, pending: 0, approved: 0, revision: "d".repeat(64),
  recovery: { id: "saved", removedAt: campaignUpdatedAt, expiresAt: "2026-12-25T02:00:00.000Z", closedProposals: 3 },
};
const review: CampaignPluginReview = { campaignId, campaignUpdatedAt, items: [item, saved], recoveryDays: 7, recoveryLimit: 12 };
const remove: PluginDecision = { action: "uninstall", item, keepRecovery: true };
const restore: PluginDecision = { action: "restore", item: saved, keepRecovery: false };
const plugin: PluginRuntimeInfo = {
  id: "bell", name: "Fog Bell", version: "1.0.0", installedVersion: "1.0.0", installed: true,
  permissions: ["chat.write"], grantedPermissions: ["chat.write"], missingPermissions: [],
  updateAvailable: true, rollbackVersions: ["2.0.0"], distribution: { latestVersion: "2.0.0", availableVersions: ["1.0.0", "2.0.0"] },
  trust: { status: "trusted", policy: "require_trusted", installable: true, required: true, errors: [] },
  chatCommands: [{ command: "/bell", description: "Ring" }],
};

describe("installation review and recovery", () => {
  it("binds retries to the account, campaign, exact item revision, action and backup choice", () => {
    const first = preparePluginDecision(review, "owner", remove);
    expect(first).toEqual(preparePluginDecision(review, "owner", remove));
    expect(first.path).toBe("/api/v1/campaigns/table%2Fone/plugins/plugin%20%232/manage");
    expect(campaignPluginReviewPath(campaignId)).toBe("/api/v1/campaigns/table%2Fone/plugins/manage");
    expect(first.payload).toEqual({
      action: "uninstall", confirmPluginId: item.pluginId, expectedUserId: "owner",
      expectedUpdatedAt: campaignUpdatedAt, expectedRevision: item.revision, keepRecovery: true,
    });
    const replacement = { ...item, revision: "e".repeat(64) };
    const undo = preparePluginDecision(review, "owner", restore);
    expect(undo.payload).toEqual({
      action: "restore", confirmPluginId: saved.pluginId, expectedUserId: "owner",
      expectedUpdatedAt: campaignUpdatedAt, expectedRevision: saved.revision, recoveryId: saved.recovery!.id,
    });
    const variants = [
      preparePluginDecision(review, "other", remove),
      preparePluginDecision({ ...review, campaignId: "other" }, "owner", remove),
      preparePluginDecision({ ...review, items: [replacement] }, "owner", { ...remove, item: replacement }),
      preparePluginDecision(review, "owner", { ...remove, keepRecovery: false }),
      preparePluginDecision(review, "owner", { ...restore, action: "discard" }), undo, first,
    ];
    expect(new Set(variants.map(({ idempotencyKey }) => idempotencyKey)).size).toBe(variants.length);
  });

  it("refuses stale selections and blocked transitions but lets managers discard an unavailable package", () => {
    for (const decision of [{ ...remove, item: { ...item } }, { ...restore, item }, { ...remove, item: saved }]) {
      expect(() => preparePluginDecision(review, "owner", decision)).toThrow("Open the installation review again");
    }
    const blocked = { ...saved, recoveryBlocked: "Unavailable" };
    const selection = { ...restore, item: blocked };
    const list = { ...review, items: [blocked] };
    expect(() => preparePluginDecision(list, "owner", selection)).toThrow("Unavailable");
    expect(preparePluginDecision(list, "owner", { ...selection, action: "discard" }).payload.action).toBe("discard");
    const restricted = { ...blocked, blocked: "Access denied" };
    expect(() => preparePluginDecision({ ...list, items: [restricted] }, "owner", {
      ...selection, item: restricted, action: "discard",
    })).toThrow("Access denied");
  });

  it("summarizes effects, restricted counts, exact grants and the permanent proposal decision", () => {
    const confirm = (keepRecovery: boolean) => renderToStaticMarkup(<PluginConfirmation
      decision={{ ...remove, keepRecovery }} recoveryDays={7} disabled={false} toggle={() => {}} />);
    expect(confirm(true)).toContain("chat.write");
    expect(confirm(true)).toContain("plugin.configure");
    expect(confirm(true)).toContain("1 entry · 3 KiB");
    expect(confirm(true)).toContain("3 proposals will close permanently");
    expect(confirm(true)).toContain("Keep a recovery for 7 days");
    expect(confirm(false)).toContain("This uninstall cannot be undone.");
    expect(storageLabel(undefined)).toBe("Storage restricted");
    expect(storageLabel({ entries: 0, bytes: 0 })).toBe("No stored data");
    expect(storageLabel({ entries: 3, bytes: 765 })).toBe("3 entries · 765 B");
    const limited = renderToStaticMarkup(<PluginInstallationCard item={{ ...item, storage: undefined, blocked: "Requires plugin.configure" }} choose={() => {}} />);
    expect(limited).toContain("Storage restricted");
    expect(limited).toContain("Requires plugin.configure");
    expect(limited).toMatch(/<button[^>]+disabled/);
    const unavailable = renderToStaticMarkup(<PluginInstallationCard item={{ ...saved, recoveryBlocked: "Package unavailable" }} choose={() => {}} />);
    expect(unavailable).toContain("3 proposals closed");
    expect(unavailable).toContain("Package unavailable");
    expect(unavailable).toContain("Discard recovery");
    expect(unavailable.match(/<button[^>]+disabled/g)).toHaveLength(1);
    expect(pluginReceiptSummary(item.name, {
      action: "uninstall", campaignId, campaignUpdatedAt, pluginId: item.pluginId,
      closedProposals: 3, grantCount: 1, storageEntries: 1, recoverableUntil: saved.recovery!.expiresAt,
    })).toContain("Fog Bell uninstalled. Closed 3 proposals. Restore by ");
  });

  it("separates campaign permission from registry sync and blocks commands without chat.write", () => {
    const market = (canInstall: boolean, grantedPermissions = plugin.grantedPermissions) =>
      renderToStaticMarkup(<CampaignPluginMarketplace systemManagement={{
        campaign: { id: campaignId, updatedAt: campaignUpdatedAt }, currentUserId: "owner",
        canRegisterSystem: false, onChanged: async () => {}, onOpenActorSheet: () => {},
      }} plugins={[{ ...plugin, grantedPermissions }]} canInstall={canInstall} canSyncRegistries={false}
        onInstallPlugin={() => {}} onRunCommand={() => {}} onSyncPluginRegistries={() => {}} />);
    expect(market(false)).not.toContain("Manage installations");
    expect(market(true)).toContain("Manage installations");
    expect(market(true)).toContain("Review permissions");
    expect(market(true)).not.toContain("Roll back to 2.0.0");
    expect(market(true)).toMatch(/<button[^>]+disabled[^>]*>[^]*?Sync marketplace registries/);
    expect(market(true, [])).toContain("Commands require an available package and the chat.write grant.");
    expect(canInstallVersion(plugin, "1.0.0")).toBe(true);
    expect(canInstallVersion(plugin, "2.0.0")).toBe(false);
    expect(canInstallVersion({ ...plugin, trust: { ...plugin.trust, installable: false } }, "1.0.0")).toBe(false);
  });
});
