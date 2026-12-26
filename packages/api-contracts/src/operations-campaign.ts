import {
  arrayOf, dateTimeSchema, errorResponse, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse, type OpenApiOperation,
  requiredInviteKeyParameter, requiredWebhookIdempotencyKeyParameter, schemaRef, stringSchema,
} from "./openapi-helpers.js";

export const campaignOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/campaigns": {
    responses: {
      "200": jsonResponse(
        "Campaigns visible to the caller",
        arrayOf(schemaRef("Campaign")),
      ),
    },
  },
  "POST /api/v1/campaigns": {
    requestBody: jsonRequestBody(schemaRef("CampaignCreateRequest")),
    responses: {
      "200": jsonResponse("Created campaign", schemaRef("Campaign")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}": {
    responses: {
      "200": jsonResponse("Requested campaign", schemaRef("Campaign")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CampaignPatchRequest")),
    responses: {
      "200": jsonResponse("Updated campaign", schemaRef("Campaign")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}": {
    responses: {
      "200": jsonResponse("Deleted campaign snapshot", schemaRef("Campaign")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/archive": {
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedUpdatedAt"],
      properties: { reason: { type: "string", maxLength: 500 }, expectedUpdatedAt: dateTimeSchema },
    }),
    responses: {
      "200": jsonResponse(
        "Archived campaign with lifecycle metadata",
        schemaRef("Campaign"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/restore": {
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedUpdatedAt"],
      properties: { reason: { type: "string", maxLength: 500 }, expectedUpdatedAt: dateTimeSchema },
    }),
    responses: {
      "200": jsonResponse(
        "Restored campaign with lifecycle metadata",
        schemaRef("Campaign"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/members": {
    responses: {
      "200": jsonResponse(
        "Campaign members with public user and permission details",
        arrayOf(schemaRef("CampaignMember")),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/presence": {
    responses: {
      "200": jsonResponse("Ephemeral campaign presence", {
        type: "object",
        additionalProperties: false,
        required: ["campaignId", "generatedAt", "presences"],
        properties: {
          campaignId: stringSchema,
          generatedAt: dateTimeSchema,
          presences: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["campaignId", "userId", "displayName", "role", "connectionCount", "connectedAt", "lastSeenAt", "activeSceneIds"],
              properties: {
                campaignId: stringSchema,
                userId: stringSchema,
                displayName: stringSchema,
                role: stringSchema,
                connectionCount: { type: "integer", minimum: 1 },
                connectedAt: dateTimeSchema,
                lastSeenAt: dateTimeSchema,
                activeSceneIds: arrayOf(stringSchema)
              }
            }
          }
        }
      })
    }
  },
  "PATCH /api/v1/campaigns/{campaignId}/members/{memberId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["role", "expectedUpdatedAt"],
      properties: {
        role: {
          type: "string",
          enum: ["gm", "assistant_gm", "player", "observer"],
        },
        expectedUpdatedAt: dateTimeSchema,
      },
    }),
    responses: {
      "200": jsonResponse(
        "Updated campaign member",
        schemaRef("CampaignMember"),
      ),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/members/{memberId}": {
    parameters: [
      { ...idempotencyKeyParameter, required: true },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema, description: "Exact campaign-member revision reviewed by the caller." },
    ],
    responses: {
      "200": jsonResponse(
        "Removed campaign member",
        schemaRef("CampaignMember"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ownership-transfer": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying the same ownership transfer.",
      },
    ],
    requestBody: jsonRequestBody(
      schemaRef("CampaignOwnershipTransferRequest"),
    ),
    responses: {
      "200": jsonResponse(
        "Transferred campaign ownership and demoted the previous owner to GM",
        schemaRef("CampaignOwnershipTransferResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/duplicate": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CampaignDuplicateRequest")),
    responses: {
      "201": jsonResponse("Atomically duplicated campaign content and embedded asset objects", schemaRef("CampaignDuplicateResponse")),
      "409": jsonResponse("Source campaign revision conflict", schemaRef("ErrorResponse")),
      "413": jsonResponse("Campaign assets exceed the configured duplication limit", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/character-claims": {
    responses: { "200": jsonResponse("Eligible character choices for the current member", arrayOf(schemaRef("CharacterClaimOption"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/actors/{actorId}/claim-offer": {
    parameters: [idempotencyKeyParameter],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["offered", "expectedUpdatedAt"], properties: { offered: { type: "boolean" }, expectedUpdatedAt: dateTimeSchema } }),
    responses: { "200": jsonResponse("Updated player character offer", schemaRef("CharacterClaimOption")), "409": jsonResponse("Character changed or is ineligible", schemaRef("ErrorResponse")) },
  },
  "POST /api/v1/campaigns/{campaignId}/actors/{actorId}/claim": {
    parameters: [idempotencyKeyParameter],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["expectedUpdatedAt"], properties: { expectedUpdatedAt: dateTimeSchema } }),
    responses: { "200": jsonResponse("Claimed character and live token", schemaRef("CharacterClaimResult")), "409": jsonResponse("Character changed or is unavailable", schemaRef("ErrorResponse")) },
  },
  "GET /api/v1/campaigns/{campaignId}/party-roll-requests/choices": {
    responses: { "200": jsonResponse("Player characters and available sheet checks", arrayOf(schemaRef("PartyRollChoice"))) },
  },
  "GET /api/v1/notifications/push": {
    responses: { "200": jsonResponse("The sender key for a browser subscription, and how many devices this account uses", schemaRef("PushSettings")) },
  },
  "POST /api/v1/notifications/push": {
    requestBody: jsonRequestBody(schemaRef("PushSubscribeRequest")),
    responses: {
      "200": jsonResponse("This browser receives the chosen notifications until its account signs out", schemaRef("PushDevice")),
      "400": jsonResponse("Unsupported notification service or key", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/notifications/push/{subscriptionId}": {
    responses: { "200": jsonResponse("Notifications are off for the device", { type: "object", required: ["id"], properties: { id: idSchema } }) },
  },
  "POST /api/v1/notifications/push/{subscriptionId}/test": {
    responses: {
      "200": jsonResponse("The browser's notification service accepted a test", schemaRef("PushDevice")),
      "409": jsonResponse("The notification service did not accept it", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dice-fairness": {
    responses: { "200": jsonResponse("GM-only record of repeated reviews, rerolls and manual results", schemaRef("DiceFairnessReport")) },
  },
  "POST /api/v1/campaigns/{campaignId}/dice-fairness/{reviewId}/release": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["expectedUpdatedAt"], properties: { expectedUpdatedAt: dateTimeSchema } }),
    responses: {
      "200": jsonResponse("The character rolls new dice at the next review", schemaRef("DiceReview")),
      "409": jsonResponse("Dice were used or reviewed again", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/tokens/{tokenId}/detection": {
    responses: { "200": jsonResponse("Private Hide and Search checks with GM-only comparisons", schemaRef("DetectionReview")) },
  },
  "POST /api/v1/campaigns/{campaignId}/tokens/{tokenId}/detection": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DetectionCommand")),
    responses: {
      "200": jsonResponse("Check recorded. Read the current private review.", { type: "object", required: ["updated"], properties: { updated: { type: "boolean" } } }),
      "409": jsonResponse("Check or source changed", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/party-rest": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("PartyRestCommand")),
    responses: {
      "200": jsonResponse("Rest updated. Read the current private campaign snapshot.", { type: "object", required: ["updated"], properties: { updated: { type: "boolean" } } }),
      "409": jsonResponse("Rest, permission or character changed", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/table-rules": {
    responses: { "200": jsonResponse("GM rule previews, pending decisions and recent outcomes", schemaRef("TableRules")) },
  },
  "POST /api/v1/campaigns/{campaignId}/table-rules": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("TableRuleCommand")),
    responses: {
      "200": jsonResponse("Updated GM rules, including current previews on replay", schemaRef("TableRules")),
      "403": jsonResponse("Campaign management or effect permission required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Stale rule, changed source or reused key", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/table-tools": {
    responses: { "200": jsonResponse("Live table tools filtered for this seat", schemaRef("TableTools")) },
  },
  "POST /api/v1/campaigns/{campaignId}/table-tools": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("TableToolsCommand")),
    responses: {
      "200": jsonResponse("Current table tools for this seat, including on replay", schemaRef("TableTools")),
      "403": jsonResponse("Action unavailable to this seat", schemaRef("ErrorResponse")),
      "409": jsonResponse("Stale revision, unavailable action or reused key", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/combat-zones": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CombatZoneCommand")),
    responses: {
      "200": jsonResponse("GM receipt for an active combat area or its consequences.", schemaRef("CombatZoneReceipt")),
      "403": jsonResponse("GM review required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Map, combat, sheets or zone changed. Check the latest review.", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/area-spells": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AreaSpellCommand")),
    responses: {
      "200": jsonResponse("Area spell receipt. The campaign snapshot contains only this seat's pending actions.", schemaRef("AreaSpellReceipt")),
      "403": jsonResponse("Action unavailable to this seat", schemaRef("ErrorResponse")),
      "409": jsonResponse("Spell, map, combat, sheet or seat changed. Review the aim again.", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/opportunity-attacks": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("OpportunityCommand")),
    responses: {
      "200": jsonResponse("Opportunity review receipt. Moving the piece is always a separate command.", schemaRef("OpportunityReceipt")),
      "403": jsonResponse("Action unavailable to this seat", schemaRef("ErrorResponse")),
      "409": jsonResponse("Turn, route or review changed. Check the latest campaign snapshot.", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/party-roll-requests": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody({ oneOf: [schemaRef("PartyRollCreate"), schemaRef("PartyRollClose")] }),
    responses: {
      "200": jsonResponse("Closed or replayed party roll request ID", schemaRef("PartyRollReceipt")),
      "201": jsonResponse("Created or replayed party roll request ID", schemaRef("PartyRollReceipt")),
      "409": jsonResponse("Stale request or recipient, closed check or reused key", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/party-roll-requests/{requestId}/actors/{actorId}/roll": {
    responses: {
      "200": jsonResponse("Recorded roll ID, including on retry", schemaRef("PartyRollReceipt")),
      "409": jsonResponse("This request is closed or unavailable on the current sheet", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/character-plans": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CharacterPlanCommand")),
    responses: {
      "200": jsonResponse("Plan updated. Read the current private campaign snapshot.", { type: "object", required: ["updated"], properties: { updated: { type: "boolean" } } }),
      "400": jsonResponse("Invalid choices or feedback", schemaRef("ErrorResponse")),
      "403": jsonResponse("Plan unavailable to this seat", schemaRef("ErrorResponse")),
      "409": jsonResponse("Plan or sender changed", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/character-transfers": {
    responses: { "200": jsonResponse("Visible pending and resolved character transfers", arrayOf(schemaRef("CharacterTransfer"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/actors/{actorId}/transfers": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CharacterTransferCreateRequest")),
    responses: {
      "201": jsonResponse("Created a recipient-confirmed character transfer request", schemaRef("CharacterTransferCreateResponse")),
      "409": jsonResponse("Actor revision or pending-transfer conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/character-transfers/{transferId}/accept": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CharacterTransferResolutionRequest")),
    responses: {
      "200": jsonResponse("Accepted character transfer and changed actor ownership", schemaRef("CharacterTransferResolutionResponse")),
      "409": jsonResponse("Actor revision or transfer status conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/character-transfers/{transferId}/decline": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CharacterTransferResolutionRequest")),
    responses: {
      "200": jsonResponse("Declined character transfer", schemaRef("CharacterTransferResolutionResponse")),
      "409": jsonResponse("Transfer revision or status conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/character-transfers/{transferId}/cancel": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CharacterTransferResolutionRequest")),
    responses: {
      "200": jsonResponse("Cancelled a pending character transfer", schemaRef("CharacterTransferResolutionResponse")),
      "409": jsonResponse("Transfer revision or status conflict", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/webhooks": {
    summary: "List outbound campaign webhooks",
    description:
      "Lists public webhook configuration and the supported bounded metadata event types. Requires campaign.update and never returns a signing secret.",
    responses: {
      "200": jsonResponse(
        "Public webhook configurations and supported event types",
        schemaRef("CampaignWebhookListResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/webhooks": {
    summary: "Create an outbound campaign webhook",
    description:
      "Creates one campaign webhook after human confirmation. The plaintext signing secret is returned once on the fresh 201 response; an idempotent replay reports that the secret was already shown.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Idempotent replay; the one-time secret is not returned again",
        schemaRef("CampaignWebhookCreateResponse"),
      ),
      "201": jsonResponse(
        "Created webhook with one-time plaintext signing secret",
        schemaRef("CampaignWebhookCreateResponse"),
      ),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/webhooks/{webhookId}": {
    summary: "Update an outbound campaign webhook",
    description:
      "Updates explicit webhook fields with the exact public webhook revision. The server revalidates the outbound target before saving.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookUpdateRequest")),
    responses: {
      "200": jsonResponse("Updated public webhook configuration", schemaRef("CampaignWebhook")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/webhooks/{webhookId}": {
    summary: "Delete an outbound campaign webhook",
    description:
      "Deletes a webhook after an exact-revision, human-confirmed request. Existing metadata-only delivery ledger rows remain available only according to server retention policy.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookMutationRequest")),
    responses: {
      "200": jsonResponse("Deleted webhook confirmation", schemaRef("CampaignWebhookDeleteResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/webhooks/{webhookId}/disable": {
    summary: "Disable an outbound campaign webhook",
    description:
      "Stops future delivery attempts with an exact-revision, replay-safe mutation.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookMutationRequest")),
    responses: {
      "200": jsonResponse("Disabled public webhook configuration", schemaRef("CampaignWebhook")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/webhooks/{webhookId}/rotate-secret": {
    summary: "Rotate an outbound campaign webhook secret",
    description:
      "Immediately invalidates the previous secret. A fresh response returns the replacement once; an idempotent replay reports that it was already shown and never re-exposes it.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookMutationRequest")),
    responses: {
      "200": jsonResponse(
        "Rotated webhook or safe replay result",
        schemaRef("CampaignWebhookRotateSecretResponse"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/webhooks/{webhookId}/deliveries": {
    summary: "List outbound webhook delivery metadata",
    description:
      "Returns a bounded newest-first ledger with status and transport metadata only. It excludes request/response bodies, headers, and secrets.",
    parameters: [
      {
        name: "limit",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Metadata-only outbound delivery ledger",
        arrayOf(schemaRef("CampaignWebhookDelivery")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/webhooks/{webhookId}/test": {
    summary: "Queue a test webhook delivery",
    description:
      "Queues a signed metadata-only webhook.test envelope after exact-revision, human confirmation.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookMutationRequest")),
    responses: {
      "202": jsonResponse("Queued test delivery metadata", schemaRef("CampaignWebhookDelivery")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/webhooks/{webhookId}/deliveries/{deliveryId}/retry": {
    summary: "Retry one failed webhook delivery",
    description:
      "Queues a new delivery linked to one failed ledger row. Delivered or queued rows cannot be retried.",
    parameters: [requiredWebhookIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignWebhookMutationRequest")),
    responses: {
      "202": jsonResponse("Queued retry delivery metadata", schemaRef("CampaignWebhookDelivery")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/sessions": {
    responses: {
      "200": jsonResponse(
        "Campaign session-preparation records",
        arrayOf(schemaRef("CampaignSession")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/sessions": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CampaignSessionWriteRequest")),
    responses: {
      "200": jsonResponse(
        "Created campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/search": {
    parameters: [
      { name: "q", in: "query", required: true, schema: stringSchema },
      { name: "types", in: "query", required: false, schema: stringSchema },
      { name: "worldId", in: "query", required: false, schema: idSchema },
      {
        name: "limit",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 100 },
      },
      {
        name: "offset",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 0, maximum: 10000 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Permission-filtered campaign search results",
        arrayOf(schemaRef("CampaignSearchResult")),
      ),
    },
  },
  "GET /api/v1/campaign-sessions/{sessionId}": {
    responses: {
      "200": jsonResponse(
        "Requested campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "PATCH /api/v1/campaign-sessions/{sessionId}": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("CampaignSessionMutationRequest")),
    responses: {
      "200": jsonResponse(
        "Updated campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "DELETE /api/v1/campaign-sessions/{sessionId}": {
    parameters: [
      { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" } },
    ],
    responses: {
      "200": jsonResponse(
        "Deleted planned campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "POST /api/v1/campaign-sessions/{sessionId}/start": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedUpdatedAt"],
      properties: { activateSceneId: idSchema, expectedUpdatedAt: { type: "string", format: "date-time" } },
    }),
    responses: {
      "200": jsonResponse(
        "Started campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "POST /api/v1/campaign-sessions/{sessionId}/complete": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedUpdatedAt"],
      properties: { notes: stringSchema, expectedUpdatedAt: { type: "string", format: "date-time" } },
    }),
    responses: {
      "200": jsonResponse(
        "Completed campaign session",
        schemaRef("CampaignSession"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/invites": {
    responses: {
      "200": jsonResponse(
        "Campaign invite metadata without one-time token hashes",
        arrayOf(schemaRef("CampaignInvite")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/invites": {
    parameters: [requiredInviteKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignInviteCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Created invite metadata plus the one-time plaintext token",
        schemaRef("CampaignInviteCreateResponse"),
      ),
    },
  },
  "POST /api/v1/invites/accept": {
    parameters: [requiredInviteKeyParameter],
    requestBody: jsonRequestBody(schemaRef("InviteAcceptRequest")),
    responses: {
      "200": jsonResponse(
        "Accepted invite and created an authenticated session for the campaign member",
        schemaRef("InviteAcceptResponse"),
      ),
    },
  },
  "GET /api/v1/invites/preview": {
    parameters: [{ name: "token", in: "query", required: true, schema: { type: "string", minLength: 1 } }],
    responses: {
      "200": jsonResponse("Public invite and campaign preview with the exact invite revision", schemaRef("InvitePreviewResponse")),
      "401": errorResponse("Invite token is invalid"),
    },
  },
  "POST /api/v1/invites/{inviteId}/revoke": {
    responses: {
      "200": jsonResponse(
        "Revoked invite metadata without the token hash",
        schemaRef("CampaignInvite"),
      ),
    },
  }
};
