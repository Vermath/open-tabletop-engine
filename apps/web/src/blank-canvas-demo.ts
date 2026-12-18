import { permissionsForRole } from "@open-tabletop/core";
import type { ChatMessage, DiceRoll, MapAsset, Scene, SceneMapPin } from "@open-tabletop/core";
import { parseInlineRoll, renderInlineRoll, rollFormula } from "@open-tabletop/dice-engine";
import type { Snapshot } from "./api.js";
import type { OutboundAction } from "./table-outbox-store.js";

export const blankCanvasDemoUserId = "usr_blank_canvas_demo";
export const blankCanvasDemoOrganizationId = "org_blank_canvas_demo";
export const blankCanvasDemoCampaignId = "camp_blank_canvas_demo";
export const blankCanvasDemoSceneId = "scn_blank_canvas_demo";
export const blankCanvasDemoSystemId = "generic-fantasy";
export const blankCanvasDemoNotice = "Demo mode: changes are local to this tab and reset when you leave or refresh.";

type DemoChatInput = Pick<ChatMessage, "body" | "type" | "visibility" | "recipientUserIds" | "rollId" | "replyToMessageId" | "inlineRollAt">;

export function blankCanvasTableRoll(identity: Pick<DiceRoll, "id" | "campaignId" | "userId">, formula: string, visibility: DiceRoll["visibility"], label: string): DiceRoll {
  const timestamp = new Date().toISOString();
  const result = rollFormula(formula);
  return { ...identity, formula, label, visibility, terms: result.terms, total: result.total, createdAt: timestamp, updatedAt: timestamp };
}

export function blankCanvasChatMessage(identity: Pick<ChatMessage, "id" | "campaignId" | "sceneId" | "userId">, input: DemoChatInput): ChatMessage {
  const timestamp = new Date().toISOString();
  return { ...identity, ...input, createdAt: timestamp, updatedAt: timestamp };
}

export function blankCanvasPost(
  demo: { sceneId?: string; nextId(prefix: string): string }, userId: string, action: OutboundAction, label: string, replyToMessageId?: string,
) {
  const { campaignId, visibility } = action.data;
  const inline = action.kind === "chat" && action.data.inlineRoll ? parseInlineRoll(action.data.body) : undefined;
  const formula = action.kind === "roll" ? action.data.formula : inline?.formula;
  const roll = formula !== undefined
    ? blankCanvasTableRoll({ campaignId, userId, id: demo.nextId("roll_demo") }, formula, visibility, inline ? "Inline roll" : label)
    : undefined;
  const text: DemoChatInput = action.kind === "chat"
    ? { type: action.data.type, body: action.data.body, visibility, recipientUserIds: action.data.recipientUserIds, replyToMessageId: action.data.replyToMessageId }
    : { type: "roll", body: action.data.formula, visibility, recipientUserIds: [], replyToMessageId };
  const message = blankCanvasChatMessage({ campaignId, userId, sceneId: demo.sceneId, id: demo.nextId("chat_demo") }, {
    ...text, ...(roll && { rollId: roll.id }), ...(inline && roll && renderInlineRoll(inline, roll.total)),
  });
  return { message, roll };
}

const blankCanvasDemoPermissions = permissionsForRole("gm");

export function editBlankCanvasPin(current: Scene, base: Scene, command: SceneMapPin | { remove: string }): Scene {
  if (current.campaignId !== blankCanvasDemoCampaignId || current.id !== base.id || current.updatedAt !== base.updatedAt) {
    throw new Error("The scene changed while you edited the pin.");
  }
  const pins = current.mapPins ?? [];
  let mapPins: SceneMapPin[];
  if ("remove" in command) {
    mapPins = pins.filter((pin) => pin.id !== command.remove);
  } else {
    if (!(command.x >= 0 && command.x <= current.width && command.y >= 0 && command.y <= current.height)) {
      throw new Error("Place the pin inside the scene.");
    }
    mapPins = pins.some((pin) => pin.id === command.id)
      ? pins.map((pin) => pin.id === command.id ? command : pin)
      : [...pins, command];
    if (mapPins.length > 500) throw new Error("This scene already has 500 map pins.");
  }
  return { ...current, mapPins, updatedAt: new Date().toISOString() };
}

