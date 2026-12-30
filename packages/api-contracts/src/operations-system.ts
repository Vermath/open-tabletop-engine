import {
  arrayOf, creationParameters, dateTimeSchema, idempotencyKeyParameter, idSchema, jsonRequestBody, jsonResponse,
  type OpenApiOperation, type OpenApiParameter, optionalJsonRequestBody, requiredOperatorIdempotencyKeyParameter, schemaRef, stringSchema,
  unsupportedSystemCapabilityResponse,
} from "./openapi-helpers.js";

const shopTradeParameters: OpenApiParameter[] = [
  { ...idempotencyKeyParameter, required: true },
  {
    name: "X-OTTE-Replay-Only", in: "header", required: false, schema: { type: "string", enum: ["1"] },
    description: "Use 1 with the original request body and Idempotency-Key to check a lost response. Only returns a matching receipt. Never places a new order or rolls again.",
  },
];

const rulebookRevision: OpenApiParameter = {
  name: "expectedUpdatedAt", in: "query", required: true, schema: { type: "string", format: "date-time" },
  description: "The reviewed revision: the book's when deleting it, the campaign's when turning it off",
};
const campaignRevision = {
  type: "object", additionalProperties: false, required: ["expectedUpdatedAt"],
  properties: { expectedUpdatedAt: { type: "string", format: "date-time" } },
};
const deletedBook = { type: "object", additionalProperties: false, required: ["deleted"], properties: { deleted: { type: "boolean" } } };

