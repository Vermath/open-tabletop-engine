import { describe, expect, it } from "vitest";
import { campaignSetupDraftLifetimeMs, campaignSetupDraftStorageKey, defaultCampaignSetupDraft, emberVaultDraft, moveCampaignSetupRoute, openCampaignSetupDraft, supportsEmberVault, type CampaignSetupDraftScope } from "./campaign-setup-state.js";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    raw: values
  };
}

const scope: CampaignSetupDraftScope = { organizationId: "org-one", userId: "user-one", campaignId: "campaign-one" };

describe("campaign setup draft persistence", () => {
  it("starts a private, independent Ember Vault with no invitation or prior creation progress", () => {
    expect(supportsEmberVault([])).toBe(true);
    expect(supportsEmberVault([{ id: "offline-custom" }])).toBe(false);
    expect(supportsEmberVault([{ id: "dnd-5e-srd" }])).toBe(true);
    const draft = emberVaultDraft("La Bóveda de Ascuas");
    expect(draft).toMatchObject({
      name: "La Bóveda de Ascuas", starterAdventure: "ember-vault", systemId: "dnd-5e-srd",
      visibility: "private", starterContent: true, inviteEnabled: false, inviteEmail: "",
      route: { step: "campaign", skipped: [] }
    });
    expect(draft.idempotencyKeys).toBeUndefined();
    expect(draft.progress).toBeUndefined();
    const storage = memoryStorage();
    openCampaignSetupDraft(scope, storage).save(draft);
    expect(openCampaignSetupDraft(scope, storage).initial).toMatchObject({ status: "ready", draft });
  });

  it("round-trips safe input and route state within the exact campaign and user scope", () => {
    const storage = memoryStorage();
    const draft = { ...defaultCampaignSetupDraft(), name: "Resumable table", inviteEmail: "player@example.test", route: { step: "scene" as const, skipped: ["invitation" as const] } };
    openCampaignSetupDraft(scope, storage).save({ ...draft, inviteToken: "must-not-persist" } as typeof draft, 1_000);

    expect(openCampaignSetupDraft(scope, storage, 2_000).initial).toMatchObject({ status: "ready", draft });
    expect(storage.raw.get(campaignSetupDraftStorageKey(scope))).not.toContain("must-not-persist");
    expect(openCampaignSetupDraft({ ...scope, userId: "user-two" }, storage, 2_000).initial).toEqual({ status: "missing" });
    expect(openCampaignSetupDraft({ ...scope, campaignId: "campaign-two" }, storage, 2_000).initial).toEqual({ status: "missing" });
  });

  it("explains expired and incompatible drafts without silently applying them", () => {
    const storage = memoryStorage();
    openCampaignSetupDraft(scope, storage).save(defaultCampaignSetupDraft(), 1_000);
    expect(openCampaignSetupDraft(scope, storage, 1_000 + campaignSetupDraftLifetimeMs).initial).toMatchObject({ status: "expired" });

    const key = campaignSetupDraftStorageKey(scope);
    storage.setItem(key, JSON.stringify({ version: 99, scope, savedAt: 1_000, expiresAt: 9_999, draft: defaultCampaignSetupDraft() }));
    expect(openCampaignSetupDraft(scope, storage, 2_000).initial).toMatchObject({ status: "incompatible" });
    openCampaignSetupDraft(scope, storage).clear();
    expect(openCampaignSetupDraft(scope, storage, 2_000).initial).toEqual({ status: "missing" });
  });

  it("preserves newer edits and removals from a second tab", () => {
    const storage = memoryStorage();
    const first = openCampaignSetupDraft(scope, storage);
    const second = openCampaignSetupDraft(scope, storage);
    expect(first.save(defaultCampaignSetupDraft())).toBe("saved");
    expect(second.save({ ...defaultCampaignSetupDraft(), name: "Late edit" })).toBe("conflict");
    expect(second.clear()).toBe("conflict");
    const resumed = openCampaignSetupDraft(scope, storage);
    expect(first.clear()).toBe("idle");
    expect(resumed.save(defaultCampaignSetupDraft())).toBe("conflict");
    expect(storage.raw.size).toBe(0);
  });

  it("keeps unreadable data until Start fresh and notices silent write failures", () => {
    const storage = memoryStorage();
    const key = campaignSetupDraftStorageKey(scope);
    storage.setItem(key, "unreadable");
    const current = openCampaignSetupDraft(scope, storage);
    expect(current.initial.status).toBe("corrupt");
    expect(current.save(defaultCampaignSetupDraft())).toBe("conflict");
    expect(storage.getItem(key)).toBe("unreadable");
    expect(current.clear()).toBe("idle");
    expect(current.save(defaultCampaignSetupDraft())).toBe("saved");
    const ignored = openCampaignSetupDraft(scope, { ...storage, setItem() {}, removeItem() {} });
    expect(ignored.save({ ...defaultCampaignSetupDraft(), name: "New" })).toBe("failed");
    expect(ignored.clear()).toBe("failed");
    const denied = openCampaignSetupDraft(scope, { ...storage, getItem() { throw new Error("Storage blocked"); } });
    expect(denied.initial.status).toBe("unavailable");
    expect(denied.save(defaultCampaignSetupDraft())).toBe("failed");
    expect(denied.clear()).toBe("failed");
  });

  const target = { ...scope, campaignId: "campaign-two" };
  const pending = {
    ...defaultCampaignSetupDraft(),
    progress: { campaignId: target.campaignId, sourceCampaignId: scope.campaignId, onboardingCreated: false },
    idempotencyKeys: { campaign: "key", draftKey: "draft", invite: "invite", scene: "scene", journal: "journal" },
  };

  it("resumes from either workspace and clears both matching copies after setup", () => {
    const storage = memoryStorage();
    const first = openCampaignSetupDraft(scope, storage);
    expect(first.save(pending)).toBe("saved");
    expect(storage.raw.size).toBe(2);
    const resumed = openCampaignSetupDraft(target, storage);
    expect(resumed.initial).toMatchObject({ status: "ready", draft: pending });
    expect(resumed.save({ ...pending, name: "Updated" })).toBe("saved");
    expect(openCampaignSetupDraft(scope, storage).initial).toMatchObject({ draft: { name: "Updated" } });
    expect(first.clear()).toBe("conflict");
    expect(resumed.clear()).toBe("idle");
    expect(storage.raw.size).toBe(0);
  });

  it("never overwrites or clears an unrelated draft in the destination", () => {
    const storage = memoryStorage();
    const other = { ...defaultCampaignSetupDraft(), name: "Different adventure" };
    openCampaignSetupDraft(target, storage).save(other);
    const first = openCampaignSetupDraft(scope, storage);
    expect(first.save(pending)).toBe("saved");
    expect(openCampaignSetupDraft(scope, storage).clear()).toBe("idle");
    expect(openCampaignSetupDraft(target, storage).initial).toMatchObject({ draft: other });
  });

  it("restores forward, back, skip, and direct revisit routes", () => {
    const start = defaultCampaignSetupDraft().route;
    const scene = moveCampaignSetupRoute(start, "next");
    const invitation = moveCampaignSetupRoute(scene, "skip");
    expect(invitation).toEqual({ step: "invitation", skipped: ["scene"] });
    expect(moveCampaignSetupRoute(invitation, "back").step).toBe("scene");
    expect(moveCampaignSetupRoute(invitation, "campaign").step).toBe("campaign");
  });
});