export function createBlankCanvasDemoAsset(input: {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  folder?: string;
  tags?: string[];
  timestamp?: string;
}): MapAsset {
  const timestamp = input.timestamp ?? new Date().toISOString();
  return {
    id: input.id,
    campaignId: blankCanvasDemoCampaignId,
    name: input.name,
    url: input.url,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    folder: input.folder,
    tags: input.tags,
    lifecycle: { status: "active", updatedAt: timestamp, updatedByUserId: blankCanvasDemoUserId },
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function createBlankCanvasDemoSnapshot(timestamp = new Date().toISOString()): Snapshot {
  const workspace: Snapshot["organizations"][number] = {
    id: blankCanvasDemoOrganizationId,
    name: "Blank Canvas Demo",
    ownerUserId: blankCanvasDemoUserId,
    defaultSystemId: blankCanvasDemoSystemId,
    defaultCampaignVisibility: "private",
    defaultPermissionTemplate: "standard",
    defaultInviteRole: "player",
    defaultSceneName: "Blank Canvas",
    defaultSceneFolder: "Demo",
    defaultSceneWidth: 1200,
    defaultSceneHeight: 800,
    defaultSceneGridSize: 50,
    onboardingTitle: "",
    onboardingBody: "",
    role: "owner",
    memberCount: 1,
    campaignCount: 1,
    createdAt: timestamp,
    updatedAt: timestamp
  };

  return {
    session: {
      user: {
        id: blankCanvasDemoUserId,
        displayName: "Demo GM",
        email: "demo@example.test",
        createdAt: timestamp,
        updatedAt: timestamp
      },
      session: {
        id: "sess_blank_canvas_demo",
        userId: blankCanvasDemoUserId,
        activeOrganizationId: blankCanvasDemoOrganizationId,
        expiresAt: timestamp,
        lastSeenAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp
      },
      memberships: [
        {
          id: "mem_blank_canvas_demo",
          campaignId: blankCanvasDemoCampaignId,
          userId: blankCanvasDemoUserId,
          role: "gm",
          createdAt: timestamp,
          updatedAt: timestamp
        }
      ],
      organization: workspace,
      organizations: [workspace]
    },
    workspaceDefaults: workspace,
    organizations: [workspace],
    organizationMembers: [
      {
        id: "orgmem_blank_canvas_demo",
        organizationId: blankCanvasDemoOrganizationId,
        userId: blankCanvasDemoUserId,
        role: "owner",
        user: {
          id: blankCanvasDemoUserId,
          displayName: "Demo GM",
          email: "demo@example.test"
        },
        createdAt: timestamp,
        updatedAt: timestamp
      }
    ],
    organizationInvites: [],
    campaigns: [
      {
        id: blankCanvasDemoCampaignId,
        organizationId: blankCanvasDemoOrganizationId,
        ownerUserId: blankCanvasDemoUserId,
        name: "Blank Canvas Demo",
        description: "A local-only tabletop workspace for trying the engine.",
        defaultSystemId: blankCanvasDemoSystemId,
        visibility: "private",
        createdAt: timestamp,
        updatedAt: timestamp
      }
    ],
    members: [
      {
        id: "mem_blank_canvas_demo",
        campaignId: blankCanvasDemoCampaignId,
        userId: blankCanvasDemoUserId,
        role: "gm",
        user: {
          id: blankCanvasDemoUserId,
          displayName: "Demo GM",
          email: "demo@example.test"
        },
        active: true,
        permissions: blankCanvasDemoPermissions,
        createdAt: timestamp,
        updatedAt: timestamp
      }
    ],
    presences: [],
    eventSequence: 0,
    realtimeRecovery: "refetch_snapshot_on_gap",
    worldRecords: [],
    worldRelations: [],
    scenes: [
      {
        id: blankCanvasDemoSceneId,
        campaignId: blankCanvasDemoCampaignId,
        name: "Blank Canvas",
        width: 1200,
        height: 800,
        gridType: "square",
        gridSize: 50,
        folder: "Demo",
        active: true,
        sortOrder: 1,
        fog: [],
        walls: [],
        lights: [],
        annotations: [],
        metadata: {},
        createdAt: timestamp,
        updatedAt: timestamp
      }
    ],
    fogPresets: [],
    assets: [],
    tokens: [],
    actors: [],
    calculationOverrides: [],
    items: [],
    vision: {
      sceneId: blankCanvasDemoSceneId,
      userId: blankCanvasDemoUserId,
      fogActive: false,
      polygons: []
    },
    journals: [],
    chat: [],
    rolls: [],
    diceMacros: [],
    audioTracks: [],
    encounters: [],
    combats: [],
    combatAudit: [],
    proposals: [],
    contentImports: [],
    memory: [],
    aiThreads: [],
    aiUsage: {
      campaignId: blankCanvasDemoCampaignId,
      threadCount: 0,
      completedThreadCount: 0,
      failedThreadCount: 0,
      runningThreadCount: 0,
      retryAttempts: 0,
      eventCount: 0,
      toolCallCount: 0,
      durationMs: 0,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0
      },
      providers: []
    },
    aiToolCalls: [],
    plugins: [],
    systems: [],
    characterTemplates: []
  };
}
