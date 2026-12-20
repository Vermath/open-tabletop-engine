import type { InspectorTab } from "./workspace-navigation.js";
import type { WorkspaceMode } from "./workspace-types.js";
import { isInspectorTabAllowed } from "./workspace-ui-constants.js";
import { relayMount, tableRoot } from "./table-path.js";

export interface WorkspaceRoute {
  campaignId: string;
  workspace: WorkspaceMode;
  sceneId?: string;
  target?: { kind: "actor" | "journal" | "handout"; id: string } | { kind: "panel"; id: InspectorTab };
}

type Address = Pick<Location, "pathname" | "search" | "hash">;

/** Leave sign-in callbacks, invitations, recovery and the projector to their own entry points. */
export function isWorkspaceAddress(location: Address) {
  const query = new URLSearchParams(location.search);
  const page = location.pathname.slice(relayMount(location.pathname).length);
  return (page === "/" || page === "/index.html" || page === "")
    && !query.has("invite") && !query.has("token") && !query.has("table-display")
    && (!location.hash || location.hash.startsWith("#/c/"));
}

// Engine identifiers are opaque. Never interpret a segment as an API path or an external URL.
function isIdentifier(value: string) {
  return /^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,199}$/.test(value);
}

/** Resolve the first request before rendering a remembered table. The API still
 * selects from this account's campaigns and the history hook checks the target. */
export function initialWorkspaceSelection(
  launch: { campaignId?: string; sceneId?: string },
  saved: { campaignId: string; sceneId: string },
  location: Address
) {
  const link = !launch.campaignId && isWorkspaceAddress(location) ? parseWorkspaceHash(location.hash) : undefined;
  const campaignId = launch.campaignId ?? link?.campaignId ?? saved.campaignId;
  const sceneId = launch.sceneId ?? link?.sceneId ?? (saved.campaignId === campaignId ? saved.sceneId : "");
  return { campaignId, sceneId };
}

/** #/c/:campaignId/:workspace[/:sceneId][/:kind/:id] */
export function parseWorkspaceHash(hash: string): WorkspaceRoute | undefined {
  if (!hash.startsWith("#/c/") || hash.length > 1024) return;
  let parts: string[];
  try {
    parts = hash.slice(4).split("/").map(decodeURIComponent);
  } catch {
    return;
  }
  if (parts.length < 2 || parts.length > 5 || !parts.every(isIdentifier)) return;
  const [campaignId = "", workspace] = parts;
  if (workspace !== "live" && workspace !== "prep" && workspace !== "manage" && workspace !== "ai") return;
  const route: WorkspaceRoute = { campaignId, workspace };
  if (parts.length % 2 === 1) route.sceneId = parts[2];
  if (parts.length >= 4) {
    if (workspace !== "live" && workspace !== "prep") return;
    const [kind, id = ""] = parts.slice(-2);
    if (kind === "actor" || kind === "journal" || kind === "handout") route.target = { kind, id };
    else if (kind === "panel" && isInspectorTabAllowed(workspace, id)) route.target = { kind, id };
    else return;
  }
  return route;
}

export function workspaceHash({ campaignId, workspace, sceneId, target }: WorkspaceRoute) {
  const parts = [campaignId, workspace];
  if (sceneId) parts.push(sceneId);
  if (target) parts.push(target.kind, target.id);
  return parts.every(isIdentifier) ? "#/c/" + parts.map(encodeURIComponent).join("/") : "";
}

/** The recipient chooses their own seat. Never copy a query, callback, prep tab or unrelated record. */
export function workspaceSharePath(campaignId: string, kind: "scene" | "actor" | "journal" | "handout", id: string) {
  if (!id) return "";
  const hash = workspaceHash(kind === "scene"
    ? { campaignId, workspace: "live", sceneId: id }
    : { campaignId, workspace: "live", target: { kind, id } });
  return hash ? tableRoot + hash : "";
}

interface WorkspacePermissions {
  canUsePrepWorkspace: boolean;
  canUseAiStudioWorkspace: boolean;
}

export function canOpenWorkspace(mode: WorkspaceMode, permissions: WorkspacePermissions) {
  if (mode === "prep") return permissions.canUsePrepWorkspace;
  if (mode === "ai") return permissions.canUseAiStudioWorkspace;
  return true;
}

interface WorkspaceAccess extends WorkspacePermissions {
  campaignId: string;
  campaigns: readonly { id: string }[];
  accessibleScenes: readonly { id: string; campaignId: string }[];
  actors: readonly { id: string; campaignId: string }[];
  journals: readonly { id: string; campaignId: string }[];
  handouts?: readonly { id: string; campaignId: string }[];
}

/** Compare only with the current seat's filtered snapshot. Never fetch a record named in a URL. */
export function resolveWorkspaceRoute(route: WorkspaceRoute, access: WorkspaceAccess): "campaign" | "open" | "denied" {
  if (!access.campaigns.some((campaign) => campaign.id === route.campaignId)) return "denied";
  if (route.campaignId !== access.campaignId) return "campaign";
  if (!canOpenWorkspace(route.workspace, access)) return "denied";
  const visible = (record: { id: string; campaignId: string }, id?: string) =>
    record.campaignId === route.campaignId && record.id === id;
  if (route.sceneId && !access.accessibleScenes.some((scene) => visible(scene, route.sceneId))) return "denied";
  if (route.target?.kind === "actor" && !access.actors.some((actor) => visible(actor, route.target?.id))) return "denied";
  if (route.target?.kind === "journal" && !access.journals.some((journal) => visible(journal, route.target?.id))) return "denied";
  if (route.target?.kind === "handout" && !access.handouts?.some((handout) => visible(handout, route.target?.id))) return "denied";
  return "open";
}
