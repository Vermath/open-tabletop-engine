/** Building blocks for the OpenAPI schemas and operations. */
import { apiContractPolicy } from "./contract-policy.js";
import type { HttpMethod } from "./endpoints.js";

export type OpenApiParameter = {
  name: string;
  in: "header" | "path" | "query";
  required?: boolean;
  description?: string;
  schema: Record<string, unknown>;
};

type OpenApiResponse = {
  description: string;
  headers?: Record<string, unknown>;
  content?: Record<string, unknown>;
};

type OpenApiRequestBody = {
  required?: boolean;
  description?: string;
  content: Record<string, unknown>;
};

export type OpenApiOperation = {
  operationId: string;
  summary: string;
  description: string;
  security?: Array<Record<string, string[]>>;
  parameters?: OpenApiParameter[];
  requestBody?: OpenApiRequestBody;
  responses: Record<string, OpenApiResponse>;
};

export type OpenApiPathItem = Partial<Record<Lowercase<HttpMethod>, OpenApiOperation>>;

const errorContent = {
  "application/json": {
    schema: {
      $ref: "#/components/schemas/ErrorResponse",
    },
  },
};

export const idempotencyKeyParameter: OpenApiParameter = {
  name: apiContractPolicy.idempotency.header,
  in: "header",
  required: false,
  description:
    "Stable client-generated key for retrying one logical mutation without duplicating side effects once route-level replay storage is enabled.",
  schema: {
    type: "string",
    minLength: 8,
    maxLength: 160,
  },
};

export const requiredInviteKeyParameter: OpenApiParameter = {
  name: apiContractPolicy.idempotency.header,
  in: "header",
  required: true,
  description: "Provide a unique key for each invite operation. The server never replays responses containing invite or session tokens.",
  schema: { type: "string", minLength: 1 },
};

export const creationParameters: OpenApiParameter[] = [
  { ...idempotencyKeyParameter, required: true },
  {
    name: "X-OTTE-Replay-Only",
    in: "header",
    required: false,
    description: "Use 1 with the original creation body and Idempotency-Key to check an unconfirmed save. Returns the current authorized record or a conflict. Never creates a new record.",
    schema: { type: "string", enum: ["1"] },
  },
];

export const requiredWebhookIdempotencyKeyParameter: OpenApiParameter = {
  ...idempotencyKeyParameter,
  required: true,
  description:
    "Stable opaque key reused only when retrying the same human-confirmed webhook mutation.",
};

export const requiredOperatorIdempotencyKeyParameter: OpenApiParameter = {
  ...idempotencyKeyParameter,
  required: true,
  description:
    "Stable caller-generated retry identity for one logical privileged operator mutation.",
};

export const paginationParameters: OpenApiParameter[] = [
  {
    name: apiContractPolicy.pagination.limitParameter,
    in: "query",
    required: false,
    description: `Maximum records to return. Defaults to ${apiContractPolicy.pagination.defaultLimit}; production list routes should not exceed ${apiContractPolicy.pagination.maxLimit}.`,
    schema: {
      type: "integer",
      minimum: 1,
      maximum: apiContractPolicy.pagination.maxLimit,
    },
  },
  {
    name: apiContractPolicy.pagination.cursorParameter,
    in: "query",
    required: false,
    description: "Opaque cursor returned by a previous list response.",
    schema: {
      type: "string",
    },
  },
  {
    name: apiContractPolicy.pagination.offsetParameter,
    in: "query",
    required: false,
    description:
      "Zero-based result offset for list routes that support offset pagination. Do not combine with cursor.",
    schema: {
      type: "integer",
      minimum: 0,
    },
  },
];

export function errorResponse(description: string): OpenApiResponse {
  return {
    description,
    content: errorContent,
  };
}

export const schemaRef = (name: string) => ({
  $ref: `#/components/schemas/${name}`,
});

export const arrayOf = (items: Record<string, unknown>) => ({
  type: "array",
  items,
});

export const paginatedObjectOf = (items: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: ["items", "pagination"],
  properties: {
    items: arrayOf(items),
    pagination: schemaRef("PaginationMeta"),
  },
});

function jsonContent(schema: Record<string, unknown>): Record<string, unknown> {
  return {
    "application/json": {
      schema,
    },
  };
}

export function jsonResponse(
  description: string,
  schema: Record<string, unknown>,
): OpenApiResponse {
  return {
    description,
    content: jsonContent(schema),
  };
}

export function scimCompatibleErrorResponse(description: string): OpenApiResponse {
  return jsonResponse(description, {
    oneOf: [schemaRef("ScimError"), schemaRef("ErrorResponse")],
  });
}