export const systemOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/systems": {
    responses: {
      "200": jsonResponse(
        "Installed rules-system catalog",
        arrayOf(schemaRef("SystemRuntimeInfo")),
      ),
    },
  },
  "POST /api/v1/systems/install": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("SystemInstallRequest")),
    responses: {
      "200": jsonResponse(
        "Registered rules system",
        schemaRef("SystemRuntimeInfo"),
      ),
      "400": jsonResponse("Invalid system manifest", schemaRef("ErrorResponse")),
      "403": jsonResponse("Campaign or server-admin permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("System id, name, or entrypoint conflict", schemaRef("ErrorResponse")),
      "422": jsonResponse("Unsupported runtime capabilities or invalid declarative state", { anyOf: [schemaRef("ErrorResponse"), schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems": {
    responses: {
      "200": jsonResponse(
        "Rules-system catalog with active campaign marker",
        arrayOf(schemaRef("SystemRuntimeInfo")),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/compatibility": {
    responses: {
      "200": jsonResponse(
        "Read-only campaign rules, schema, reference, compendium, and manual-calculation compatibility report",
        schemaRef("CampaignCompatibilityReport"),
      ),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/install": {
    responses: {
      "200": jsonResponse(
        "Activated rules system for campaign",
        schemaRef("SystemInstallResponse"),
      ),
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "403": jsonResponse("Campaign permission denied", schemaRef("ErrorResponse")),
      "404": jsonResponse("System or campaign not found", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/binding": {
    description: "Pins or upgrades a campaign system to an immutable installed manifest after validating existing campaign data. Requires a GM with campaign.update, the exact campaign revision, and the previous binding (null for the first binding).",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("CampaignSystemBindingRequest")),
    responses: {
      "200": jsonResponse("Bound campaign to the exact installed system manifest", schemaRef("CampaignSystemBindingResponse")),
      "422": jsonResponse("Declarative system definition or persisted data is invalid", { anyOf: [schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      "400": jsonResponse("Invalid system identity or binding request", schemaRef("ErrorResponse")),
      "403": jsonResponse("GM campaign.update permission required", schemaRef("ErrorResponse")),
      "404": jsonResponse("System manifest or campaign not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Campaign revision, previous binding, or existing campaign data conflicts", { anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("ErrorResponse")] }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/character-templates": {
    responses: {
      "200": jsonResponse(
        "System character templates",
        arrayOf(schemaRef("SystemCharacterTemplate")),
      ),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/character-origins": {
    responses: {
      "200": jsonResponse("System character origins", schemaRef("Dnd5eSrdCharacterOrigins")),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/characters": {
    parameters: creationParameters,
    requestBody: jsonRequestBody(schemaRef("SystemCharacterCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Created system character actor and starter items",
        schemaRef("SystemCharacterCreateResponse"),
      ),
      "400": jsonResponse("Invalid or incomplete guided character choices", schemaRef("ErrorResponse")),
      "409": jsonResponse("No matching character or key already used", schemaRef("ErrorResponse")),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/monsters": {
    requestBody: jsonRequestBody(schemaRef("SystemMonsterCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Created system monster actor",
        schemaRef("SystemMonsterCreateResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/characters/import": {
    requestBody: jsonRequestBody(schemaRef("SystemCharacterImportRequest")),
    responses: {
      "409": jsonResponse("The reviewed import changed", schemaRef("ErrorResponse")),
      "200": jsonResponse(
        "Imported system character actor and items",
        schemaRef("SystemCharacterImportResponse"),
      ),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/characters/import/preview": {
    requestBody: jsonRequestBody(schemaRef("CharacterImportDraft")),
    responses: {
      "200": jsonResponse("Read-only comparison against the destination rules", schemaRef("CharacterImportPreview")),
      "400": jsonResponse("Invalid character transfer", schemaRef("ErrorResponse")),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/character-export": {
    responses: {
      "200": jsonResponse("Portable player character and omitted data warnings", schemaRef("CharacterExport")),
      "403": jsonResponse("Private actor data required", schemaRef("ErrorResponse")),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/advancement/history": {
    responses: {
      "200": jsonResponse("Private advancement summaries, newest first", schemaRef("CharacterAdvancementHistory")),
      "403": jsonResponse("Private actor data required", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/advancement/undo": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("UndoCharacterAdvancement")),
    responses: {
      "200": jsonResponse("Advancement undone and inventory restored", schemaRef("CharacterChangeReceipt")),
      "403": jsonResponse("Actor update and private access required", schemaRef("ErrorResponse")),
      "409": jsonResponse("The sheet or its history changed", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/duplicate": {
    responses: {
      "200": jsonResponse("Review a copy at the same table", schemaRef("CharacterDuplicatePreview")),
      "403": jsonResponse("Actor creation and private access required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Character cannot be copied in its current state", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/duplicate": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DuplicateCharacter")),
    responses: {
      "201": jsonResponse("Independent character created", schemaRef("CharacterChangeReceipt")),
      "403": jsonResponse("Actor creation and private access required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Source or proposed name changed", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/encounter-threats": {
    responses: {
      "200": jsonResponse(
        "System encounter threat catalog",
        arrayOf({ type: "object", additionalProperties: true }),
      ),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/encounter-plan": {
    requestBody: jsonRequestBody(schemaRef("SystemEncounterPlanRequest")),
    responses: {
      "200": jsonResponse(
        "System encounter plan and optional encounter",
        schemaRef("SystemEncounterPlanResponse"),
      ),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/compendium": {
    parameters: [
      { name: "includeMonsters", in: "query", required: false, schema: { type: "boolean" }, description: "Include placeable SRD monster entries" },
      { name: "q", in: "query", required: false, schema: { type: "string", maxLength: 160 }, description: "Case-insensitive search across name, summary, type, and source" },
      { name: "type", in: "query", required: false, schema: { type: "string" }, description: "Single compendium entry type" },
      { name: "types", in: "query", required: false, schema: { type: "string" }, description: "Comma-separated compendium entry types" },
    ],
    responses: {
      "200": jsonResponse(
        "System compendium entries",
        schemaRef("SystemCompendium"),
      ),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/rulebooks": {
    responses: {
      "200": jsonResponse("Books this GM saved, plus any that are on in the campaign", schemaRef("RulebookList")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/rulebooks": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("RulebookCreate")),
    responses: {
      "201": jsonResponse("Saved campaign entries as a book for use in any of this GM's campaigns", schemaRef("RulebookCampaignReceipt")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("The campaign changed, or an entry already belongs to a book", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/rulebooks/{bookId}": {
    responses: {
      "200": jsonResponse("One saved book with every entry. Only its owner can read it.", schemaRef("RulebookDetails")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/rulebooks/{bookId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("RulebookPatch")),
    responses: {
      "200": jsonResponse("Changed the saved book. Campaigns keep their version until a GM updates it there.", schemaRef("RulebookInfo")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("The book changed after this review", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/rulebooks/{bookId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }, rulebookRevision],
    responses: {
      "200": jsonResponse("Deleted the saved book. Campaigns that use it keep their entries.", deletedBook),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("The book changed after this review", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/rulebooks/{bookId}/campaign": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(campaignRevision),
    responses: {
      "200": jsonResponse("Turned the book on in this campaign, or brought it up to date", schemaRef("RulebookCampaignReceipt")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("The campaign changed after this review", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/rulebooks/{bookId}/campaign": {
    parameters: [{ ...idempotencyKeyParameter, required: true }, rulebookRevision],
    responses: {
      "200": jsonResponse("Turned the book off in this campaign. Characters keep what they already have.", schemaRef("RulebookCampaignReceipt")),
      "404": jsonResponse("The book isn't on in this campaign", schemaRef("ErrorResponse")),
      "409": jsonResponse("The campaign changed after this review", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/book-readings": {
    responses: {
      "200": jsonResponse("Books the AI is reading for this GM", { type: "object", additionalProperties: false, required: ["readings"], properties: { readings: { type: "array", items: schemaRef("BookReadingInfo") } } }),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/book-readings": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BookReadingStart")),
    responses: {
      "202": jsonResponse("Started turning the text of a book into entries. The AI works in the background.", schemaRef("BookReadingInfo")),
      "403": jsonResponse("Content or AI permission denied, or the campaign's AI settings rule it out", schemaRef("ErrorResponse")),
      "409": jsonResponse("Too many books are waiting already", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/book-readings/{readingId}": {
    responses: {
      "200": jsonResponse("Progress and every entry found so far", schemaRef("BookReadingDetails")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/book-readings/{readingId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BookReadingCommand")),
    responses: {
      "200": jsonResponse("Paused, continued or tried again", schemaRef("BookReadingInfo")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("That isn't possible at this point", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/book-readings/{readingId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    responses: {
      "200": jsonResponse("Stopped reading and removed the text and entries", deletedBook),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/book-readings/{readingId}/book": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BookReadingSave")),
    responses: {
      "201": jsonResponse("Saved the reviewed entries as a book and turned it on in this campaign. The text is removed.", schemaRef("RulebookCampaignReceipt")),
      "404": jsonResponse("Book not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("The campaign changed, or the AI is still reading", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/beyond-copy": {
    responses: {
      "200": jsonResponse("What this GM copied from D&D Beyond, and how far a running copy is", schemaRef("BeyondCopyInfo")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/beyond-copy": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BeyondCopyStart")),
    responses: {
      "202": jsonResponse("Started copying the content this GM's D&D Beyond account can use. The sign-in stays in memory until the copy ends.", schemaRef("BeyondCopyInfo")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("A copy is already running", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/beyond-copy": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    responses: {
      "200": jsonResponse("Deleted the saved copy", schemaRef("BeyondCopyInfo")),
      "404": jsonResponse("Nothing is saved yet", schemaRef("ErrorResponse")),
      "409": jsonResponse("A copy is running", schemaRef("ErrorResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/beyond-copy/run": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    responses: {
      "200": jsonResponse("No copy is running any more. The saved one is untouched.", schemaRef("BeyondCopyInfo")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/beyond-copy/file": {
    responses: {
      "200": jsonResponse("The saved copy as one file", schemaRef("BeyondCopyFile")),
      "404": jsonResponse("Nothing is saved yet", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/beyond-copy/file": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BeyondCopyFile")),
    responses: {
      "200": jsonResponse("Added the books of a saved file to this GM's copy. A large file can be sent in several parts.", schemaRef("BeyondCopyInfo")),
      "400": jsonResponse("The file can't be used", schemaRef("ErrorResponse")),
      "409": jsonResponse("A copy is running", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/beyond-copy/readings": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("BeyondReadingStart")),
    responses: {
      "202": jsonResponse("The AI started building the chosen parts of a copied book", schemaRef("BookReadingInfo")),
      "403": jsonResponse("Content or AI permission denied, or the campaign's AI settings rule it out", schemaRef("ErrorResponse")),
      "404": jsonResponse("Book not found in the copy", schemaRef("ErrorResponse")),
      "409": jsonResponse("Too many books are waiting already", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/custom-content": {
    responses: {
      "200": jsonResponse("Campaign D&D custom content editable by a GM or campaign editor", arrayOf(schemaRef("DndCustomContentResponse"))),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/custom-content/characters/preview": {
    requestBody: jsonRequestBody(schemaRef("DndHomebrewInput")),
    responses: {
      "200": jsonResponse("Review campaign homebrew on a new or existing character without saving", schemaRef("DndHomebrewPreview")),
      "403": jsonResponse("Campaign editor and character access required", schemaRef("ErrorResponse")),
      "409": jsonResponse("A reviewed record changed", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/custom-content/characters/apply": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndHomebrewApply")),
    responses: {
      "200": jsonResponse("Applied the reviewed choices to the character", schemaRef("DndHomebrewReceipt")),
      "403": jsonResponse("Campaign editor and character access required", schemaRef("ErrorResponse")),
      "409": jsonResponse("Review the latest character and library before applying", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/custom-content/preview": {
    requestBody: jsonRequestBody(schemaRef("DndCustomContentDraft")),
    responses: {
      "200": jsonResponse("Validated D&D custom content preview without a state mutation", schemaRef("DndCustomContentPreviewResponse")),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
      "422": jsonResponse("D&D custom content validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/custom-content": {
    parameters: [{
      name: "Idempotency-Key",
      in: "header",
      required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one reviewed custom-content creation",
    }],
    requestBody: jsonRequestBody(schemaRef("DndCustomContentMutationRequest")),
    responses: {
      "201": jsonResponse("Created a provenance-bearing D&D custom compendium entry", schemaRef("DndCustomContentResponse")),
      "409": jsonResponse("Campaign revision changed after preview", schemaRef("StaleWriteConflictResponse")),
      "422": jsonResponse("D&D custom content validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/custom-content/{itemId}": {
    parameters: [{
      name: "Idempotency-Key",
      in: "header",
      required: true,
      schema: { type: "string", minLength: 1, maxLength: 160 },
      description: "Stable key reused when retrying one reviewed custom-content update",
    }],
    requestBody: jsonRequestBody(schemaRef("DndCustomContentMutationRequest")),
    responses: {
      "200": jsonResponse("Updated D&D custom content", schemaRef("DndCustomContentResponse")),
      "404": jsonResponse("Custom content not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Custom content revision changed after preview", schemaRef("StaleWriteConflictResponse")),
      "422": jsonResponse("D&D custom content validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/custom-content/{itemId}": {
    parameters: [
      {
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: { type: "string", minLength: 1, maxLength: 160 },
        description: "Stable key reused when retrying one reviewed custom-content deletion",
      },
      {
        name: "expectedUpdatedAt",
        in: "query",
        required: false,
        schema: { type: "string", format: "date-time" },
        description: "Exact custom-content revision expected by clients that cannot send a DELETE request body",
      },
    ],
    requestBody: optionalJsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedUpdatedAt"],
      properties: { expectedUpdatedAt: { type: "string", format: "date-time" } },
    }),
    responses: {
      "200": jsonResponse("Deleted D&D custom content", { type: "object", additionalProperties: true }),
      "404": jsonResponse("Custom content not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Custom content revision changed before deletion", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/monster-templates": {
    responses: {
      "200": jsonResponse("Campaign-scoped reusable typed monster override templates", arrayOf(schemaRef("DndMonsterTemplateResponse"))),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/monster-templates/preview": {
    description: "Validates a typed monster override template without mutating campaign state.",
    requestBody: jsonRequestBody(schemaRef("DndMonsterTemplateDraft")),
    responses: {
      "200": jsonResponse("Validated monster template preview", schemaRef("DndMonsterTemplatePreviewResponse")),
      "422": jsonResponse("Monster template validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/monster-templates": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      allOf: [
        schemaRef("DndMonsterTemplateDraft"),
        { type: "object", required: ["expectedCampaignUpdatedAt"], properties: { expectedCampaignUpdatedAt: dateTimeSchema } },
      ],
    }),
    responses: {
      "201": jsonResponse("Created a replay-safe campaign monster template", schemaRef("DndMonsterTemplateResponse")),
      "409": jsonResponse("Campaign revision changed after review", schemaRef("StaleWriteConflictResponse")),
      "422": jsonResponse("Monster template validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/monster-templates/{templateId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      allOf: [
        schemaRef("DndMonsterTemplateDraft"),
        { type: "object", required: ["expectedUpdatedAt"], properties: { expectedUpdatedAt: dateTimeSchema } },
      ],
    }),
    responses: {
      "200": jsonResponse("Updated a revision-guarded monster template", schemaRef("DndMonsterTemplateResponse")),
      "404": jsonResponse("Monster template not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Monster template revision changed after review", schemaRef("StaleWriteConflictResponse")),
      "422": jsonResponse("Monster template validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/dnd/monster-templates/{templateId}": {
    parameters: [
      { ...idempotencyKeyParameter, required: true },
      { name: "expectedUpdatedAt", in: "query", required: false, schema: dateTimeSchema, description: "Exact template revision for clients that cannot send a DELETE body" },
    ],
    requestBody: optionalJsonRequestBody({ type: "object", additionalProperties: false, required: ["expectedUpdatedAt"], properties: { expectedUpdatedAt: dateTimeSchema } }),
    responses: {
      "200": jsonResponse("Deleted a revision-guarded monster template", { type: "object", additionalProperties: true }),
      "404": jsonResponse("Monster template not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Monster template revision changed before deletion", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/monster-bases": {
    responses: {
      "200": jsonResponse("Immutable bundled and campaign custom monster bases available to the editor", arrayOf(schemaRef("DndMonsterBase"))),
      "403": jsonResponse("Campaign update permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/monster-variants/preview": {
    description: "Resolves an immutable base plus optional template, returns an exact base-to-result diff, and performs no mutation.",
    requestBody: jsonRequestBody(schemaRef("DndMonsterVariantDraft")),
    responses: {
      "200": jsonResponse("Reviewed monster variant preview", schemaRef("DndMonsterVariantPreviewResponse")),
      "404": jsonResponse("Monster base or template not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Monster base or template version changed after review", schemaRef("ErrorResponse")),
      "422": jsonResponse("Monster variant validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/monster-variants": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      allOf: [
        schemaRef("DndMonsterVariantDraft"),
        { type: "object", required: ["expectedCampaignUpdatedAt"], properties: { expectedCampaignUpdatedAt: dateTimeSchema } },
      ],
    }),
    responses: {
      "201": jsonResponse("Created an immutable provenance-bearing campaign monster variant", schemaRef("DndMonsterVariantResponse")),
      "404": jsonResponse("Monster base or template not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Campaign, base, or template revision changed after review", schemaRef("ErrorResponse")),
      "422": jsonResponse("Monster variant validation failed", schemaRef("DndCustomContentInvalidResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/character-reviews": {
    responses: {
      "200": jsonResponse("Permission-filtered D&D character review queue and validation previews", schemaRef("DndCharacterReviewListResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/character-review-policy": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["mode", "expectedCampaignUpdatedAt"],
      properties: {
        mode: { type: "string", enum: ["optional", "required"] },
        playerCreation: { anyOf: [schemaRef("DndPlayerCreationPolicy"), { type: "null" }], description: "Opt in to direct player creation under optional review. Send null to disable." },
        expectedCampaignUpdatedAt: { type: "string", format: "date-time" },
      },
    }),
    responses: {
      "200": jsonResponse("Updated the explicit campaign character approval policy", {
        type: "object",
        additionalProperties: false,
        required: ["policy", "campaignUpdatedAt"],
        properties: {
          policy: { type: "object", additionalProperties: false, required: ["mode", "configured"], properties: { mode: { type: "string", enum: ["optional", "required"] }, configured: { type: "boolean" }, playerCreation: schemaRef("DndPlayerCreationPolicy") } },
          campaignUpdatedAt: { type: "string", format: "date-time" },
        },
      }),
      "409": jsonResponse("Campaign revision changed before policy update", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/character-reviews/{actorId}/submit": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedActorUpdatedAt", "expectedItemUpdatedAt"],
      properties: {
        expectedActorUpdatedAt: { type: "string", format: "date-time" },
        expectedItemUpdatedAt: { type: "object", additionalProperties: { type: "string", format: "date-time" } },
      },
    }),
    responses: {
      "200": jsonResponse("Submitted or resubmitted a character with a validation snapshot", schemaRef("DndCharacterReviewEntry")),
      "404": jsonResponse("D&D character not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Actor or owned item revision changed before submission", { type: "object", additionalProperties: true }),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/character-reviews/{actorId}/decision": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["action", "expectedActorUpdatedAt", "expectedFingerprint"],
      properties: {
        action: { type: "string", enum: ["approve", "request_changes"] },
        expectedActorUpdatedAt: { type: "string", format: "date-time" },
        expectedFingerprint: { type: "string", pattern: "^sha256:" },
        reason: stringSchema,
        overrideValidation: { type: "boolean" },
      },
    }),
    responses: {
      "200": jsonResponse("Approved a character or requested changes with an auditable reason", schemaRef("DndCharacterReviewEntry")),
      "404": jsonResponse("D&D character not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Submission is missing, stale, changed, or blocked by validation", { type: "object", additionalProperties: true }),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/dnd/inventory": {
    parameters: [{ name: "actorId", in: "query", required: false, schema: idSchema, description: "Optional D&D actor whose private inventory should be included" }],
    responses: {
      "200": jsonResponse("Permission-safe D&D inventory, carrying, stash, merchant, and loot overview", schemaRef("DndInventoryOverviewResponse")),
      "403": jsonResponse("Actor private-data permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/party-stash": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndPartyStashCreateRequest")),
    responses: {
      "201": jsonResponse("Created the campaign party stash", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Campaign revision changed or a party stash already exists", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/merchants": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndMerchantMutationRequest")),
    responses: {
      "201": jsonResponse("Created a D&D merchant with an optional tracked cash balance", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Campaign revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/merchants/{merchantId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndMerchantMutationRequest")),
    responses: {
      "200": jsonResponse("Updated a D&D merchant", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Campaign or merchant revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/dnd/inventory/items/{itemId}": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndInventoryItemPatchRequest")),
    responses: {
      "200": jsonResponse("Updated quantity, weight, container, extradimensional, or ammunition metadata", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Item or owner inventory revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/inventory/items/{itemId}/transfer": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndInventoryTransferRequest")),
    responses: {
      "200": jsonResponse("Atomically transferred a stack or full container subtree", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Item, source, or destination revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/inventory/items/{weaponItemId}/consume-ammunition": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndInventoryAmmunitionRequest")),
    responses: {
      "200": jsonResponse("Consumed linked ammunition and returned the remaining quantity", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Weapon, ammunition, or actor revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/merchants/{merchantId}/haggle": {
    parameters: shopTradeParameters,
    requestBody: jsonRequestBody(schemaRef("DndHaggleRequest")),
    responses: {
      "200": jsonResponse("Rolled this hero’s private Persuasion check for the current opening", {
        type: "object", required: ["roll", "offer", "merchant"],
        properties: { roll: schemaRef("DiceRoll"), offer: schemaRef("DndShopOffer"), merchant: schemaRef("Item") },
      }),
      "409": jsonResponse("Shop closed, attempt spent, or revision changed", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/merchants/{merchantId}/checkout": {
    parameters: shopTradeParameters,
    requestBody: jsonRequestBody(schemaRef("DndCheckoutRequest")),
    responses: {
      "200": jsonResponse("Paid for the whole basket at the server’s current prices", {
        type: "object", required: ["actor", "merchant", "items", "totalCopper", "discountPercent"],
        properties: {
          actor: schemaRef("Actor"), merchant: schemaRef("Item"), items: arrayOf(schemaRef("Item")),
          totalCopper: { type: "integer" }, discountPercent: { type: "integer" },
        },
      }),
      "409": jsonResponse("Shop closed, revision, stock or balance conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/merchants/{merchantId}/buy": {
    parameters: shopTradeParameters,
    requestBody: jsonRequestBody(schemaRef("DndMerchantCommerceRequest")),
    responses: {
      "200": jsonResponse("Purchased merchant inventory with copper-exact accounting", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Revision, stock, or currency conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/merchants/{merchantId}/sell": {
    parameters: shopTradeParameters,
    requestBody: jsonRequestBody(schemaRef("DndMerchantCommerceRequest")),
    responses: {
      "200": jsonResponse("Sold actor inventory with copper-exact accounting", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Revision or tracked merchant liquidity conflict", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/dnd/loot": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndCombatLootCreateRequest")),
    responses: {
      "201": jsonResponse("Recorded typed combat loot in the campaign party stash", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Combat or stash revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/loot/{itemId}/claim": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndLootClaimRequest")),
    responses: {
      "200": jsonResponse("Claimed available loot for an owned actor", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Loot, stash, or actor revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/loot/{itemId}/assignment": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndLootAssignmentRequest")),
    responses: {
      "200": jsonResponse("Assigned claimed loot or released it back to the party stash", { type: "object", additionalProperties: true }),
      "409": jsonResponse("Loot, stash, or actor revision changed", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/compendium":
    {
      parameters: [
        {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", minLength: 1, maxLength: 160 },
          description: "Stable key reused when retrying the same compendium import",
        },
      ],
      requestBody: jsonRequestBody(schemaRef("SystemActorCompendiumRequest")),
      responses: {
        "200": jsonResponse(
          "Applied compendium entry to actor",
          schemaRef("SystemActorCompendiumResponse"),
        ),
        "409": jsonResponse("Actor revision or compendium entry conflict", {
          anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("CompendiumConflictResponse"), schemaRef("ErrorResponse")],
        }),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/purchase":
    {
      parameters: [
        {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", minLength: 1, maxLength: 160 },
          description: "Stable key reused when retrying the same equipment purchase",
        },
      ],
      requestBody: jsonRequestBody(schemaRef("SystemEquipmentPurchaseRequest")),
      responses: {
        "200": jsonResponse(
          "Purchased compendium equipment for actor",
          schemaRef("SystemEquipmentPurchaseResponse"),
        ),
        "409": jsonResponse("Actor revision, compendium entry, or currency conflict", {
          anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("CompendiumConflictResponse"), schemaRef("ErrorResponse")],
        }),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/conditions":
    {
      parameters: [
        {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", minLength: 1, maxLength: 160 },
          description: "Stable key reused when retrying the same condition application",
        },
      ],
      requestBody: jsonRequestBody(schemaRef("SystemActorConditionApplyRequest")),
      responses: {
        "200": jsonResponse(
          "Applied system condition to actor",
          schemaRef("SystemActorConditionResponse"),
        ),
        "409": jsonResponse("Actor changed after condition application was prepared", schemaRef("StaleWriteConflictResponse")),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "DELETE /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/conditions/{conditionId}":
    {
      parameters: [
        {
          name: "expectedUpdatedAt",
          in: "query",
          required: true,
          schema: { type: "string", format: "date-time" },
          description: "Actor revision observed before removing the condition",
        },
      ],
      responses: {
        "200": jsonResponse(
          "Removed system condition from actor",
          schemaRef("SystemActorConditionResponse"),
        ),
        "409": jsonResponse("Actor changed after condition removal was prepared", schemaRef("StaleWriteConflictResponse")),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/attunement":
    {
      requestBody: jsonRequestBody({
        type: "object",
        additionalProperties: false,
        required: ["itemId", "attuned", "expectedUpdatedAt"],
        properties: {
          itemId: idSchema,
          attuned: { type: "boolean" },
          expectedItemUpdatedAt: { type: "string", format: "date-time" },
          expectedUpdatedAt: { type: "string", format: "date-time" },
          overrideReason: stringSchema,
          breakCurse: { type: "boolean" },
        },
      }),
      responses: {
        "200": jsonResponse("Changed D&D actor item attunement", {
          type: "object",
          additionalProperties: true,
          required: ["actor", "item"],
          properties: {
            actor: schemaRef("Actor"),
            item: schemaRef("Item"),
            attunement: { type: "object", additionalProperties: true },
            prerequisite: { type: "object", additionalProperties: true },
            sheet: { type: "object", additionalProperties: true },
          },
        }),
        "409": jsonResponse("Actor revision conflict", schemaRef("StaleWriteConflictResponse")),
      },
    },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/advancement":
    {
      parameters: [{ in: "query", name: "include", schema: { type: "string", enum: ["progression"] }, description: "Add private class and character milestones for local D&D build planning." }],
      responses: {
        "200": jsonResponse("System actor advancement options", schemaRef("SystemActorAdvancementInfo")),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "DELETE /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/advancement/pending": {
    description: "Cancels the exact durable D&D advancement draft or ready preview without changing the actor.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdPendingAdvancementCancelRequest")),
    responses: {
      "200": jsonResponse("Pending advancement cancelled", schemaRef("Dnd5eSrdPendingAdvancementCancelResult")),
      "403": jsonResponse("Actor update permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Pending advancement or actor revision is stale", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/rules-validation":
    {
      responses: {
        "200": jsonResponse("Read-only D&D actor and item validation report", schemaRef("Dnd5eSrdRulesValidationResponse")),
      },
    },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/calculation-explanation":
    {
      responses: {
        "200": jsonResponse("Ordered authoritative D&D calculation terms with explicit review flags and provenance", schemaRef("ActorCalculationExplanation")),
        "400": jsonResponse("Calculation explanations are unavailable for this system", schemaRef("ErrorResponse")),
        "403": jsonResponse("Actor private-data permission denied", schemaRef("ErrorResponse")),
      },
    },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures": {
    responses: {
      "200": jsonResponse("Visible D&D controlled-creature lifecycle records", { type: "object", additionalProperties: true, required: ["records"], properties: { records: arrayOf({ type: "object", additionalProperties: true }) } }),
      "400": jsonResponse("Controlled creatures are unavailable for this system", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures/preview": {
    requestBody: jsonRequestBody(schemaRef("DndControlledCreatureCreateRequest")),
    responses: {
      "200": jsonResponse("Side-effect-free D&D controlled-creature preview with manual-review fallbacks", schemaRef("DndControlledCreaturePreview")),
      "403": jsonResponse("Controlled-creature preparation permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndControlledCreatureConfirmRequest")),
    responses: {
      "200": jsonResponse("Confirmed atomic D&D controlled-creature lifecycle", schemaRef("DndControlledCreatureMutationResult")),
      "409": jsonResponse("Preview, manual review, or root revision is stale", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures/{actorId}/command": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["expectedUpdatedAt"], properties: { expectedUpdatedAt: schemaRef("DndControlledCreatureRevisionSet"), note: { type: "string", maxLength: 500 }, combatId: idSchema, round: { type: "integer", minimum: 1 } } }),
    responses: { "200": jsonResponse("Recorded a reviewed command and its D&D action cost", schemaRef("DndControlledCreatureMutationResult")), "409": jsonResponse("Controlled-creature revision is stale", schemaRef("ErrorResponse")) },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures/concentration/end": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["sourceActorId", "groupId", "expectedUpdatedAt"], properties: { sourceActorId: idSchema, groupId: stringSchema, reason: { type: "string", maxLength: 500 }, expectedUpdatedAt: schemaRef("DndControlledCreatureRevisionSet") } }),
    responses: { "200": jsonResponse("Ended concentration and cleaned every linked controlled creature atomically", schemaRef("DndControlledCreatureMutationResult")), "409": jsonResponse("Concentration group or a changed root is stale", schemaRef("ErrorResponse")) },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/controlled-creatures/{actorId}/end": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({ type: "object", additionalProperties: false, required: ["reason", "expectedUpdatedAt"], properties: { reason: { type: "string", enum: ["dismissed", "expired"] }, expectedUpdatedAt: schemaRef("DndControlledCreatureRevisionSet") } }),
    responses: { "200": jsonResponse("Atomically dismissed, expired, or reverted a controlled creature", schemaRef("DndControlledCreatureMutationResult")), "409": jsonResponse("Lifecycle is not ready or a root revision is stale", schemaRef("ErrorResponse")) },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/rules-preview":
    {
      parameters: [
        {
          name: "Idempotency-Key",
          in: "header",
          required: false,
          schema: { type: "string", minLength: 1, maxLength: 160 },
          description: "Required when prepare is true so the exact server-owned preview can be committed or safely replayed.",
        },
      ],
      requestBody: jsonRequestBody(schemaRef("Dnd5eSrdRulesPreviewRequest")),
      responses: {
        "200": jsonResponse("Side-effect-free D&D rules preview envelope", schemaRef("Dnd5eSrdRulesPreviewResponse")),
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/typed-damage/apply": {
    description: "Atomically applies a stored reviewed D&D typed-damage preview to every target using exact actor, item, and relevant active-combat revisions.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdTypedDamageApplyRequest")),
    responses: {
      "200": jsonResponse("Reviewed typed damage applied atomically", schemaRef("Dnd5eSrdTypedDamageApplyResult")),
      "403": jsonResponse("One or more target actors cannot be updated", schemaRef("ErrorResponse")),
      "409": jsonResponse("Prepared typed damage or one of its exact roots is stale", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/combats/{combatId}/legendary-actions/{actorId}/spend": {
    description: "Spends a reviewed legendary-action cost from the current between-turn prompt. Option effects and targeting remain manual.",
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable key reused when retrying the same reviewed legendary-action spend" }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eLegendaryActionSpendRequest")),
    responses: {
      "200": jsonResponse("Updated legendary actor, combat prompt, and audited use", schemaRef("Dnd5eLegendaryActionSpendResponse")),
      "400": jsonResponse("Invalid reviewed option or cost", schemaRef("ErrorResponse")),
      "409": jsonResponse("Stale prompt, revision, or exhausted pool", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/characters/preview": {
    requestBody: jsonRequestBody(schemaRef("SystemCharacterCreateRequest")),
    responses: {
      "200": jsonResponse("Previewed authoritative system character data", schemaRef("SystemCharacterPreviewResponse")),
      "400": jsonResponse("Invalid character preview choices", schemaRef("ErrorResponse")),
      "422": unsupportedSystemCapabilityResponse,
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/combat-vitals": {
    description: "Applies an authorized DM healing or temporary-HP adjustment while atomically synchronizing the actor and its active-combat projection against exact revisions.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdCombatVitalsRequest")),
    responses: {
      "200": jsonResponse("Combat vitals adjusted and synchronized", schemaRef("Dnd5eSrdCombatVitalsMutationResult")),
      "400": jsonResponse("Invalid adjustment or missing conditional combat revision", schemaRef("ErrorResponse")),
      "403": jsonResponse("DM combat or actor-update permission denied", schemaRef("ErrorResponse")),
      "404": jsonResponse("D&D actor not found", schemaRef("ErrorResponse")),
      "409": jsonResponse("Actor or active-combat revision is stale", { anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("ErrorResponse")] }),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/dnd/rules-mutations/{mutationId}/undo": {
    description: "Restores the exact pre-commit actor, item, and optional combat roots for one current D&D rules mutation.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("DndRulesMutationUndoRequest")),
    responses: {
      "200": jsonResponse("D&D rules mutation undone", schemaRef("DndRulesMutationUndoResult")),
      "403": jsonResponse("One or more exact roots cannot be updated", schemaRef("ErrorResponse")),
      "409": jsonResponse("Mutation was already undone or one of its exact roots is stale", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/spell-preparation/preview": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdSpellPreparationPreviewRequest")),
    responses: {
      "200": jsonResponse("Rules-aware prepared-spell capacity, timing, blockers, and exact proposed changes", schemaRef("Dnd5eSrdSpellPreparationPreviewResponse")),
      "400": jsonResponse("Invalid spell-preparation selection or revision envelope", schemaRef("ErrorResponse")),
      "403": jsonResponse("Actor update permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Actor or spell item revision is stale", schemaRef("StaleWriteConflictResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/spell-preparation/apply": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("Dnd5eSrdSpellPreparationApplyRequest")),
    responses: {
      "200": jsonResponse("Atomically applied a reviewed spell-preparation plan", schemaRef("Dnd5eSrdSpellPreparationMutationResult")),
      "400": jsonResponse("Invalid prepared-preview or revision envelope", schemaRef("ErrorResponse")),
      "403": jsonResponse("Actor update permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Reviewed preview or an actor/item revision is stale", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/advance":
    {
      description: "Advances a system actor. D&D 5e SRD requires a stored preparedPreviewKey, the exact actor revision, and a separate commit Idempotency-Key.",
      parameters: [{
        ...idempotencyKeyParameter,
        required: false,
        description: "Required for D&D 5e SRD commits; use a key distinct from the preview key.",
      }],
      requestBody: jsonRequestBody(schemaRef("SystemActorAdvanceRequest")),
      responses: {
        "200": jsonResponse(
          "Advanced system actor",
          schemaRef("SystemActorAdvanceResponse"),
        ),
        "409": jsonResponse("Actor changed after advancement was prepared", schemaRef("StaleWriteConflictResponse")),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/rest":
    {
      description: "Applies a system rest. D&D 5e SRD requires a stored preparedPreviewKey, the exact actor revision, and a separate commit Idempotency-Key.",
      parameters: [{
        ...idempotencyKeyParameter,
        required: false,
        description: "Required for D&D 5e SRD commits; use a key distinct from the preview key.",
      }],
      requestBody: jsonRequestBody(schemaRef("SystemActorRestRequest")),
      responses: {
        "200": jsonResponse(
          "Applied system rest to actor",
          schemaRef("SystemActorRestResponse"),
        ),
        "409": jsonResponse("Actor changed after rest was prepared", schemaRef("StaleWriteConflictResponse")),
        "422": unsupportedSystemCapabilityResponse,
      },
    },
  "GET /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/sheet":
    {
      responses: {
        "200": jsonResponse("System actor sheet", schemaRef("SystemActorSheet")),
        "422": jsonResponse("Unsupported capability or declarative system validation failure", { anyOf: [schemaRef("UnsupportedSystemCapabilityResponse"), schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      },
    },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/heroic-inspiration/grant": {
    description: "Grants one Heroic Inspiration to a D&D actor, or transfers an overflow grant to an explicit eligible recipient when the source actor already holds it.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["expectedActorUpdatedAt"],
      properties: {
        expectedActorUpdatedAt: dateTimeSchema,
        recipientActorId: idSchema,
        expectedRecipientUpdatedAt: dateTimeSchema,
      },
    }),
    responses: {
      "200": jsonResponse("Granted or transferred Heroic Inspiration", { type: "object", additionalProperties: true }),
      "403": jsonResponse("Only an authorized GM can grant Heroic Inspiration", schemaRef("ErrorResponse")),
      "409": jsonResponse("Actor revision is stale or no recipient is eligible", { anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("ErrorResponse")] }),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/heroic-inspiration/reroll": {
    description: "Spends one Heroic Inspiration immediately after an actor d20 roll, replaces exactly the selected normal/Advantage/Disadvantage die, and links the mandatory new result to the original roll.",
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody({
      type: "object",
      additionalProperties: false,
      required: ["originalRollId", "selectedTermIndex", "selectedResultIndex", "expectedActorUpdatedAt"],
      properties: {
        originalRollId: idSchema,
        selectedTermIndex: { type: "integer", minimum: 0 },
        selectedResultIndex: { type: "integer", minimum: 0 },
        expectedActorUpdatedAt: dateTimeSchema,
      },
    }),
    responses: {
      "200": jsonResponse("Spent Heroic Inspiration and recorded the required linked reroll", { type: "object", additionalProperties: true }),
      "403": jsonResponse("Actor update or private-data permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Actor revision is stale, Inspiration was spent, or the roll is no longer immediate", { anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("ErrorResponse")] }),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/systems/{systemId}/actors/{actorId}/roll":
    {
      description: "Previews or executes a system roll. Declarative systems accept exactly rollId, expectedActorUpdatedAt, and expectedSystem and require an Idempotency-Key; the trusted runtime derives the dice and resource cost. D&D actions that consume resources or apply effects must first be stored with prepare=true, then committed by preparedPreviewKey, exact revisions, and a separate Idempotency-Key.",
      parameters: [{
        ...idempotencyKeyParameter,
        required: false,
        description: "Required for declarative system rolls and D&D prepared consequence previews and commits.",
      }],
      requestBody: jsonRequestBody(schemaRef("SystemActorRollRequest")),
      responses: {
        "200": jsonResponse(
          "Executed system actor roll",
          schemaRef("SystemActorRollResponse"),
        ),
        "409": jsonResponse("Actor changed or the requested action has a domain conflict", {
          anyOf: [schemaRef("StaleWriteConflictResponse"), schemaRef("ErrorResponse")],
        }),
        "422": jsonResponse("Unsupported capability or declarative system validation failure", { anyOf: [schemaRef("UnsupportedSystemCapabilityResponse"), schemaRef("DeclarativeRuntimeErrorResponse"), schemaRef("DeclarativeSystemStateErrorResponse")] }),
      },
    }
};
