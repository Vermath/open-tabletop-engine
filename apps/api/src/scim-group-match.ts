import type { ScimGroup, ScimGroupRoleMapping } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

type GroupSelector = Pick<ScimGroupRoleMapping, "groupId" | "groupExternalId" | "groupDisplayName">;

export function findGroupForScimGroupRoleMapping(store: StateStore, mapping: GroupSelector): ScimGroup | undefined {
  return store.state.scimGroups.find((group) => scimGroupRoleMappingMatchesGroup(mapping, group));
}

export function scimGroupRoleMappingMatchesGroup(mapping: GroupSelector, group: ScimGroup): boolean {
  if (mapping.groupId && mapping.groupId === group.id) return true;
  if (mapping.groupExternalId && mapping.groupExternalId === group.externalId) return true;
  return Boolean(mapping.groupDisplayName && mapping.groupDisplayName.toLowerCase() === group.displayName.toLowerCase());
}
