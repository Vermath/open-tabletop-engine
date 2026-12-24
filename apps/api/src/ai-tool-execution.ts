import type { AiToolContext, AiToolDefinition, AiToolJsonSchema } from "@open-tabletop/ai-core";
import type { PermissionName } from "@open-tabletop/core";
import type { FastifyReply } from "fastify";
import { aiToolErrorHttpStatus, type AiToolExecutionResult, failedToolOutput, isToolErrorOutput } from "./ai-tool-results.js";
import { type AiGeneratedAssetLease, aiGeneratedAssetLeaseScope, rollbackUnadoptedAiGeneratedAssets } from "./asset-records.js";
import { isRecord } from "./route-input.js";

export function aiToolAvailableToCaller(tool: AiToolDefinition, permissions: PermissionName[]): boolean {
  if (!aiToolPermissionSafe(tool) && !tool.requiredPermissions.includes("ai.proposeChanges")) return false;
  return tool.requiredPermissions.every((permission) => permissions.includes(permission));
}

export const AI_PERMISSION_SAFE_TOOL_NAMES = new Set(["list_proposals", "get_proposal", "apply_approved_proposal", "read_account", "read_workspace", "read_campaign", "read_world", "read_handout", "search_campaign", "read_campaign_session", "read_ai_activity", "search_memory", "read_chat", "read_roll", "read_journal", "read_board_state", "capture_board_view", "look_at_scene", "read_scene", "read_token", "read_asset", "read_combat", "read_encounter", "read_actor", "read_dice_macro", "read_fog_preset", "read_systems", "read_plugins", "read_content_imports", "read_compendium"]);

export function aiToolPermissionSafe(tool: AiToolDefinition): boolean {
  return AI_PERMISSION_SAFE_TOOL_NAMES.has(tool.name);
}

export async function executeAiTool(tools: AiToolDefinition[], toolName: string, input: unknown, context: AiToolContext): Promise<AiToolExecutionResult> {
  if (context.signal?.aborted) {
    return failedToolOutput({ error: "tool_cancelled", message: "Agent turn stopped by the user." });
  }
  const tool = tools.find((item) => item.name === toolName);
  if (!tool) return failedToolOutput({ error: "unknown_tool", toolName });

  if (!aiToolPermissionSafe(tool) && !tool.requiredPermissions.includes("ai.proposeChanges")) {
    return failedToolOutput({ error: "missing_permission", permission: "ai.proposeChanges" });
  }

  const missingPermission = tool.requiredPermissions.find((permission) => !context.permissions.includes(permission));
  if (missingPermission) {
    return failedToolOutput({ error: "missing_permission", permission: missingPermission });
  }

  const invalidInput = validateAiToolInput(tool, input);
  if (invalidInput) {
    return failedToolOutput({ error: "invalid_tool_input", message: invalidInput });
  }

  const generatedAssetLease: AiGeneratedAssetLease = { entries: [] };
  let result: AiToolExecutionResult;
  try {
    const output = await aiGeneratedAssetLeaseScope.run(generatedAssetLease, () => tool.execute(input, context));
    result = context.signal?.aborted
      ? failedToolOutput({ error: "tool_cancelled", message: "Agent turn stopped by the user." })
      : { output, failed: isToolErrorOutput(output) };
  } catch (error) {
    // The cause stays out of the output, which the model reads and the activity log keeps.
    result = { ...failedToolOutput({ error: "tool_failed", message: error instanceof Error ? error.message.slice(0, 300) : "Tool execution failed" }), cause: error };
  }

  if (!(await rollbackUnadoptedAiGeneratedAssets(generatedAssetLease))) {
    return failedToolOutput({ error: "tool_failed", message: "Generated asset cleanup failed." });
  }
  return result;
}

export function sendAiToolErrorReply(reply: FastifyReply, output: unknown): FastifyReply {
  if (!isToolErrorOutput(output)) {
    return reply.code(500).send({ error: "tool_failed", message: "AI tool execution failed." });
  }
  return reply.code(aiToolErrorHttpStatus(output)).send(output);
}

function validateAiToolInput(tool: AiToolDefinition, input: unknown): string | undefined {
  const schema = tool.parameters;
  if (!schema) return undefined;
  if (!isRecord(input)) return "Tool input must be an object.";

  for (const key of schema.required ?? []) {
    if (!(key in input) || input[key] === undefined) return `Missing required field: ${key}`;
  }

  for (const [key, value] of Object.entries(input)) {
    const property = schema.properties[key];
    if (!property) {
      if (schema.additionalProperties === false) return `Unexpected field: ${key}`;
      if (schema.additionalProperties && typeof schema.additionalProperties === "object" && !matchesAiToolJsonSchema(value, schema.additionalProperties)) return `Invalid field: ${key}`;
      continue;
    }
    if (!matchesAiToolJsonSchema(value, property)) return `Invalid field: ${key}`;
  }

  return undefined;
}

function matchesAiToolJsonSchema(value: unknown, schema: AiToolJsonSchema): boolean {
  if (schema.enum && !schema.enum.includes(String(value))) return false;
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length === 0) return true;
  return types.some((type) => {
    if (type === "string") return typeof value === "string";
    if (type === "number" || type === "integer") return typeof value === "number" && Number.isFinite(value);
    if (type === "boolean") return typeof value === "boolean";
    if (type === "array") return Array.isArray(value) && (!schema.items || value.every((item) => matchesAiToolJsonSchema(item, schema.items!)));
    if (type === "object") return matchesAiToolObjectSchema(value, schema);
    if (type === "null") return value === null;
    return true;
  });
}

function matchesAiToolObjectSchema(value: unknown, schema: AiToolJsonSchema): boolean {
  if (!isRecord(value)) return false;
  for (const key of schema.required ?? []) {
    if (!(key in value) || value[key] === undefined) return false;
  }
  for (const [key, child] of Object.entries(value)) {
    const property = schema.properties?.[key];
    if (!property) {
      if (schema.additionalProperties === false) return false;
      if (schema.additionalProperties && typeof schema.additionalProperties === "object" && !matchesAiToolJsonSchema(child, schema.additionalProperties)) return false;
      continue;
    }
    if (!matchesAiToolJsonSchema(child, property)) return false;
  }
  return true;
}
