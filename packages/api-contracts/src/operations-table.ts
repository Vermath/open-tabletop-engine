import {
  arrayOf, creationParameters, dateTimeSchema, errorResponse, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse,
  type OpenApiOperation, schemaRef, stringSchema,
} from "./openapi-helpers.js";

export const tableOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/chat/messages": {
    parameters: [
      {
        name: "campaignId",
        in: "query",
        required: false,
        description:
          "Restrict messages to one campaign before visibility filtering.",
        schema: idSchema,
      },
    ],
    responses: {
      "200": jsonResponse("Chat messages visible to the caller", {
        oneOf: [
          arrayOf(schemaRef("ChatMessage")),
          schemaRef("ChatMessagePage"),
        ],
      }),
    },
  },
  "POST /api/v1/chat/messages": {
    requestBody: jsonRequestBody(schemaRef("ChatMessageCreateRequest")),
    responses: {
      "200": jsonResponse("Created chat message", schemaRef("ChatMessage")),
    },
  },
  "PATCH /api/v1/chat/messages/{messageId}": {
    requestBody: jsonRequestBody(schemaRef("ChatMessageEditRequest")),
    responses: {
      "200": jsonResponse("Edited chat message", schemaRef("ChatMessage")),
    },
  },
  "PATCH /api/v1/chat/messages/{messageId}/moderation": {
    requestBody: jsonRequestBody(schemaRef("ChatModerationRequest")),
    responses: {
      "200": jsonResponse(
        "Updated chat moderation state",
        schemaRef("ChatMessage"),
      ),
    },
  },
  "DELETE /api/v1/chat/messages/{messageId}": {
    responses: {
      "200": jsonResponse(
        "Deleted chat message snapshot",
        schemaRef("ChatMessage"),
      ),
    },
  },
  "POST /api/v1/dice/roll": {
    requestBody: jsonRequestBody(schemaRef("DiceRollRequest")),
    responses: {
      "200": jsonResponse("Created dice roll", schemaRef("DiceRoll")),
      "409": jsonResponse("The reviewed macro, character or resolved expression changed", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/rolls": {
    responses: {
      "200": jsonResponse("Dice rolls visible to the caller", {
        oneOf: [arrayOf(schemaRef("DiceRoll")), schemaRef("DiceRollPage")],
      }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/rolls/{rollId}/verify": {
    responses: {
      "200": jsonResponse(
        "Deterministic replay verification of a recorded dice roll; this checks stored formula, seed and result consistency and does not claim a pre-roll host commitment",
        schemaRef("DiceRollVerification"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/snapshot": {
    parameters: [
      {
        name: "historyLimit",
        in: "query",
        required: false,
        description: "Maximum newest records returned from each append-only history collection (default and maximum 200).",
        schema: { type: "integer", minimum: 1, maximum: 200, default: 200 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Permission-filtered campaign state composed into a single payload",
        schemaRef("CampaignSnapshot"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/assets": {
    responses: {
      "200": jsonResponse(
        "Campaign assets visible to the caller",
        arrayOf(schemaRef("MapAsset")),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/assets/storage": {
    responses: {
      "200": jsonResponse(
        "Campaign asset storage posture",
        schemaRef("CampaignAssetStorageInfo"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/assets": {
    requestBody: jsonRequestBody(schemaRef("MapAssetCreateRequest")),
    responses: {
      "200": jsonResponse("Created map asset metadata", schemaRef("MapAsset")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/assets/upload": {
    parameters: [
      {
        name: "sceneId",
        in: "query",
        required: false,
        description: "Scene to update when setAsBackground is enabled.",
        schema: idSchema,
      },
      {
        name: "setAsBackground",
        in: "query",
        required: false,
        description: "Set the uploaded asset as the selected scene background when 1, true, or yes.",
        schema: { type: "string", enum: ["1", "true", "yes"] },
      },
      {
        name: "expectedSceneUpdatedAt",
        in: "query",
        required: false,
        description: "Required exact scene revision when setAsBackground is enabled.",
        schema: dateTimeSchema,
      },
    ],
    requestBody: {
      required: true,
      description:
        "Raw asset bytes. The runtime reads asset name, folder, and tags from x-asset-* headers. Animated maps accept WebM or MP4 up to 25 MiB and 5 minutes, subject to the configured asset limit.",
      content: {
        "video/webm": { schema: { type: "string", format: "binary" } },
        "video/mp4": { schema: { type: "string", format: "binary" } },
        "application/octet-stream": {
          schema: {
            type: "string",
            format: "binary",
          },
        },
      },
    },
    responses: {
      "200": jsonResponse(
        "Uploaded asset and optional updated scene",
        schemaRef("AssetUploadResponse"),
      ),
    },
  },
  "PATCH /api/v1/assets/{assetId}": {
    requestBody: jsonRequestBody(schemaRef("MapAssetPatchRequest")),
    responses: {
      "200": jsonResponse("Updated asset metadata", schemaRef("MapAsset")),
    },
  },
  "GET /api/v1/assets/{assetId}/blob": {
    parameters: [
      { name: "tableDisplay", in: "query", required: false, description: "Restrict a session-authenticated request to art currently visible on the active table display. Requires display permissions and excludes all other query parameters.", schema: { type: "string", enum: ["true"] } },
      { name: "presentationId", in: "query", required: false, description: "Transient image access scoped to the receiving player's live session and connection.", schema: idSchema },
      {
        name: "userId",
        in: "query",
        required: false,
        description: "Compatibility user id for legacy local clients.",
        schema: stringSchema,
      },
      {
        name: "sessionToken",
        in: "query",
        required: false,
        description:
          "Session token for browser media elements that cannot send authorization headers.",
        schema: stringSchema,
      },
      {
        name: "expiresAt",
        in: "query",
        required: false,
        description: "Signed delivery expiration timestamp.",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "signature",
        in: "query",
        required: false,
        description: "Signed delivery HMAC.",
        schema: stringSchema,
      },
      {
        name: "disposition",
        in: "query",
        required: false,
        description: "Requested content disposition.",
        schema: { type: "string", enum: ["inline", "attachment"] },
      },
      {
        name: "variant",
        in: "query",
        required: false,
        description:
          "Optional rebuildable image rendition. Missing renditions safely fall back to original bytes.",
        schema: { type: "string", enum: ["thumbnail", "optimized"] },
      },
    ],
    responses: {
      "200": {
        description: "Raw stored asset bytes.",
        content: {
          "application/octet-stream": {
            schema: {
              type: "string",
              format: "binary",
            },
          },
        },
      },
    },
  },
  "POST /api/v1/assets/{assetId}/delivery-url": {
    requestBody: jsonRequestBody(schemaRef("AssetDeliveryUrlRequest")),
    responses: {
      "200": jsonResponse(
        "Signed asset delivery URL",
        schemaRef("AssetDeliveryUrlResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/assets/delivery-urls": {
    requestBody: jsonRequestBody(schemaRef("AssetDeliveryUrlsRequest")),
    responses: {
      "200": jsonResponse(
        "Unique readable assets in request order. Missing, unavailable and unreadable assets are omitted.",
        schemaRef("AssetDeliveryUrlsResponse"),
      ),
    },
  },
  "PATCH /api/v1/assets/{assetId}/lifecycle": {
    requestBody: jsonRequestBody(schemaRef("AssetLifecyclePatchRequest")),
    responses: {
      "200": jsonResponse("Updated asset lifecycle", schemaRef("MapAsset")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/actors": {
    responses: {
      "200": jsonResponse(
        "Campaign actors visible to the caller",
        arrayOf(schemaRef("Actor")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/actors": {
    requestBody: jsonRequestBody(schemaRef("ActorCreateRequest")),
    responses: {
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "200": jsonResponse("Created actor", schemaRef("Actor")),
    },
  },
  "GET /api/v1/actors/{actorId}": {
    responses: {
      "200": jsonResponse(
        "Requested actor visible to the caller",
        schemaRef("Actor"),
      ),
    },
  },
  "POST /api/v1/actors/{actorId}/art": {
    description: "Uploads a picture for a character. It appears on the sheet and on every token that has no picture of its own.",
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1 } }],
    requestBody: {
      required: true,
      description: "Raw picture bytes. Pictures are turned upright, scaled to 1024 pixels and stripped of metadata.",
      content: Object.fromEntries(["image/png", "image/jpeg", "image/webp", "image/gif"].map((type) => [type, { schema: { type: "string", format: "binary" } }])),
    },
    responses: {
      "200": jsonResponse("The character wearing the picture, and how many of its tokens changed", {
        type: "object", required: ["actor", "tokenCount"],
        properties: { actor: schemaRef("Actor"), asset: schemaRef("MapAsset"), tokenCount: { type: "integer", minimum: 0 } },
      }),
      "403": jsonResponse("This is not your character", schemaRef("ErrorResponse")),
    },
  },
  "PUT /api/v1/actors/{actorId}/art": {
    description: "Gives a character a picture that is already in the campaign, or takes its picture away with null.",
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1 } }],
    requestBody: jsonRequestBody({
      type: "object", additionalProperties: false, required: ["imageAssetId"],
      properties: { imageAssetId: { type: ["string", "null"], minLength: 1 } },
    }),
    responses: {
      "200": jsonResponse("The character wearing the picture, and how many of its tokens changed", {
        type: "object", required: ["actor", "tokenCount"],
        properties: { actor: schemaRef("Actor"), asset: schemaRef("MapAsset"), tokenCount: { type: "integer", minimum: 0 } },
      }),
      "403": jsonResponse("This is not your character", schemaRef("ErrorResponse")),
    },
  },
  "PATCH /api/v1/actors/{actorId}": {
    requestBody: jsonRequestBody(schemaRef("ActorPatchRequest")),
    responses: {
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "200": jsonResponse("Updated actor", schemaRef("Actor")),
      "409": jsonResponse("Actor revision conflict or rules-managed raw patch rejection", {
        anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("RulesManagedPatchConflictResponse"), schemaRef("ErrorResponse")],
      }),
    },
  },
  "POST /api/v1/actors/{actorId}/concentration/end": {
    description: "Prepares or commits exact D&D concentration cleanup. Set prepare=true to review every actor/combat consequence; commit with the returned key and exact revision maps.",
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one concentration preview or commit",
    }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdConcentrationEndRequest")),
    responses: {
      "200": jsonResponse("Ended actor concentration and cleaned linked effects", schemaRef("Dnd5eSrdConcentrationEndResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/items": {
    responses: {
      "200": jsonResponse(
        "Campaign items visible to the caller",
        arrayOf(schemaRef("Item")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/items": {
    requestBody: jsonRequestBody(schemaRef("ItemCreateRequest")),
    responses: {
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "200": jsonResponse("Created item", schemaRef("Item")),
    },
  },
  "GET /api/v1/items/{itemId}": {
    responses: {
      "200": jsonResponse(
        "Requested item visible to the caller",
        schemaRef("Item"),
      ),
    },
  },
  "PATCH /api/v1/items/{itemId}": {
    requestBody: jsonRequestBody(schemaRef("ItemPatchRequest")),
    responses: {
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "200": jsonResponse("Updated item", schemaRef("Item")),
      "409": jsonResponse("Item revision conflict or rules-managed raw patch rejection", {
        anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("RulesManagedPatchConflictResponse"), schemaRef("ErrorResponse")],
      }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/journal": {
    responses: {
      "200": jsonResponse(
        "Journal entries visible to the caller",
        arrayOf(schemaRef("JournalEntry")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/journal": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying the same journal creation",
      },
    ],
    requestBody: jsonRequestBody(schemaRef("JournalEntryCreateRequest")),
    responses: {
      "200": jsonResponse("Created journal entry", schemaRef("JournalEntry")),
    },
  },
  "GET /api/v1/journal/{entryId}": {
    responses: {
      "200": jsonResponse(
        "Requested journal entry visible to the caller",
        schemaRef("JournalEntry"),
      ),
    },
  },
  "PATCH /api/v1/journal/{entryId}": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying the same reviewed edit",
      },
    ],
    requestBody: jsonRequestBody(schemaRef("JournalEntryPatchRequest")),
    responses: {
      "200": jsonResponse("Updated journal entry", schemaRef("JournalEntry")),
      "409": jsonResponse("Journal entry changed after the editor loaded it", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/journal/{entryId}/backlinks": {
    responses: {
      "200": jsonResponse("Visible journal entries linking to this entry", schemaRef("JournalBacklinksResponse")),
    },
  },
  "GET /api/v1/journal/{entryId}/history": {
    responses: {
      "200": jsonResponse("GM-visible immutable journal revision history", schemaRef("JournalHistoryResponse")),
    },
  },
  "POST /api/v1/journal/{entryId}/canon-review": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying the same canon review action",
      },
    ],
    requestBody: jsonRequestBody(schemaRef("JournalCanonReviewRequest")),
    responses: {
      "200": jsonResponse("Journal entry after explicit DM canon review", schemaRef("JournalEntry")),
      "409": jsonResponse("Journal entry changed after review opened", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/combats": {
    responses: {
      "200": jsonResponse("Campaign combats", arrayOf(schemaRef("Combat"))),
    },
  },
  "GET /api/v1/combats/{combatId}/audit": {
    responses: {
      "200": jsonResponse("Redacted combat audit entries", {
        oneOf: [arrayOf(schemaRef("AuditLog")), schemaRef("AuditLogPage")],
      }),
    },
  },
  "POST /api/v1/combats/{combatId}/dnd/settlement": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("EncounterRewardCommand")),
    responses: {
      "200": jsonResponse("Private encounter split, including the confirmed record ID on distribution.", schemaRef("EncounterRewardPreview")),
      "403": jsonResponse("Game master permissions required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Review this encounter again. A participant, reward or inventory changed.", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/rewards": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying the same reward distribution",
      },
    ],
    requestBody: jsonRequestBody(schemaRef("CombatRewardCreateRequest")),
    responses: {
      "200": jsonResponse("Atomically awarded combat XP, GP, and loot history", schemaRef("CombatRewardMutationResponse")),
      "409": jsonResponse("Combat or recipient actor changed after reward review", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/environment-mechanics": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying the same environment-mechanic creation",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatEnvironmentMechanicMutationRequest")),
    responses: {
      "200": jsonResponse("Combat with the GM-authored environment mechanic added", schemaRef("Combat")),
      "409": jsonResponse("Combat changed after the mechanic was reviewed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "PATCH /api/v1/combats/{combatId}/environment-mechanics/{mechanicId}": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying the same environment-mechanic edit",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatEnvironmentMechanicMutationRequest")),
    responses: {
      "200": jsonResponse("Combat with the environment mechanic updated", schemaRef("Combat")),
      "409": jsonResponse("Combat changed after the mechanic was reviewed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "DELETE /api/v1/combats/{combatId}/environment-mechanics/{mechanicId}": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying the same environment-mechanic deletion",
    }],
    requestBody: jsonRequestBody({
      type: "object", additionalProperties: false, required: ["expectedUpdatedAt"],
      properties: { expectedUpdatedAt: { type: "string", format: "date-time" } },
    }),
    responses: {
      "200": jsonResponse("Combat with the environment mechanic removed", schemaRef("Combat")),
      "409": jsonResponse("Combat changed after the mechanic was reviewed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/environment-mechanics/{mechanicId}/trigger": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one explicit GM trigger",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatEnvironmentMechanicTriggerRequest")),
    responses: {
      "200": jsonResponse("Combat with a server-authored mechanic trigger record", schemaRef("Combat")),
      "409": jsonResponse("Combat changed or the mechanic is disabled", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/effects/preview": {
    description: "Deterministically previews one explicit scheduled-effect phase without mutating actors or combat. Set prepare=true with an Idempotency-Key to persist the exact reviewed result for commit.",
    parameters: [{
      ...idempotencyKeyParameter,
      required: false,
      description: "Required when prepare=true; this becomes the preparedPreviewKey for the exact reviewed schedule.",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatEffectScheduleRequest")),
    responses: {
      "200": jsonResponse("Scheduled-effect evaluation preview", schemaRef("CombatEffectScheduleEvaluation")),
    },
  },
  "POST /api/v1/combats/{combatId}/effects/advance": {
    description: "Commits a stored reviewed schedule by preparedPreviewKey and exact combat revision. It applies only deterministic expiry, repeat-save, and rescheduling outcomes; it never infers damage, movement, or targets.",
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one reviewed effect-schedule advancement",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatEffectScheduleAdvanceRequest")),
    responses: {
      "200": jsonResponse("Combat and applied scheduled-effect evaluation", schemaRef("CombatEffectScheduleAdvanceResponse")),
      "409": jsonResponse("Combat changed after the effect outcomes were reviewed", schemaRef("StaleWriteConflictResponse")),
      "422": jsonResponse("One or more due repeat saves still need an explicit outcome", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/spell-helper/preview": {
    description: "Returns source-backed, preview-only helpers for selected D&D 5e SRD spells. Unsupported or geometry-dependent steps remain explicit manual work.",
    requestBody: jsonRequestBody(schemaRef("Dnd5eSpellHelperPreviewRequest")),
    responses: {
      "200": jsonResponse("Specialized D&D spell preview with SRD provenance", schemaRef("Dnd5eSpellHelperPreviewResponse")),
      "400": jsonResponse("Unsupported system or invalid spell-helper input", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/actions/{actionId}/defense": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Same key when resending a decision about a pending hit",
    }],
    requestBody: jsonRequestBody(schemaRef("StrikeDefenseInput")),
    responses: {
      "200": jsonResponse("Updated strike awaiting GM confirmation", schemaRef("CombatActionMutationResponse")),
      "409": jsonResponse("The hit, actor or combat changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/actions/{actionId}/confirm": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one reviewed pending-action confirmation",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatActionConfirmRequest")),
    responses: {
      "200": jsonResponse(
        "Confirmed combat action",
        schemaRef("CombatActionMutationResponse"),
      ),
      "409": jsonResponse("Combat changed after the action was reviewed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/actions/{actionId}/reject": {
    requestBody: jsonRequestBody(schemaRef("CombatActionRejectRequest")),
    responses: {
      "200": jsonResponse(
        "Rejected combat action",
        schemaRef("CombatActionMutationResponse"),
      ),
      "409": jsonResponse("Combat changed after the action was reviewed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/initiative/roll-npcs": {
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
    }),
    responses: {
      "200": jsonResponse(
        "Rolled initiative for linked NPC combatants",
        schemaRef("CombatInitiativeRollNpcsResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/combats": {
    requestBody: jsonRequestBody(schemaRef("CombatCreateRequest")),
    responses: {
      "200": jsonResponse("Started combat", schemaRef("Combat")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/combats/start": {
    requestBody: jsonRequestBody(schemaRef("CombatStartRequest")),
    responses: {
      "200": jsonResponse("Atomically started reviewed combat", schemaRef("CombatStartResponse")),
      "400": jsonResponse("Invalid scene, participant, or initiative selection", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing combat, sheet or dice permissions", schemaRef("ErrorResponse")),
      "409": jsonResponse("A combat is already active or the idempotency key conflicts", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/end-turn": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1 } }],
    requestBody: jsonRequestBody({
      type: "object", additionalProperties: false, required: ["expectedCombatantId"],
      properties: { expectedCombatantId: { ...idSchema, description: "Whose turn is ending. Refused if the turn already moved on." } },
    }),
    responses: {
      "200": jsonResponse("Combat on its next turn, with every due repeat save rolled", schemaRef("Combat")),
      "409": jsonResponse("The turn already moved on, the fight is over, or play is paused", schemaRef("ErrorResponse")),
      "422": jsonResponse("A due saving throw needs a person to settle it", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/monster-pilot": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1 } }],
    requestBody: jsonRequestBody({
      type: "object", additionalProperties: false, required: ["enabled"],
      properties: { enabled: { type: "boolean" }, style: { type: "string", enum: ["gentle", "fair", "tough"] } },
    }),
    responses: {
      "200": jsonResponse("Combat with its monsters handed over or taken back", schemaRef("Combat")),
      "409": jsonResponse("The fight is over or uses another rules system", schemaRef("ErrorResponse")),
    },
  },
  "PATCH /api/v1/combats/{combatId}": {
    requestBody: jsonRequestBody(schemaRef("CombatPatchRequest")),
    responses: {
      "200": jsonResponse("Updated combat", schemaRef("Combat")),
      "409": jsonResponse("Combat changed after the mutation was prepared", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "PATCH /api/v1/combats/{combatId}/combatants/{combatantId}": {
    parameters: [{
      name: "Idempotency-Key", in: "header", required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying the same exact-revision combatant mutation",
    }],
    requestBody: jsonRequestBody(schemaRef("CombatantPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated combatant within combat",
        { oneOf: [schemaRef("Combat"), schemaRef("Dnd5eSrdCombatantSyncMutationResult")] },
      ),
      "409": jsonResponse("Combat changed after the combatant mutation was prepared", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "DELETE /api/v1/combats/{combatId}": {
    responses: {
      "200": jsonResponse("Ended combat", schemaRef("Combat")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/proposals": {
    responses: {
      "200": jsonResponse("Campaign proposals", arrayOf(schemaRef("Proposal"))),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/proposals": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("ProposalCreateRequest")),
    responses: {
      "200": jsonResponse("Created proposal", schemaRef("Proposal")),
    },
  },
  "POST /api/v1/proposals/{proposalId}/approve": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("ProposalRevisionRequest")),
    responses: {
      "200": jsonResponse("Approved proposal", schemaRef("Proposal")),
    },
  },
  "POST /api/v1/proposals/{proposalId}/reject": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("ProposalRevisionRequest")),
    responses: {
      "200": jsonResponse("Rejected proposal", schemaRef("Proposal")),
    },
  },
  "POST /api/v1/proposals/{proposalId}/apply": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("ProposalRevisionRequest")),
    responses: {
      "200": jsonResponse("Applied proposal", schemaRef("Proposal")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/chat/export": {
    parameters: [
      {
        name: "format",
        in: "query",
        required: false,
        description:
          "Return JSON metadata or newline-delimited JSON chat messages.",
        schema: { type: "string", enum: ["json", "ndjson"] },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Visible campaign chat export",
        schemaRef("ChatExport"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/card-decks": {
    responses: { "200": jsonResponse("Decks visible to the current seat", arrayOf(schemaRef("CardDeck"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/card-decks": {
    parameters: creationParameters,
    requestBody: jsonRequestBody(schemaRef("CardDeckInput")),
    responses: {
      "200": jsonResponse("Created deck or current authorized view", schemaRef("CardDeck")),
      "409": jsonResponse("No matching deck or key already used", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/card-decks/{deckId}/actions": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CardDeckActionRequest")),
    responses: {
      "200": jsonResponse("Updated deck for the current seat", schemaRef("CardDeck")),
      "409": jsonResponse("Deck changed or action cannot be completed", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/card-decks/{deckId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    responses: { "200": jsonResponse("Removed deck", { type: "object", required: ["id"], properties: { id: idSchema } }) },
  },
  "GET /api/v1/campaigns/{campaignId}/rollable-tables": {
    responses: { "200": jsonResponse("Visible weighted tables", arrayOf(schemaRef("RollableTable"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/rollable-tables": {
    parameters: creationParameters,
    requestBody: jsonRequestBody(schemaRef("RollableTableInput")),
    responses: {
      "200": jsonResponse("Created or recovered table", schemaRef("RollableTable")),
      "409": jsonResponse("No matching table or key already used", schemaRef("ErrorResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/rollable-tables/{tableId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("RollableTableFields")),
    responses: { "200": jsonResponse("Updated table", schemaRef("RollableTable")) },
  },
  "DELETE /api/v1/campaigns/{campaignId}/rollable-tables/{tableId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    responses: { "200": jsonResponse("Removed table", schemaRef("RollableTable")) },
  },
  "POST /api/v1/campaigns/{campaignId}/rollable-tables/{tableId}/draw": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("RollableTableDraw")),
    responses: {
      "200": jsonResponse("One persisted chat result", schemaRef("ChatMessage")),
      "400": errorResponse("Invalid count, linked tables or audience"),
      "403": errorResponse("Seat cannot draw to this audience"),
      "404": errorResponse("A requested table is unavailable"),
      "409": errorResponse("A table revision or the request identity changed"),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dice-macros": {
    responses: {
      "200": jsonResponse(
        "Campaign dice macros",
        arrayOf(schemaRef("DiceMacro")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dice-macros": {
    requestBody: jsonRequestBody(schemaRef("DiceMacroRequest")),
    responses: {
      "200": jsonResponse("Created dice macro", schemaRef("DiceMacro")),
    },
  },
  "PATCH /api/v1/dice-macros/{macroId}": {
    requestBody: jsonRequestBody(schemaRef("DiceMacroRequest")),
    responses: {
      "200": jsonResponse("Updated dice macro", schemaRef("DiceMacro")),
    },
  },
  "DELETE /api/v1/dice-macros/{macroId}": {
    responses: {
      "200": jsonResponse(
        "Deleted dice macro snapshot",
        schemaRef("DiceMacro"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/audio": {
    responses: {
      "200": jsonResponse(
        "Campaign soundboard tracks and their synced playback state",
        arrayOf(schemaRef("AudioTrack")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/audio": {
    requestBody: jsonRequestBody(schemaRef("AudioTrackRequest")),
    responses: {
      "200": jsonResponse("Created audio track", schemaRef("AudioTrack")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/audio/cue": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AudioCueCommand")),
    responses: {
      "200": jsonResponse("Applied the reviewed sound mix and optional scene changes", schemaRef("AudioCueResult")),
    },
  },
  "PATCH /api/v1/audio/{trackId}": {
    requestBody: jsonRequestBody(schemaRef("AudioTrackPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated audio track with synced playback state",
        schemaRef("AudioTrack"),
      ),
    },
  },
  "DELETE /api/v1/audio/{trackId}": {
    responses: {
      "200": jsonResponse(
        "Deleted audio track snapshot",
        schemaRef("AudioTrack"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/encounters": {
    responses: {
      "200": jsonResponse(
        "Campaign encounters",
        arrayOf(schemaRef("Encounter")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/encounters": {
    requestBody: jsonRequestBody(schemaRef("EncounterCreateRequest")),
    responses: {
      "200": jsonResponse("Created encounter", schemaRef("Encounter")),
    },
  }
};
