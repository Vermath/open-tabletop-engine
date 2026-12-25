import type { OrganizationMemberRole, PermissionName } from "@open-tabletop/core";

/** Derive navigation from this seat on every render. Organization management does not grant campaign access. */
export function workspaceAccess(hasPermission: (permission: PermissionName) => boolean, organizationRole?: OrganizationMemberRole) {
  const canManageActiveOrganization = organizationRole === "owner" || organizationRole === "admin";
  const canManageCampaignSettings = hasPermission("campaign.update") || hasPermission("campaign.delete") || canManageActiveOrganization;
  const canManagePeople = hasPermission("campaign.update") || canManageActiveOrganization;
  const canManageScenes = hasPermission("scene.create") || hasPermission("scene.update") || hasPermission("scene.delete") || hasPermission("scene.activate");
  const canManageArchives = hasPermission("campaign.update");
  const canUsePrepWorkspace = canManageScenes || hasPermission("world.create") || hasPermission("world.update") || hasPermission("handout.create") || hasPermission("handout.update") || hasPermission("journal.create") || hasPermission("journal.update") || hasPermission("plugin.install") || hasPermission("plugin.configure") || hasPermission("actor.create");
  const canUseAiStudioWorkspace = hasPermission("ai.proposeChanges") || hasPermission("ai.applyChanges") || hasPermission("ai.readGmMemory") || hasPermission("combat.manage");
  const canUseAiAgent = hasPermission("ai.use");
  return {
    canManageActiveOrganization, canManageCampaignSettings, canManagePeople, canManageScenes, canManageArchives,
    canUsePrepWorkspace, canUseAiStudioWorkspace, canUseAiAgent
  };
}
