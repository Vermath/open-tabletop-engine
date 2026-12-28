import type { Campaign, PermissionName } from "@open-tabletop/core";
import type { AiToolDefinition } from "@open-tabletop/ai-core";
import { aiToolAvailableToCaller } from "./ai-tool-execution.js";
import { mcpError, mcpResult } from "./ai-threads.js";
import { isRecord } from "./route-input.js";

export interface McpSeat {
  campaign: Campaign;
  permissions: PermissionName[];
}

const resources = [
  ["summary", "read_campaign"], ["board", "read_board_state"], ["journal", "read_journal"],
  ["combat", "read_combat"], ["chat", "read_chat"], ["rules", "read_compendium"],
] as const;
const templates = [
  ["scenes", "read_scene", "sceneId"], ["actors", "read_actor", "actorId"], ["tokens", "read_token", "tokenId"],
] as const;

export function campaignResources(seats: McpSeat[], tools: AiToolDefinition[]) {
  return seats.flatMap(seat => {
    const prefix = "otte://campaigns/" + encodeURIComponent(seat.campaign.id) + "/";
    const allowed = (name: string) => tools.some(tool => tool.name === name && aiToolAvailableToCaller(tool, seat.permissions));
    return [
      ...resources.filter(([, name]) => allowed(name)).map(([key, tool]) => ({
        seat, tool, uri: prefix + key, name: seat.campaign.name + " · " + key, field: undefined,
      })),
      ...templates.filter(([, name]) => allowed(name)).map(([key, tool, field]) => ({
        seat, tool, uri: prefix + key + "/", name: seat.campaign.name + " · " + key, field,
      })),
    ];
  });
}

export function matchResource(uri: string, catalog: ReturnType<typeof campaignResources>) {
  for (const resource of catalog) {
    if (!resource.field) {
      if (uri === resource.uri) return { ...resource, args: {} };
      continue;
    }
    if (!uri.startsWith(resource.uri)) continue;
    try {
      const id = decodeURIComponent(uri.slice(resource.uri.length));
      if (/^[\w.:-]{1,256}$/.test(id) && id !== "." && id !== "..") return { ...resource, args: { [resource.field]: id } };
    } catch { return undefined; }
  }
}

const prompts = new Map([
  ["encounter-design", "Use visible party and board state to design a balanced encounter. Explain the tradeoffs and draft the encounter."],
  ["session-recap", "Summarize recent visible chat, journal entries and combat. Distinguish confirmed events from unresolved threads. Respect each audience."],
  ["npc-generate", "Read the visible campaign setting and draft an NPC with a goal, a distinctive voice and a link to the party."],
  ["rules-lookup", "Look up the question in this table's rules compendium. Cite the rule or explain which ruling is up to the GM."],
]);

export function campaignPrompts(id: string | number, method: string, params: Record<string, unknown>, seats: McpSeat[]) {
  if (method === "prompts/list") {
    return mcpResult(id, { prompts: [...prompts].map(([name, description]) => ({
      name, description, arguments: [
        { name: "campaignId", description: "Campaign from list_campaigns", required: true },
        { name: "focus", description: "Question, theme or session to focus on", required: false },
      ],
    })) });
  }
  const description = typeof params.name === "string" && prompts.get(params.name);
  const args = params.arguments;
  if (!description || !isRecord(args) || !seats.some(seat => seat.campaign.id === args.campaignId) ||
    (args.focus !== undefined && typeof args.focus !== "string")) return mcpError(id, -32602, "Unknown prompt or invalid campaign arguments.");
  const text = description + "\nCampaign ID: " + args.campaignId + (args.focus ? "\nFocus: " + args.focus : "");
  return mcpResult(id, { description, messages: [{ role: "user", content: { type: "text", text } }] });
}
