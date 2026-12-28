import {
  arrayOf, dateTimeSchema, errorResponse, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse, type OpenApiOperation,
  schemaRef, stringSchema, visionBudgetErrorSchema,
} from "./openapi-helpers.js";

export const sceneOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/campaigns/{campaignId}/scenes": {
    responses: {
      "200": jsonResponse(
        "Scenes in display order",
        arrayOf(schemaRef("Scene")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/scenes": {
    requestBody: jsonRequestBody(schemaRef("SceneCreateRequest")),
    responses: {
      "200": jsonResponse("Created scene and campaign revision", schemaRef("SceneCreationReceipt")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/scenes/import-universal-vtt": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("UniversalVttImportInput")),
    responses: {
      "201": jsonResponse("Imported an inactive scene with its background and reviewed geometry", schemaRef("UniversalVttImportResult")),
      "400": errorResponse("Invalid document or map settings"),
      "403": errorResponse("Scene creation is not permitted"),
      "409": errorResponse("Campaign revision or request identity changed"),
      "413": errorResponse("Map exceeds the file, image or storage limit"),
      "422": errorResponse("Map asset rejected by upload policy"),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/page-clips": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("PageClipInput")),
    responses: {
      "201": jsonResponse("Created a private handout or inactive scene with an uploaded page clipping", schemaRef("PageClipResult")),
      "400": errorResponse("Invalid clipped PNG, size or display text"),
      "403": errorResponse("Clipping destination or image upload denied"),
      "409": errorResponse("Campaign revision or request identity changed"),
      "413": errorResponse("Clipping exceeds the file, image or storage limit"),
      "422": errorResponse("Clipping rejected by upload policy"),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/library-copy": {
    parameters: [{ name: "sourceCampaignId", in: "query", required: false, schema: idSchema }],
    responses: {
      "200": jsonResponse("Eligible campaign libraries and optional source catalog", schemaRef("LibraryCatalog")),
      "403": errorResponse("Both campaigns require an active owner or GM seat in the same workspace"),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/library-copy/preview": {
    requestBody: jsonRequestBody(schemaRef("LibraryCopyDraft")),
    responses: {
      "200": jsonResponse("Private preview with resolved names, references, credits and selection fingerprint", schemaRef("LibraryCopyPreview")),
      "400": errorResponse("Invalid selection or attribution"),
      "403": errorResponse("Campaign library access denied"),
      "409": errorResponse("Campaign or selected records changed"),
      "413": errorResponse("Selection exceeds a size limit"),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/library-copy": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("LibraryCopyRequest")),
    responses: {
      "201": jsonResponse("Independent private copies and a credits journal", schemaRef("LibraryCopyReceipt")),
      "400": errorResponse("Invalid selection, attribution or approval"),
      "403": errorResponse("Campaign library access denied"),
      "409": errorResponse("Review, access or an image changed"),
      "413": errorResponse("Selection exceeds image or storage limits"),
      "422": errorResponse("Asset rejected by upload policy"),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/scene-duplications": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("SceneDuplicationRequest")),
    responses: {
      "200": jsonResponse("Previewed the exact scene graph duplication", schemaRef("SceneDuplicationResult")),
      "201": jsonResponse("Atomically duplicated the selected scene graph", schemaRef("SceneDuplicationResult")),
      "400": errorResponse("Invalid or unsupported scene graph"),
      "403": errorResponse("Insufficient permissions for the graph being duplicated"),
      "409": errorResponse("A source revision changed or a deterministic target already exists"),
    },
  },
  "GET /api/v1/scenes/{sceneId}": {
    responses: {
      "200": jsonResponse("Requested scene", schemaRef("Scene")),
    },
  },
  "GET /api/v1/scenes/{sceneId}/delegations": {
    responses: {
      "200": jsonResponse("Scene-scoped member delegations", {
        type: "object",
        additionalProperties: false,
        required: ["sceneId", "updatedAt", "delegations"],
        properties: {
          sceneId: stringSchema,
          updatedAt: dateTimeSchema,
          delegations: arrayOf({
            type: "object",
            additionalProperties: false,
            required: ["userId", "permissions"],
            properties: {
              userId: stringSchema,
              permissions: { type: "array", items: { type: "string", enum: ["scene.read", "scene.update"] }, uniqueItems: true }
            }
          })
        }
      })
    }
  },
  "PATCH /api/v1/scenes/{sceneId}/delegations/{userId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["permissions", "expectedUpdatedAt"],
      properties: {
        permissions: { type: "array", items: { type: "string", enum: ["scene.read", "scene.update"] }, uniqueItems: true },
        expectedUpdatedAt: dateTimeSchema
      }
    }),
    responses: {
      "200": jsonResponse("Updated scene delegation", {
        type: "object",
        additionalProperties: false,
        required: ["sceneId", "userId", "permissions", "updatedAt"],
        properties: {
          sceneId: stringSchema,
          userId: stringSchema,
          permissions: { type: "array", items: { type: "string", enum: ["scene.read", "scene.update"] }, uniqueItems: true },
          updatedAt: dateTimeSchema
        }
      })
    }
  },
  "PATCH /api/v1/scenes/{sceneId}": {
    requestBody: jsonRequestBody(schemaRef("ScenePatchRequest")),
    responses: {
      "200": jsonResponse("Updated scene", schemaRef("Scene")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/levels": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("SceneLevelCommand")),
    responses: {
      "200": jsonResponse("Passage or transfer saved. Refresh the seat's snapshot for its current floor.", schemaRef("SceneLevelResult")),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}": {
    responses: {
      "200": jsonResponse("Deleted scene snapshot", schemaRef("Scene")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/ai-edits/apply-to-target": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiEditLayerApplyRequest")),
    responses: {
      "200": jsonResponse(
        "Applied AI edit layer to its target scene",
        schemaRef("AiEditLayerApplyResult"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/call": {
    description: "Voice and video room for this campaign on the provider the operator configured with OTTE_CALL_EMBED_URL. Requires campaign.read. Returns `enabled: false` when the operator has not configured a provider or the configuration is invalid. OpenTabletop carries no media and shares no session credentials with the provider.",
    responses: {
      "200": jsonResponse("Campaign call room, or enabled: false", schemaRef("CampaignCallResponse")),
      "403": jsonResponse("campaign.read required", schemaRef("ErrorResponse")),
      "404": jsonResponse("Campaign not found", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/table-display": {
    description: "Read-only projection of the active map for an in-person display. Requires campaign membership, campaign.update, scene.update, scene.read and token.read. Uses observer visibility without token ownership or extra grants. Omits the board if there is no active scene. Never returns a session, player profile, actor sheet, chat, hidden turn identity or inactive map.",
    responses: {
      "200": jsonResponse("Read-only display with the active board when available", schemaRef("TableDisplayResponse")),
      "401": jsonResponse("Authentication required", schemaRef("ErrorResponse")),
      "403": jsonResponse("Campaign and map management permissions required", schemaRef("ErrorResponse")),
      "404": jsonResponse("Campaign unavailable", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/fog-presets": {
    responses: {
      "200": jsonResponse(
        "Campaign fog presets",
        arrayOf(schemaRef("FogPreset")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/fog-presets": {
    requestBody: jsonRequestBody(schemaRef("FogPresetCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Created fog preset from a source scene",
        schemaRef("FogPreset"),
      ),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/fog-presets/{presetId}": {
    parameters: [
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema },
    ],
    responses: {
      "200": jsonResponse(
        "Deleted fog preset snapshot",
        schemaRef("FogPreset"),
      ),
    },
  },
  "GET /api/v1/scenes/{sceneId}/player-preview": {
    description: "Read-only table projection for one active player in the scene's campaign. Requires scene.update on this scene plus campaign.update and actor.readPrivate, and never changes the caller's identity. Uses the player's authoritative scene, token, actor, and handout visibility. Private player conversations are excluded unless the requesting user is a sender or recipient. No preview data is a mutation authorization.",
    parameters: [
      { name: "userId", in: "query", required: true, schema: idSchema, description: "Active player member to preview. The activation projection also accepts an observer." },
      { name: "projection", in: "query", required: false, schema: { type: "string", enum: ["activation"] },
        description: "Preview this scene as active without changing campaign state. Requires scene.activate and token.reveal in addition to preview access. Returns board data only with empty chat, handouts and combats." },
    ],
    responses: {
      "200": jsonResponse("Permission-filtered read-only player table preview", schemaRef("PlayerPreviewResponse")),
      "400": jsonResponse("No player selected", schemaRef("ErrorResponse")),
      "403": jsonResponse("Player preview permissions required", schemaRef("ErrorResponse")),
      "404": jsonResponse("Scene or eligible player unavailable", schemaRef("ErrorResponse")),
    },
  },  "GET /api/v1/scenes/{sceneId}/vision": {
    parameters: [
      {
        name: "includeTokens",
        in: "query",
        required: false,
        description: "Include the viewer's authorized tokens from the same scene revision. Requires token.read.",
        schema: { type: "boolean" },
      },
      {
        name: "previewUserId",
        in: "query",
        required: false,
        description: "Campaign member whose permission-filtered vision to preview. Requires scene.update when different from the caller.",
        schema: idSchema,
      },
    ],
    responses: {
      "200": jsonResponse(
        "Permission-filtered scene vision snapshot",
        schemaRef("VisionSnapshot"),
      ),
    },
  },
  "GET /api/v1/scenes/{sceneId}/vision/sample": {
    parameters: [
      {
        name: "x",
        in: "query",
        required: true,
        description: "Scene-space x coordinate to sample.",
        schema: { type: "number" },
      },
      {
        name: "y",
        in: "query",
        required: true,
        description: "Scene-space y coordinate to sample.",
        schema: { type: "number" },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Visibility, fog, lighting, and wall sample for one scene point",
        schemaRef("VisionPointSample"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/path-measurement": {
    requestBody: jsonRequestBody(schemaRef("ScenePathMeasurementRequest")),
    responses: {
      "200": jsonResponse("Advisory normal and difficult-terrain path distances without moving a token", schemaRef("ScenePathMeasurement")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/difficult-terrain": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("DifficultTerrainCreateRequest")),
    responses: {
      "200": jsonResponse("Updated scene with an authored difficult-terrain region", schemaRef("Scene")),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/difficult-terrain/{regionId}": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("DifficultTerrainPatchRequest")),
    responses: {
      "200": jsonResponse("Updated scene with difficult-terrain changes", schemaRef("Scene")),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/difficult-terrain/{regionId}": {
    parameters: [
      { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" } },
    ],
    responses: {
      "200": jsonResponse("Updated scene with difficult terrain removed", schemaRef("Scene")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/cover-overrides": {
    parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } }],
    requestBody: jsonRequestBody(schemaRef("SceneCoverOverrideRequest")),
    responses: {
      "200": jsonResponse("Updated scene with an explicit source-target cover ruling", schemaRef("Scene")),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/cover-overrides/{overrideId}": {
    parameters: [
      { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 1, maxLength: 160 } },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" } },
    ],
    responses: {
      "200": jsonResponse("Updated scene with the cover ruling removed", schemaRef("Scene")),
    },
  },
  "GET /api/v1/scenes/{sceneId}/rendering/diagnostics": {
    responses: {
      "200": jsonResponse(
        "Scene rendering diagnostics",
        schemaRef("SceneRenderingDiagnostics"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/annotations": {
    requestBody: jsonRequestBody(schemaRef("SceneAnnotationCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Updated scene with created annotation",
        schemaRef("Scene"),
      ),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/annotations": {
    requestBody: jsonRequestBody(schemaRef("SceneAnnotationGroupRequest")),
    responses: {
      "200": jsonResponse("Scene after a single undoable group edit", schemaRef("Scene")),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/annotations/{annotationId}": {
    requestBody: jsonRequestBody(schemaRef("SceneAnnotationUpdateRequest")),
    responses: {
      "200": jsonResponse(
        "Updated scene with annotation changes",
        schemaRef("Scene"),
      ),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/annotations/{annotationId}": {
    responses: {
      "200": jsonResponse(
        "Updated scene with annotation removed",
        schemaRef("Scene"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/fog": {
    requestBody: jsonRequestBody(schemaRef("FogRegionInput")),
    responses: {
      "200": jsonResponse(
        "Updated scene with created fog region",
        schemaRef("Scene"),
      ),
    },
  },
  "GET /api/v1/scenes/{sceneId}/fog/history": {
    responses: {
      "200": jsonResponse(
        "Scene fog edit history",
        arrayOf(schemaRef("FogHistoryEntry")),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/fog/undo": {
    responses: {
      "200": jsonResponse(
        "Updated scene after undoing the latest fog edit",
        schemaRef("Scene"),
      ),
    },
  },
  "GET /api/v1/scenes/{sceneId}/edits": {
    responses: {
      "200": jsonResponse(
        "Scene edit undo history (geometry, lighting, and annotation changes)",
        schemaRef("SceneEditHistory"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/undo": {
    responses: {
      "200": jsonResponse(
        "Updated scene after undoing the latest scene edit",
        schemaRef("Scene"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/fog/apply-preset": {
    requestBody: jsonRequestBody(schemaRef("FogPresetApplyRequest")),
    responses: {
      "200": jsonResponse(
        "Updated scene after applying a fog preset",
        schemaRef("Scene"),
      ),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/fog/{fogId}": {
    requestBody: jsonRequestBody(schemaRef("FogRegionInput")),
    responses: {
      "200": jsonResponse(
        "Updated scene with patched fog region",
        schemaRef("Scene"),
      ),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/fog/{fogId}": {
    responses: {
      "200": jsonResponse(
        "Updated scene with fog region removed",
        schemaRef("Scene"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/walls": {
    requestBody: jsonRequestBody(schemaRef("WallInput")),
    responses: {
      "200": jsonResponse(
        "Updated scene with created wall",
        schemaRef("Scene"),
      ),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/walls/{wallId}": {
    requestBody: jsonRequestBody({
      oneOf: [
        schemaRef("WallInput"),
        {
          type: "object", additionalProperties: false, required: ["interaction"],
          properties: { interaction: schemaRef("DoorInteraction") },
        },
      ],
    }),
    responses: {
      "200": jsonResponse(
        "Updated scene with patched wall",
        schemaRef("Scene"),
      ),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/walls/{wallId}": {
    responses: {
      "200": jsonResponse(
        "Updated scene with wall removed",
        schemaRef("Scene"),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/lights": {
    requestBody: jsonRequestBody(schemaRef("LightSourceInput")),
    responses: {
      "200": jsonResponse(
        "Updated scene with created light source",
        schemaRef("Scene"),
      ),
    },
  },
  "PATCH /api/v1/scenes/{sceneId}/lights/{lightId}": {
    requestBody: jsonRequestBody(schemaRef("LightSourceInput")),
    responses: {
      "200": jsonResponse(
        "Updated scene with patched light source",
        schemaRef("Scene"),
      ),
    },
  },
  "DELETE /api/v1/scenes/{sceneId}/lights/{lightId}": {
    responses: {
      "200": jsonResponse(
        "Updated scene with light source removed",
        schemaRef("Scene"),
      ),
    },
  },
  "GET /api/v1/scenes/{sceneId}/tokens": {
    responses: {
      "200": jsonResponse(
        "Visible tokens in the scene",
        arrayOf(schemaRef("Token")),
      ),
    },
  },
  "POST /api/v1/scenes/{sceneId}/tokens": {
    requestBody: jsonRequestBody(schemaRef("TokenCreateRequest")),
    responses: {
      "200": jsonResponse("Created token", schemaRef("Token")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/tokens/art": {
    description: "Place one to six copies of a readable campaign image together. Artwork starts with no actor, sight or light.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BoardArtInput")),
    responses: {
      "200": jsonResponse("Artwork placed on the selected scene", schemaRef("BoardArtResult")),
      "400": jsonResponse("Invalid image, position or dimensions", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing token.create permission", schemaRef("ErrorResponse")),
      "404": jsonResponse("Scene unavailable", schemaRef("ErrorResponse")),
      "409": jsonResponse("Scene changed before placement", schemaRef("StaleWriteConflictResponse"))
    }
  },
  "POST /api/v1/scenes/{sceneId}/tokens/move": {
    description: "Commit one or more revision-guarded token positions. Supply movementPlan for one unlocked token or movementPlan.group for up to six. The server checks every reviewed route, budget, formation, stop, obstacle, caller visibility and combat reaction. The returned undo restores all prior positions in one guarded command.",
    parameters: [{
      ...idempotencyKeyParameter,
      required: true,
      description: "Stable key reused only when retrying the same whole token movement batch.",
    }],
    requestBody: jsonRequestBody(schemaRef("TokenMoveBatchRequest")),
    responses: {
      "200": jsonResponse(
        "Atomically moved every token in the batch",
        schemaRef("TokenMoveBatchResponse"),
      ),
      "400": jsonResponse("Invalid token movement batch", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing token.move permission or token ownership", schemaRef("ErrorResponse")),
      "404": jsonResponse("Scene or token not visible to the caller", schemaRef("ErrorResponse")),
      "409": jsonResponse("The scene or a token changed before the batch committed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/compendium-monster-placements": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["entryId", "x", "y", "expectedUpdatedAt"],
      properties: { entryId: idSchema, x: { type: "number" }, y: { type: "number" }, expectedUpdatedAt: dateTimeSchema } }),
    responses: {
      "422": jsonResponse("Placement would exceed the scene vision budget", visionBudgetErrorSchema),
      "200": jsonResponse("Placed a compendium monster and its linked actor", schemaRef("CompendiumMonsterPlacement")),
      "400": jsonResponse("Invalid placement", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing placement permission", schemaRef("ErrorResponse")),
      "404": jsonResponse("Scene or source unavailable", schemaRef("ErrorResponse")),
      "409": jsonResponse("Scene changed before placement", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/compendium-monster-placements/{placementId}/history": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["direction", "expectedUpdatedAt"],
      properties: { direction: { type: "string", enum: ["undo", "redo"] }, expectedUpdatedAt: dateTimeSchema } }),
    responses: {
      "422": jsonResponse("Placement would exceed the scene vision budget", visionBudgetErrorSchema),
      "200": jsonResponse("Undid or restored the original actor and token", { oneOf: [
        { type: "object", required: ["direction", "actorId", "tokenId", "scene"], properties: { direction: { const: "undo" }, actorId: idSchema, tokenId: idSchema, scene: schemaRef("Scene") } },
        { allOf: [schemaRef("CompendiumMonsterPlacement"), { type: "object", required: ["direction"], properties: { direction: { const: "redo" } } }] },
      ] }),
      "400": jsonResponse("Invalid history operation", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing creation or deletion permission", schemaRef("ErrorResponse")),
      "404": jsonResponse("Placement is unavailable", schemaRef("ErrorResponse")),
      "409": jsonResponse("Placement changed or is in use", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/scenes/{sceneId}/encounter-monster-placements": {
    parameters: [{
      ...idempotencyKeyParameter,
      required: true,
      description: "Stable key reused only when retrying the same whole encounter placement batch.",
    }],
    requestBody: jsonRequestBody(schemaRef("EncounterMonsterPlacementBatchRequest")),
    responses: {
      "200": jsonResponse(
        "Atomically created every encounter monster actor and token",
        schemaRef("EncounterMonsterPlacementBatchResponse"),
      ),
      "400": jsonResponse("Invalid encounter monster placement batch", schemaRef("ErrorResponse")),
      "403": jsonResponse("Missing actor.create, token.create, or combat.manage permission", schemaRef("ErrorResponse")),
      "409": jsonResponse("Scene revision conflict or inconsistent live-session state", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/tokens/{tokenId}/target": {
    requestBody: jsonRequestBody(schemaRef("TokenTargetRequest")),
    responses: {
      "200": jsonResponse("Updated token targeting state", schemaRef("Token")),
    },
  },
  "PATCH /api/v1/tokens/{tokenId}": {
    requestBody: jsonRequestBody(schemaRef("TokenPatchRequest")),
    responses: {
      "200": jsonResponse("Updated token", schemaRef("Token")),
    },
  },
  "DELETE /api/v1/tokens/{tokenId}": {
    responses: {
      "200": jsonResponse("Deleted token snapshot", schemaRef("Token")),
    },
  }
};