export const unsupportedSystemCapabilityResponse = jsonResponse(
  "The requested rules-system runtime does not implement this capability",
  schemaRef("UnsupportedSystemCapabilityResponse"),
);

export function textResponse(description: string): OpenApiResponse {
  return {
    description,
    content: {
      "text/plain": {
        schema: { type: "string" },
      },
    },
  };
}

export function jsonRequestBody(
  schema: Record<string, unknown>,
  description?: string,
): OpenApiRequestBody {
  return {
    required: true,
    ...(description ? { description } : {}),
    content: jsonContent(schema),
  };
}

export function optionalJsonRequestBody(
  schema: Record<string, unknown>,
  description?: string,
): OpenApiRequestBody {
  return {
    required: false,
    ...(description ? { description } : {}),
    content: jsonContent(schema),
  };
}

export function binaryRequestBody(
  contentType: string,
  description: string,
): OpenApiRequestBody {
  return {
    required: true,
    description,
    content: {
      [contentType]: {
        schema: {
          type: "string",
          format: "binary",
        },
      },
    },
  };
}

export const stringSchema = {
  type: "string",
};

// The limit applies after trimming and counts UTF-16 code units, unlike JSON Schema maxLength.
export const tokenNotesInputSchema = {
  type: "string",
  description: "Token notes are trimmed before saving. The limit is 2000 UTF-16 code units after trimming. Send an empty string to clear notes.",
};

export const nullableStringSchema = {
  anyOf: [stringSchema, { type: "null" }],
};

export const dateTimeSchema = {
  type: "string",
  format: "date-time",
};

export const visionBudgetErrorSchema = {
  type: "object", additionalProperties: false, required: ["error", "message"],
  properties: { error: { type: "string", enum: ["scene_vision_budget_exceeded"] }, message: stringSchema },
};

export const operatorTargetSetHashSchema = {
  type: "string",
  pattern: "^sha256:[a-f0-9]{64}$",
};

export const scimStrongEtagSchema = {
  type: "string",
  pattern: '^"scim-sha256-[a-f0-9]{64}"$',
};

export const requiredScimIdempotencyKeyParameter: OpenApiParameter = {
  ...idempotencyKeyParameter,
  required: true,
  description: "Stable credential-scoped retry identity for one logical SCIM mutation.",
};

export const scimRetryParameter: OpenApiParameter = {
  ...requiredScimIdempotencyKeyParameter,
  required: false,
};

export const scimIfMatchParameter: OpenApiParameter = {
  name: "If-Match",
  in: "header",
  required: false,
  description: "The single strong ETag returned by the latest read of this exact SCIM resource.",
  schema: scimStrongEtagSchema,
};

const scimEtagResponseHeaders = {
  ETag: {
    description: "Deterministic strong validator, identical to the resource meta.version value.",
    schema: scimStrongEtagSchema,
  },
};

export function scimVersionedJsonResponse(description: string, schema: Record<string, unknown>): OpenApiResponse {
  return { ...jsonResponse(description, schema), headers: scimEtagResponseHeaders };
}

export const scimPreconditionResponses = {
  "412": scimCompatibleErrorResponse("The supplied strong SCIM validator is stale"),
};

export const chatMessageBodySchema = {
  type: "string",
  minLength: 1,
  maxLength: apiContractPolicy.chat.messageBodyMaxLength,
  pattern: "\\S",
};

export const idSchema = {
  type: "string",
  minLength: 1,
};

export const levelOneOption = (automation: "automatic" | "manual") => ({
  type: "object",
  additionalProperties: false,
  required: ["id", "name", "summary", "automation", "source", "sourcePage", "sourcePdfPage"],
  properties: {
    id: idSchema,
    name: stringSchema,
    summary: stringSchema,
    automation: { type: "string", enum: [automation] },
    source: stringSchema,
    sourcePage: { type: "integer", minimum: 1 },
    sourcePdfPage: { type: "integer", minimum: 0 },
  },
});

export const campaignRoleSchema = {
  type: "string",
  enum: ["owner", "gm", "assistant_gm", "player", "observer", "plugin", "ai_assistant"],
};

export const expectedTableSeatSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "role", "createdAt"],
  properties: { id: idSchema, role: campaignRoleSchema, createdAt: dateTimeSchema },
  description: "Submit with expectedUserId. The original campaign membership, role and creation time must still match, including on retry.",
};

export const macroInviteSchema = {
  type: "object",
  additionalProperties: false,
  required: ["macroId", "expectedMacroUpdatedAt"],
  properties: { macroId: idSchema, expectedMacroUpdatedAt: dateTimeSchema },
  description: "Invite the table to review a specific public campaign macro. Requires a plain public message, expectedUserId, campaign.update, dice.roll, chat.read and chat.write. No roll is made.",
};

