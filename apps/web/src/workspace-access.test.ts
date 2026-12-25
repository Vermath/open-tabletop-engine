import type { PermissionName } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { workspaceAccess } from "./workspace-access.js";

describe("workspace navigation permissions", () => {
  const scene = ["scene.create", "scene.update", "scene.delete", "scene.activate"] as const;
  const prep = [...scene, "world.create", "world.update", "handout.create", "handout.update", "journal.create", "journal.update", "plugin.install", "plugin.configure", "actor.create"] as const;
  const studio = ["ai.proposeChanges", "ai.applyChanges", "ai.readGmMemory", "combat.manage"] as const;
  const includes = (permissions: readonly PermissionName[], value: PermissionName) => permissions.includes(value);

  it("keeps prep, studio, agent and management independent for each individual permission", () => {
    for (const grant of [...prep, ...studio, "ai.use", "campaign.update", "campaign.delete", "token.move"] as const) {
      expect(workspaceAccess((permission) => permission === grant, "member"), grant).toEqual({
        canManageActiveOrganization: false,
        canManageCampaignSettings: grant === "campaign.update" || grant === "campaign.delete",
        canManagePeople: grant === "campaign.update",
        canManageArchives: grant === "campaign.update",
        canManageScenes: includes(scene, grant),
        canUsePrepWorkspace: includes(prep, grant),
        canUseAiStudioWorkspace: includes(studio, grant),
        canUseAiAgent: grant === "ai.use"
      });
    }
  });

  it("does not grant archives or content tools through an organization role", () => {
    for (const role of ["owner", "admin", "member", undefined] as const) {
      const manages = role === "owner" || role === "admin";
      expect(workspaceAccess(() => false, role)).toEqual({
        canManageActiveOrganization: manages, canManageCampaignSettings: manages, canManagePeople: manages,
        canManageArchives: false, canManageScenes: false, canUsePrepWorkspace: false, canUseAiStudioWorkspace: false, canUseAiAgent: false
      });
      expect(workspaceAccess((permission) => permission === "campaign.update", role).canManageArchives).toBe(true);
    }
  });
});
