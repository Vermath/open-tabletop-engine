import { openApiSpec } from "@open-tabletop/api-contracts";
import type { Campaign, PermissionName } from "@open-tabletop/core";
import { audioUploadAction, audioUploadBody } from "./mcp-audio-upload.js";
import { campaignActions } from "./mcp-actions.js";
import { workspaceTools } from "./mcp-workspace.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

type Operation = NonNullable<(typeof openApiSpec.paths)[string]["post"]>;
export type McpAction = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  operation: Operation;
  permission: keyof typeof campaignActions;
};

export const readOnlyTools = new Set([
  "list_proposals", "get_proposal", "search_campaign", "search_memory", "capture_board_view", "look_at_scene",
  "read_account", "read_workspace", "read_campaign", "read_world", "read_handout", "read_campaign_session",
  "read_ai_activity", "read_dice_macro", "read_fog_preset", "read_systems", "read_plugins", "read_content_imports",
  "read_chat", "read_roll", "read_journal", "read_board_state", "read_scene", "read_token", "read_asset",
  "read_combat", "read_encounter", "read_actor", "read_compendium", "simulate_encounter",
  "list_campaigns", "list_actions", "describe_action", "query_table",
]);

export const actions = new Map<string, McpAction>();
export const workspaceActions = new Map<string, McpAction>();
const workspaceIds = new Set([...workspaceTools.values()].map(([id]) => id));
const permissions = new Map<string, McpAction["permission"]>();
for (const permission of Object.keys(campaignActions) as McpAction["permission"][]) {
  for (const id of campaignActions[permission]!) permissions.set(id, permission);
}
for (const [path, methods] of Object.entries(openApiSpec.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    const permission = permissions.get(operation.operationId);
    if (workspaceIds.has(operation.operationId)) {
      workspaceActions.set(operation.operationId, { method: method.toUpperCase() as McpAction["method"], path, operation, permission: "contextual" });
    }
    if (!permission) continue;
    actions.set(operation.operationId, { method: method.toUpperCase() as McpAction["method"], path, operation, permission });
  }
}

export function actionDiscovery(store: StateStore, campaign: Campaign, userId: string, permissions: PermissionName[]) {
  const available = new Set(permissions);
  // A map can give a player extra editing rights. Never infer which map
  // from those grants here. Its route resolves the exact record on use.
  if (store.state.members.some(row => row.campaignId === campaign.id && row.userId === userId)) {
    for (const scene of store.state.scenes) {
      if (scene.campaignId !== campaign.id) continue;
      for (const permission of scene.permissions?.[userId] ?? []) available.add(permission);
    }
  }
  return (action: McpAction) => {
    if (campaign.archivedAt && action.method !== "GET" && action.operation.operationId !== "postCampaignsCampaignIdRestore") return false;
    if (action.operation.operationId === "postCampaignsCampaignIdOwnershipTransfer") return campaign.ownerUserId === userId;
    if (action.operation.operationId === "patchTokensTokenId") return available.has("token.move") || available.has("token.update");
    if (action.operation.operationId === "patchActorsActorId") return available.has("actor.updateOwned") || available.has("actor.update");
    if (action.operation.operationId === "postCampaignsCampaignIdSystemsSystemIdCharacters") {
      const policy = campaign.characterReviewPolicy;
      return available.has("actor.create") || (campaign.defaultSystemId === "dnd-5e-srd" && policy?.mode === "optional" &&
        !!policy.playerCreation && available.has("actor.read") && available.has("actor.updateOwned") &&
        store.state.members.some(m => m.campaignId === campaign.id && m.userId === userId && m.role === "player"));
    }
    return action.permission === "contextual" || available.has(action.permission);
  };
}

export const shortcuts = new Map<string, [string, string]>([
  ["post_chat_message", ["postChatMessages", "Send a chat message immediately as the current player, including whispers."]],
  ["make_dice_roll", ["postDiceRoll", "Roll dice immediately and post the result to the table."]],
  ["update_token", ["patchTokensTokenId", "Move or edit a token directly. Movement uses x, y and the current token expectedUpdatedAt."]],
  ["move_tokens", ["postScenesSceneIdTokensMove", "Move a group of tokens together on one scene."]],
  ["set_token_target", ["postTokensTokenIdTarget", "Target or untarget a visible token for this player."]],
  ["create_token", ["postScenesSceneIdTokens", "Place a token in a scene."]],
  ["create_actor", ["postCampaignsCampaignIdActors", "Create a character or NPC in this campaign."]],
  ["update_actor", ["patchActorsActorId", "Edit an actor you control. Supply its current revision."]],
  ["upload_audio_asset", [audioUploadAction, "Upload an MP3 or WAV up to 720 KiB to this campaign. Use the returned asset.url with postCampaignsCampaignIdAudio to add a soundboard track."]],
  ["create_scene", ["postCampaignsCampaignIdScenes", "Create a map scene at the current campaign revision."]],
  ["create_journal_entry", ["postCampaignsCampaignIdJournal", "Write a journal entry with an explicit audience."]],
  ["start_combat", ["postCampaignsCampaignIdCombatsStart", "Start combat with the selected participants."]],
  ["end_turn", ["postCombatsCombatIdEndTurn", "End the current turn if you control it."]],
]);

