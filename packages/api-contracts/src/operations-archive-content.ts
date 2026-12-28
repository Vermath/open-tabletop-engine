import { campaignArchiveStreamContentType } from "./contract-policy.js";
import {
  arrayOf, binaryRequestBody, dateTimeSchema, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse,
  type OpenApiOperation, optionalJsonRequestBody, schemaRef, visionBudgetErrorSchema,
} from "./openapi-helpers.js";

export const archiveContentOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/campaigns/{campaignId}/export": {
    parameters: [
      {
        name: "jobId", in: "query", required: false, schema: idSchema,
        description: "Download your completed export within 24 hours. Requires current export permissions and cannot be combined with other options.",
      },
      {
        name: "x-otte-export-delivery", in: "header", required: false,
        schema: { type: "string", enum: ["artifact"] },
        description: "A leased export worker may request a private server-side artifact receipt.",
      },
      {
        name: "scope",
        in: "query",
        required: false,
        description:
          "Archive export scope: the full campaign, one dependency-closed world, or selected record collections.",
        schema: {
          type: "string",
          enum: ["campaign", "world", "selected_collections"],
        },
      },
      {
        name: "scopeId",
        in: "query",
        required: false,
        description: "Required world id when scope is world.",
        schema: { type: "string" },
      },
      {
        name: "collections",
        in: "query",
        required: false,
        description:
          "Comma-separated portable collection names when scope is selected_collections.",
        schema: { type: "string" },
      },
      {
        name: "version",
        in: "query",
        required: false,
        description: "Archive compatibility version to emit.",
        schema: { type: "string", enum: ["0.2.0"] },
      },
      {
        name: "redaction",
        in: "query",
        required: false,
        description:
          "Portable archive redaction mode. It strips account/auth/server operational secrets while preserving playable campaign content.",
        schema: { type: "string", enum: ["portable"] },
      },
    ],
    responses: {
      "200": jsonResponse("Campaign archive or a leased worker's private download receipt", {
        anyOf: [
          schemaRef("CampaignArchive"),
          {
            type: "object",
            additionalProperties: false,
            required: ["format", "sizeBytes", "expiresAt", "downloadPath"],
            properties: {
              format: { type: "string", enum: ["ottx"] },
              sizeBytes: { type: "integer", minimum: 1 },
              expiresAt: dateTimeSchema,
              downloadPath: { type: "string" },
            },
          },
        ],
      }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/export/stream": {
    description: "Backpressured campaign archive export with JSON metadata and raw checksum-framed asset bytes. This avoids whole-archive base64 materialization while preserving the same archive scope and redaction semantics.",
    parameters: [
      {
        name: "scope",
        in: "query",
        required: false,
        schema: { type: "string", enum: ["campaign", "world", "selected_collections"] },
      },
      { name: "scopeId", in: "query", required: false, schema: { type: "string" } },
      { name: "collections", in: "query", required: false, schema: { type: "string" } },
      { name: "version", in: "query", required: false, schema: { type: "string", enum: ["0.2.0"] } },
      { name: "redaction", in: "query", required: false, schema: { type: "string", enum: ["portable"] } },
    ],
    responses: {
      "200": {
        description: "Framed OTTX campaign archive stream",
        content: {
          [campaignArchiveStreamContentType]: {
            schema: { type: "string", format: "binary" },
          },
        },
      },
      "413": jsonResponse("Campaign archive exceeds the configured streaming envelope", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dogfood-report-bundle": {
    responses: {
      "200": jsonResponse(
        "Campaign dogfood report bundle",
        schemaRef("CampaignDogfoodReportBundle"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/archive-import-operations": {
    parameters: [{ name: "status", in: "query", required: false, schema: { type: "string", enum: ["applied", "partially_rolled_back", "rolled_back"] } }],
    responses: { "200": jsonResponse("Campaign archive import recovery operations", schemaRef("CampaignArchiveImportOperationList")) },
  },
  "GET /api/v1/campaigns/{campaignId}/archive-import-operations/{operationId}/preview": {
    responses: {
      "200": jsonResponse("Current exact-row rollback impact and conflicts", schemaRef("CampaignArchiveImportRollbackPreview")),
      "404": jsonResponse("Archive import operation not found in this campaign", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/archive-import-operations/{operationId}/rollback": {
    description: "Idempotently applies the still-safe exact inverse rows and asset bytes for one campaign-scoped archive import operation. Changed or newly referenced rows are preserved and returned as conflicts.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CampaignArchiveImportRollbackRequest")),
    responses: {
      "200": jsonResponse("Campaign archive import rollback result", schemaRef("CampaignArchiveImportRollbackResponse")),
      "404": jsonResponse("Archive import operation not found in this campaign", schemaRef("ErrorResponse")),
      "409": jsonResponse("Campaign revision changed after rollback review", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/import/campaign": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CampaignImportRequest")),
    responses: {
      "422": jsonResponse("Archive system dependency, persisted data or vision geometry is invalid", { anyOf: [schemaRef("DeclarativeArchiveDependencyErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse"), schemaRef("DeclarativeRuntimeErrorResponse"), visionBudgetErrorSchema] }),
      "200": jsonResponse(
        "Campaign import result",
        schemaRef("CampaignImportResponse"),
      ),
    },
  },
  "POST /api/v1/import/campaign/stream": {
    description: "Stages and validates a framed OTTX stream before applying the same permission, reference, conflict, atomic-state, and compensating object rollback rules as JSON campaign import.",
    parameters: [
      { ...idempotencyKeyParameter, required: true },
      { name: "mode", in: "query", required: false, schema: { type: "string", enum: ["upsert", "reject_conflicts", "skip_conflicts", "dry_run"] } },
      { name: "scope", in: "query", required: false, schema: { type: "string", enum: ["all", "assets_only", "selected_collections"] } },
      { name: "collections", in: "query", required: false, schema: { type: "string" } },
      { name: "regenerateIds", in: "query", required: false, schema: { type: "boolean" } },
      { name: "copyName", in: "query", required: false, schema: { type: "string", minLength: 1, maxLength: 160, pattern: "\\S" } },
      { name: "reviewFor", in: "query", required: false, schema: { type: "string", enum: ["upsert", "reject_conflicts", "skip_conflicts"] } },
      { name: "expectedReviewFingerprint", in: "query", required: false, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
      { name: "expectedUpdatedAt", in: "query", required: false, schema: dateTimeSchema, description: "Required for a non-dry-run import that targets an existing campaign; must equal that campaign's current revision." },
    ],
    requestBody: binaryRequestBody(
      campaignArchiveStreamContentType,
      "Framed OTTX campaign archive stream returned by the streaming export route.",
    ),
    responses: {
      "422": jsonResponse("Archive system dependency, persisted data or vision geometry is invalid", { anyOf: [schemaRef("DeclarativeArchiveDependencyErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse"), schemaRef("DeclarativeRuntimeErrorResponse"), visionBudgetErrorSchema] }),
      "200": jsonResponse("Campaign stream import result", schemaRef("CampaignImportResponse")),
      "400": jsonResponse("Invalid framing, archive metadata, checksum, references, or import options", schemaRef("ErrorResponse")),
      "409": jsonResponse("Archive import conflict or stale existing-campaign revision", schemaRef("ErrorResponse")),
      "413": jsonResponse("Campaign archive stream exceeds configured limits", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/content-imports": {
    responses: {
      "200": jsonResponse(
        "Campaign content import batches",
        arrayOf(schemaRef("ContentImportBatch")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/content-imports/preview": {
    requestBody: jsonRequestBody(schemaRef("ContentImportPreviewRequest")),
    responses: {
      "200": jsonResponse(
        "Previewed content import batch",
        schemaRef("ContentImportBatch"),
      ),
    },
  },
  "POST /api/v1/ai/memory/{factId}/reject": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiMemoryRevisionRequest")),
    responses: {
      "200": jsonResponse(
        "Rejected AI memory candidate",
        schemaRef("AiMemoryFact"),
      ),
    },
  },
  "GET /api/v1/ai/memory/{factId}": {
    responses: {
      "200": jsonResponse(
        "Requested AI memory fact visible to the caller",
        schemaRef("AiMemoryFact"),
      ),
    },
  },
  "PATCH /api/v1/ai/memory/{factId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiMemoryPatchRequest")),
    responses: {
      "200": jsonResponse(
        "Updated AI memory fact lifecycle or metadata",
        schemaRef("AiMemoryFact"),
      ),
    },
  },
  "POST /api/v1/proposals/{proposalId}/revert": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("ProposalRevisionRequest")),
    responses: {
      "200": jsonResponse(
        "Reverted an applied proposal with captured inverse changes",
        schemaRef("Proposal"),
      ),
    },
  },
  "GET /api/v1/encounters/{encounterId}": {
    responses: {
      "200": jsonResponse(
        "Requested encounter visible to the caller",
        schemaRef("Encounter"),
      ),
    },
  },
  "PATCH /api/v1/encounters/{encounterId}": {
    requestBody: jsonRequestBody(schemaRef("EncounterPatchRequest")),
    responses: {
      "200": jsonResponse("Updated encounter", schemaRef("Encounter")),
    },
  },
  "DELETE /api/v1/encounters/{encounterId}": {
    responses: {
      "200": jsonResponse("Deleted encounter snapshot", schemaRef("Encounter")),
    },
  },
  "DELETE /api/v1/journal/{entryId}": {
    parameters: [
      {
        name: "expectedUpdatedAt",
        in: "query",
        required: true,
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
      },
    ],
    responses: {
      "200": jsonResponse(
        "Deleted journal entry snapshot",
        schemaRef("JournalEntry"),
      ),
      "409": jsonResponse("Journal entry changed after delete was prepared", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/presentations": {
    description: "Show the saved entry to selected online player seats for five minutes. For a linked pin, send its sceneId and pinId alongside the target. Journal entries require a pin. Presentations do not change the saved audience or replay on reconnect.",
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["targetType", "targetId", "expectedUpdatedAt", "recipientUserIds"],
      properties: { targetType: { type: "string", enum: ["handout", "journal"] }, targetId: idSchema, expectedUpdatedAt: { type: "string", format: "date-time" },
        sceneId: idSchema, pinId: idSchema, recipientUserIds: { type: "array", minItems: 1, maxItems: 100, uniqueItems: true, items: idSchema } } }),
    responses: { "200": jsonResponse("Players reached by this live presentation", { type: "object", additionalProperties: false, required: ["deliveredUserIds"], properties: { deliveredUserIds: arrayOf(idSchema) } }),
      "409": jsonResponse("Content changed before presentation", schemaRef("ErrorResponse")) },
  },
  "GET /api/v1/campaigns/{campaignId}/handouts": {
    responses: {
      "200": jsonResponse(
        "Campaign handouts visible to the caller",
        arrayOf(schemaRef("Handout")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/handouts": {
    requestBody: jsonRequestBody(schemaRef("HandoutWriteRequest")),
    responses: { "200": jsonResponse("Created handout", schemaRef("Handout")) },
  },
  "GET /api/v1/handouts/{handoutId}": {
    responses: {
      "200": jsonResponse(
        "Requested handout visible to the caller",
        schemaRef("Handout"),
      ),
    },
  },
  "PATCH /api/v1/handouts/{handoutId}": {
    requestBody: jsonRequestBody(schemaRef("HandoutPatchRequest")),
    responses: {
      "200": jsonResponse("Updated handout", schemaRef("Handout")),
      "409": jsonResponse("Handout changed after the editor loaded it", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/handouts/{handoutId}": {
    responses: {
      "200": jsonResponse("Deleted handout snapshot", schemaRef("Handout")),
    },
  },
  "POST /api/v1/handouts/{handoutId}/read": {
    requestBody: optionalJsonRequestBody({ type: "object", additionalProperties: false, properties: { expectedUpdatedAt: dateTimeSchema } }),
    responses: {
      "409": jsonResponse("The handout has changed since it was opened", schemaRef("ErrorResponse")),
      "200": jsonResponse(
        "Marked handout read for the caller",
        schemaRef("Handout"),
      ),
    },
  },
  "DELETE /api/v1/items/{itemId}": {
    responses: {
      "200": jsonResponse("Deleted item snapshot", schemaRef("Item")),
    },
  },
  "DELETE /api/v1/actors/{actorId}": {
    responses: {
      "200": jsonResponse("Deleted actor snapshot", schemaRef("Actor")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/worlds": {
    responses: {
      "200": jsonResponse("Campaign worlds", arrayOf(schemaRef("World"))),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/worlds": {
    requestBody: jsonRequestBody(schemaRef("WorldWriteRequest")),
    responses: { "200": jsonResponse("Created world and campaign revision", schemaRef("WorldCreationReceipt")) },
  },
  "GET /api/v1/worlds/{worldId}": {
    responses: { "200": jsonResponse("Requested world", schemaRef("World")) },
  },
  "PATCH /api/v1/worlds/{worldId}": {
    requestBody: jsonRequestBody(schemaRef("WorldWriteRequest")),
    responses: { "200": jsonResponse("Updated world", schemaRef("World")) },
  },
  "DELETE /api/v1/worlds/{worldId}": {
    responses: {
      "200": jsonResponse("Deleted world and detached record counts", {
        type: "object",
        additionalProperties: true,
      }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/world-records": {
    parameters: [
      { name: "worldId", in: "query", schema: idSchema },
      { name: "kind", in: "query", schema: { type: "string", enum: ["npc", "location", "quest", "faction"] } },
      { name: "lifecycle", in: "query", schema: { type: "string", enum: ["draft", "active", "inactive", "resolved", "archived"] } },
    ],
    responses: { "200": jsonResponse("Permission-filtered typed campaign world records", arrayOf(schemaRef("WorldRecord"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/world-records": {
    requestBody: jsonRequestBody(schemaRef("WorldRecordCreateRequest")),
    responses: { "201": jsonResponse("Created typed world record with server-owned provenance", schemaRef("WorldRecord")) },
  },
  "PATCH /api/v1/world-records/{recordId}": {
    requestBody: jsonRequestBody(schemaRef("WorldRecordWriteRequest")),
    responses: { "200": jsonResponse("Updated typed world record", schemaRef("WorldRecord")) },
  },
  "POST /api/v1/world-records/{recordId}/lifecycle": {
    requestBody: jsonRequestBody(schemaRef("WorldRecordLifecycleRequest")),
    responses: { "200": jsonResponse("Updated typed world-record lifecycle", schemaRef("WorldRecord")) },
  },
  "DELETE /api/v1/world-records/{recordId}": {
    parameters: [{ name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" } }],
    responses: { "200": jsonResponse("Deleted world record and its typed relations", schemaRef("WorldRecordDeleteResponse")) },
  },
  "GET /api/v1/campaigns/{campaignId}/world-relations": {
    parameters: [
      { name: "recordId", in: "query", schema: idSchema },
      { name: "worldId", in: "query", schema: idSchema },
    ],
    responses: { "200": jsonResponse("Permission- and endpoint-filtered typed world relations", arrayOf(schemaRef("WorldRelation"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/world-relations": {
    requestBody: jsonRequestBody(schemaRef("WorldRelationCreateRequest")),
    responses: { "201": jsonResponse("Created typed world relation with server-owned provenance", schemaRef("WorldRelation")) },
  },
  "PATCH /api/v1/world-relations/{relationId}": {
    requestBody: jsonRequestBody(schemaRef("WorldRelationWriteRequest")),
    responses: { "200": jsonResponse("Updated typed world relation", schemaRef("WorldRelation")) },
  },
  "DELETE /api/v1/world-relations/{relationId}": {
    parameters: [{ name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" } }],
    responses: { "200": jsonResponse("Deleted typed world relation", schemaRef("WorldRelation")) },
  },
  "GET /api/v1/campaigns/{campaignId}/actors/{actorId}/calculation-overrides": {
    responses: { "200": jsonResponse("Active and cleared calculation override history", arrayOf(schemaRef("CalculationOverride"))) },
  },
  "POST /api/v1/campaigns/{campaignId}/actors/{actorId}/calculation-overrides": {
    requestBody: jsonRequestBody(schemaRef("CalculationOverrideCreateRequest")),
    responses: { "201": jsonResponse("Created calculation override with server-derived base value and author", schemaRef("CalculationOverride")) },
  },
  "POST /api/v1/calculation-overrides/{overrideId}/clear": {
    requestBody: jsonRequestBody(schemaRef("CalculationOverrideClearRequest")),
    responses: { "200": jsonResponse("Cleared calculation override retained as immutable history", schemaRef("CalculationOverride")) },
  },
  "POST /api/v1/campaigns/{campaignId}/content-imports/pdf/ai": {
    parameters: [
      { ...idempotencyKeyParameter, required: true, description: "Stable PDF-analysis identity used to replay a completed provider-backed import preview without creating duplicate batches." },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema, description: "Exact campaign revision used to prepare the provider-backed import." },
    ],
    requestBody: binaryRequestBody(
      "application/pdf",
      "PDF file to analyze with the configured AI provider",
    ),
    responses: {
      "200": jsonResponse(
        "AI-generated PDF content import preview batch",
        schemaRef("ContentImportBatch"),
      ),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiThreadAuthRequiredResponse")),
      "422": jsonResponse("AI analysis did not return importable content", {
        type: "object",
        additionalProperties: true,
      }),
    },
  },
  "GET /api/v1/content-imports/{importId}": {
    responses: {
      "200": jsonResponse(
        "Content import batch",
        schemaRef("ContentImportBatch"),
      ),
    },
  },
  "POST /api/v1/content-imports/{importId}/apply": {
    requestBody: jsonRequestBody(schemaRef("ContentImportApplyRequest")),
    responses: {
      "200": jsonResponse(
        "Applied content import batch",
        schemaRef("ContentImportBatch"),
      ),
    },
  },
  "POST /api/v1/content-imports/{importId}/rollback": {
    requestBody: jsonRequestBody(schemaRef("ContentImportRollbackRequest")),
    responses: {
      "200": jsonResponse(
        "Rolled back content import batch",
        schemaRef("ContentImportBatch"),
      ),
    },
  },
  "DELETE /api/v1/content-imports/{importId}": {
    parameters: [
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema },
    ],
    responses: {
      "200": jsonResponse(
        "Deleted content import batch snapshot",
        schemaRef("ContentImportBatch"),
      ),
    },
  }
};