const timestampProperties = {
  createdAt: {
    type: "string",
    format: "date-time",
  },
  updatedAt: {
    type: "string",
    format: "date-time",
  },
};

export const idTimestampProperties = {
  id: idSchema,
  ...timestampProperties,
};

export const looseObjectSchema = {
  type: "object",
  additionalProperties: true,
};

export const organizationWorkspaceRequired = [
  "id",
  "name",
  "ownerUserId",
  "defaultSystemId",
  "defaultCampaignVisibility",
  "defaultPermissionTemplate",
  "defaultInviteRole",
  "defaultSceneName",
  "defaultSceneFolder",
  "defaultSceneWidth",
  "defaultSceneHeight",
  "defaultSceneGridSize",
  "onboardingTitle",
  "onboardingBody",
  "createdAt",
  "updatedAt",
];

export const organizationWorkspaceProperties = {
  ...idTimestampProperties,
  name: stringSchema,
  ownerUserId: idSchema,
  defaultSystemId: idSchema,
  defaultCampaignVisibility: {
    type: "string",
    enum: ["private", "invite_only", "public"],
  },
  defaultPermissionTemplate: {
    type: "string",
    enum: ["standard", "player_authoring", "ai_assisted", "assistant_ops"],
  },
  defaultInviteRole: {
    type: "string",
    enum: ["gm", "assistant_gm", "player", "observer"],
  },
  defaultSceneName: stringSchema,
  defaultSceneFolder: stringSchema,
  defaultSceneWidth: { type: "integer", minimum: 1 },
  defaultSceneHeight: { type: "integer", minimum: 1 },
  defaultSceneGridSize: { type: "integer", minimum: 1 },
  onboardingTitle: stringSchema,
  onboardingBody: stringSchema,
};

export const positiveLimitSchema = {
  anyOf: [
    { type: "integer", minimum: 1, maximum: 500 },
    { type: "string", minLength: 1 },
  ],
};

export const systemCapabilityValues = [
  "data-model",
  "actor-sheet",
  "quick-rolls",
  "actions",
  "conditions",
  "advancement",
  "rest",
  "compendium",
  "character-templates",
  "character-import",
  "character-origins",
  "encounter-builder",
  "monster-builder",
] as const;

/**
 * Stable outbound event names accepted by the campaign webhook API. Sensitive,
 * unbounded user-authored surfaces such as chat, dice, AI, and imported content
 * are intentionally absent from the v1 webhook contract.
 */
export const campaignWebhookEventTypeValues = [
  "campaign.updated",
  "campaign.session.created",
  "campaign.session.updated",
  "campaign.session.started",
  "campaign.session.completed",
  "campaign.session.deleted",
  "world.created",
  "world.updated",
  "world.deleted",
  "scene.created",
  "scene.updated",
  "scene.deleted",
  "scene.activated",
  "scene.levels.changed",
  "token.created",
  "token.updated",
  "token.moved",
  "token.deleted",
  "actor.created",
  "actor.updated",
  "actor.deleted",
  "item.created",
  "item.updated",
  "item.deleted",
  "journal.created",
  "journal.updated",
  "journal.deleted",
  "handout.created",
  "handout.updated",
  "handout.deleted",
  "asset.created",
  "asset.updated",
  "asset.deleted",
  "audio.updated",
  "audio.deleted",
  "combat.started",
  "combat.roundAdvanced",
  "combat.turnChanged",
  "combat.ended",
  "encounter.created",
  "encounter.updated",
  "encounter.deleted",
  "proposal.created",
  "proposal.updated",
  "proposal.approved",
  "proposal.rejected",
  "proposal.applied",
  "proposal.reverted",
] as const;

export const campaignWebhookEnvelopeEventTypeValues = [
  ...campaignWebhookEventTypeValues,
  "webhook.test",
] as const;

export const annotationSelection = {
  annotationIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: idSchema },
  expectedUpdatedAt: dateTimeSchema,
};

export const worldSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "campaignId", "name", "description", "createdAt", "updatedAt"],
  properties: {
    ...idTimestampProperties,
    campaignId: idSchema,
    name: stringSchema,
    description: stringSchema,
  },
};

export function sessionCookieResponseHeaders(
  transport: "cookie-pending-revocation" | "cookie",
): Record<string, unknown> {
  return {
    "Set-Cookie": {
      description:
        "HttpOnly session cookie. Hosted production uses the Secure __Host-otte_session name; loopback development may use otte_session.",
      schema: { type: "string" },
    },
    "X-OTTE-Session-Transport": {
      description: "Non-secret browser session transport state.",
      schema: { type: "string", enum: [transport] },
    },
    "Cache-Control": {
      schema: { type: "string", enum: ["no-store"] },
    },
  };
}