export function delegatesToApi(name: unknown): boolean {
  return typeof name === "string" && (name === "query_table" || name === "execute_action" || workspaceTools.has(name) || shortcuts.has(name));
}

export const stringField = { type: "string", minLength: 1 };
export const retryKey = { type: "string", pattern: "^[A-Za-z0-9._:-]{1,128}$", description: "Unique key for this write. Reuse only for retries of the same action." };
export function objectSchema(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", properties, required, additionalProperties: false };
}

export function describeAction(action: McpAction) {
  const { operation, path, method, permission } = action;
  return { action: operation.operationId, method, path, permission, readOnly: method === "GET" };
}

// MCP clients don't have the OpenAPI components document. Inline only the
// referenced request schemas and stop expansion at a recursive edge.
function expand(value: unknown, ancestors: string[] = []): unknown {
  if (Array.isArray(value)) return value.map(item => expand(item, ancestors));
  if (!isRecord(value)) return value;
  if (typeof value.$ref === "string") {
    const name = value.$ref.slice("#/components/schemas/".length);
    if (ancestors.includes(name)) return {};
    const component = (openApiSpec.components.schemas as Record<string, unknown>)[name];
    return expand(component, [...ancestors, name]);
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expand(child, ancestors)]));
}

export function actionInputs({ operation, method }: McpAction) {
  if (operation.operationId === audioUploadAction) {
    return objectSchema({ body: audioUploadBody, idempotencyKey: retryKey }, ["body", "idempotencyKey"]);
  }
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const location of ["path", "query"]) {
    const fields = operation.parameters?.filter(p => p.in === location && (p.name !== "campaignId" || workspaceIds.has(operation.operationId))) ?? [];
    if (!fields.length) continue;
    const mandatory = fields.filter(p => p.required).map(p => p.name);
    properties[location] = objectSchema(Object.fromEntries(fields.map(p => [p.name, expand(p.schema)])), mandatory);
    if (mandatory.length) required.push(location);
  }
  const json = operation.requestBody?.content["application/json"];
  if (isRecord(json)) {
    const body = expand(json.schema);
    if (!workspaceIds.has(operation.operationId) && isRecord(body) && isRecord(body.properties)) {
      delete body.properties.campaignId;
      if (Array.isArray(body.required)) body.required = body.required.filter(key => key !== "campaignId");
    }
    properties.body = body;
    if (operation.requestBody?.required) required.push("body");
  }
  if (method !== "GET") {
    properties.idempotencyKey = retryKey;
    required.push("idempotencyKey");
  }
  return objectSchema(properties, required);
}

export const discoveryTools = [
  {
    name: "list_actions",
    description: "Find direct actions available to your seat, including contextual actions checked against the specific target. Filter by keyword, such as token, journal or combat.",
    inputSchema: objectSchema({ search: stringField, offset: { type: "integer", minimum: 0 } }),
  },
  {
    name: "describe_action",
    description: "Get the exact path fields, query and body schema for one action before calling query_table or execute_action. Campaign ID is supplied separately.",
    inputSchema: objectSchema({ action: stringField }, ["action"]),
  },
  {
    name: "query_table",
    description: "Run a GET action from list_actions with live visibility checks. Use this to read current revisions before making changes.",
    inputSchema: objectSchema({ action: stringField, path: { type: "object" }, query: { type: "object" } }, ["action"]),
  },
  {
    name: "execute_action",
    description: "Perform a non-GET action from list_actions immediately with your signed-in permissions. Call describe_action first. On conflict, re-read before retrying.",
    inputSchema: objectSchema({ action: stringField, path: { type: "object" }, query: { type: "object" }, body: { type: "object" }, idempotencyKey: retryKey }, ["action", "idempotencyKey"]),
  },
];
