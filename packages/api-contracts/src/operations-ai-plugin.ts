import {
  arrayOf, dateTimeSchema, idempotencyKeyParameter, jsonRequestBody, jsonResponse, type OpenApiOperation, type OpenApiParameter,
  requiredOperatorIdempotencyKeyParameter, schemaRef,
} from "./openapi-helpers.js";

const generationHeaders: OpenApiParameter[] = [
  { name: "Prefer", in: "header", schema: { type: "string" },
    description: "Use respond-async for a durable running receipt. With respond-async, wait=5, the host waits five seconds for a fast result. The maximum is ten seconds." },
  { name: "X-OTTE-Replay-Only", in: "header", schema: { type: "string", enum: ["1"] },
    description: "Check the original key and identical body without starting another generation." },
  { name: "X-OTTE-Cancel-Generation", in: "header", schema: { type: "string", enum: ["1"] },
    description: "Ask a running generation to stop using its original key and body. Send separately from a receipt check." },
];
const generationResponses = {
  "202": {
    ...jsonResponse("Generation is running. Repeat the identical POST with X-OTTE-Replay-Only set to 1.", {
      type: "object", required: ["status"], properties: { status: { type: "string", enum: ["running"] } },
    }),
    headers: { "Retry-After": { description: "Seconds before the next status check.", schema: { type: "integer" } } },
  },
  "409": jsonResponse("Stale revision, mismatched key or unconfirmed generation. Check the table before starting new work.", schemaRef("ErrorResponse")),
};

export const aiPluginOperations: Record<string, Partial<OpenApiOperation>> = {
  "GET /api/v1/campaigns/{campaignId}/ai/policy": {
    responses: {
      "200": jsonResponse("Effective installation and campaign AI policy", schemaRef("AiEffectivePolicy")),
    },
  },
  "PATCH /api/v1/campaigns/{campaignId}/ai/policy": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiPolicyUpdateRequest")),
    responses: {
      "200": jsonResponse("Updated effective campaign AI policy", schemaRef("AiEffectivePolicy")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/sign-in": {
    responses: {
      "200": jsonResponse("Whether the AI provider's own account is signed in; checking never starts a sign-in", schemaRef("AiSignInStatus")),
      "502": jsonResponse("AI provider could not be reached", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/models": {
    responses: {
      "200": jsonResponse("The models the AI provider's account can use, and which one this campaign uses", schemaRef("AiModelList")),
      "502": jsonResponse("AI provider could not be reached", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/privacy/preview": {
    requestBody: jsonRequestBody(schemaRef("AiPrivacyRequest")),
    responses: {
      "200": jsonResponse("Exact local AI operational-history category counts without hidden content", schemaRef("AiPrivacyResult")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/privacy/prune": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiPrivacyRequest")),
    responses: {
      "200": jsonResponse("Dry-run or bounded local AI operational-history pruning result", schemaRef("AiPrivacyResult")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/threads": {
    responses: {
      "200": jsonResponse(
        "Campaign AI threads",
        arrayOf(schemaRef("AiThread")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/threads": {
    parameters: [{
      ...idempotencyKeyParameter,
      required: true,
      description: "Stable turn identity. Reusing the same key, caller, campaign, and request replays the completed turn without invoking the provider or applying automatic commands twice.",
    }],
    requestBody: jsonRequestBody(schemaRef("AiThreadCreateRequest")),
    responses: {
      "200": jsonResponse(
        "Completed AI thread response",
        schemaRef("AiThreadResponse"),
      ),
      "428": jsonResponse(
        "Codex app-server ChatGPT sign-in required",
        schemaRef("AiThreadAuthRequiredResponse"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/usage": {
    responses: {
      "200": jsonResponse(
        "Campaign AI usage summary",
        schemaRef("AiUsageMetrics"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/evaluations": {
    responses: {
      "200": jsonResponse(
        "AI evaluation snapshot",
        schemaRef("AiEvaluationSnapshot"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/evaluations": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiEvaluationInput")),
    responses: {
      "200": jsonResponse(
        "Created AI evaluation run",
        schemaRef("AiEvaluationRun"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/memory": {
    responses: {
      "200": jsonResponse(
        "Visible campaign AI memory facts",
        arrayOf(schemaRef("AiMemoryFact")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/memory": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiMemoryCreateRequest")),
    responses: {
      "200": jsonResponse("Created AI memory fact", schemaRef("AiMemoryFact")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/memory/extract": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable extraction identity used to replay a completed provider-backed mutation without creating duplicate memory." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiMemoryExtractRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse(
        "Extracted memory through the configured AI provider",
        { anyOf: [schemaRef("AiMemoryExtractResponse"), schemaRef("AiStudioCompletionReceipt")] },
      ),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiThreadAuthRequiredResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/ai/tool-calls": {
    responses: {
      "200": jsonResponse(
        "Campaign AI tool calls",
        arrayOf(schemaRef("AiToolCall")),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/tool-calls/{toolCallId}/retry": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiToolCallRetryRequest")),
    responses: {
      "200": jsonResponse(
        "Campaign-scoped replay of a retryable failed AI tool call through the proposal-safe tool executor",
        schemaRef("AdminAiToolCallRetryResult"),
      ),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required; the call can still be retried", schemaRef("AiAuthRequiredResponse")),
    },
  },
  "POST /api/v1/ai/memory/{factId}/approve": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("AiMemoryRevisionRequest")),
    responses: {
      "200": jsonResponse("Approved AI memory fact", schemaRef("AiMemoryFact")),
    },
  },
  "DELETE /api/v1/ai/memory/{factId}": {
    parameters: [
      { ...idempotencyKeyParameter, required: true },
      { name: "expectedUpdatedAt", in: "query", required: true, schema: dateTimeSchema },
    ],
    responses: {
      "200": jsonResponse("Deleted AI memory fact", schemaRef("AiMemoryFact")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/session-recap": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable recap identity used to replay a completed provider-backed mutation without creating duplicate proposals or memory." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiSessionRecapRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse(
        "Created session recap proposal and memory",
        { anyOf: [schemaRef("AiSessionRecapResponse"), schemaRef("AiStudioCompletionReceipt")] },
      ),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiThreadAuthRequiredResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/encounter-design": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable encounter-design identity used to replay a completed provider-backed mutation without creating duplicate proposals." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiEncounterDesignRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse(
        "Created encounter design proposal",
        { anyOf: [schemaRef("AiEncounterDesignResponse"), schemaRef("AiStudioCompletionReceipt")] },
      ),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiThreadAuthRequiredResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/generate-map-asset": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable image-generation identity used to replay a completed request without generating or proposing the map twice." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiGenerateMapAssetRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse("Generated a stored map asset proposal", { anyOf: [schemaRef("AiGeneratedAssetProposalResponse"), schemaRef("AiStudioCompletionReceipt")] }),
      "400": jsonResponse("Invalid map generation request", schemaRef("ErrorResponse")),
      "502": jsonResponse("Image generation provider failed", schemaRef("ErrorResponse")),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiAuthRequiredResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/generate-audio-asset": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Replays a completed sound request without generating the clip or proposal again." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiGenerateAudioAssetRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse("Generated an audio asset proposal", { anyOf: [schemaRef("AiGeneratedAssetProposalResponse"), schemaRef("AiStudioCompletionReceipt")] }),
      "400": jsonResponse("Invalid sound request", schemaRef("ErrorResponse")),
      "413": jsonResponse("Audio file or storage allowance exceeded", schemaRef("ErrorResponse")),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiAuthRequiredResponse")),
      "502": jsonResponse("Audio generation failed", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/ai/generate-token-asset": {
    parameters: [{ ...idempotencyKeyParameter, required: true, description: "Stable image-generation identity used to replay a completed request without generating or proposing token art twice." }, ...generationHeaders],
    requestBody: jsonRequestBody(schemaRef("AiGenerateTokenAssetRequest")),
    responses: {
      ...generationResponses,
      "200": jsonResponse("Generated a stored token asset proposal", { anyOf: [schemaRef("AiGeneratedAssetProposalResponse"), schemaRef("AiStudioCompletionReceipt")] }),
      "400": jsonResponse("Invalid token generation request", schemaRef("ErrorResponse")),
      "502": jsonResponse("Image generation provider failed", schemaRef("ErrorResponse")),
      "428": jsonResponse("Codex app-server ChatGPT sign-in required", schemaRef("AiAuthRequiredResponse")),
    },
  },
  "GET /api/v1/plugins": {
    responses: {
      "200": jsonResponse(
        "Installed plugin catalog",
        arrayOf(schemaRef("PluginRuntimeInfo")),
      ),
    },
  },
  "POST /api/v1/plugins/install": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("PluginPackageInstallRequest")),
    responses: {
      "200": jsonResponse(
        "Registered plugin package",
        schemaRef("PluginRuntimeInfo"),
      ),
      "400": jsonResponse("Invalid package request or missing retry identity", schemaRef("ErrorResponse")),
      "403": jsonResponse("Campaign or server-admin permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Idempotency identity was reused for another package request", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/plugins/registry/sync": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("PluginRegistrySyncRequest")),
    responses: {
      "200": jsonResponse(
        "Plugin registry sync result",
        schemaRef("PluginRegistrySyncResponse"),
      ),
      "400": jsonResponse("Missing retry identity or registry generation", schemaRef("ErrorResponse")),
      "403": jsonResponse("Campaign or server-admin permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Plugin registry generation is stale", schemaRef("ErrorResponse")),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/plugins": {
    responses: {
      "200": jsonResponse(
        "Plugin catalog with campaign installation posture",
        arrayOf(schemaRef("PluginCampaignInfo")),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/plugins/manage": {
    responses: {
      "200": jsonResponse("Campaign plugin grants, outstanding work and recovery options", schemaRef("CampaignPluginReview")),
      "403": jsonResponse("Campaign plugin installation permission denied", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/plugins/{pluginId}/manage": {
    parameters: [requiredOperatorIdempotencyKeyParameter],
    requestBody: jsonRequestBody(schemaRef("CampaignPluginCommand")),
    responses: {
      "200": jsonResponse("Campaign-only plugin lifecycle receipt", schemaRef("CampaignPluginReceipt")),
      "400": jsonResponse("Invalid confirmation, revision or retry key", schemaRef("ErrorResponse")),
      "403": jsonResponse("Installation, storage or proposal permission denied", schemaRef("ErrorResponse")),
      "409": jsonResponse("Review changed or recovery unavailable", schemaRef("ErrorResponse")),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/plugins/{pluginId}/install": {
    parameters: [{ ...idempotencyKeyParameter, required: true }],
    requestBody: jsonRequestBody(schemaRef("PluginInstallRequest")),
    responses: {
      "200": jsonResponse(
        "Installed plugin grant and permission review",
        schemaRef("PluginInstallResponse"),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/plugins/{pluginId}/storage": {
    responses: {
      "200": jsonResponse(
        "Plugin storage entries visible to the caller",
        arrayOf(schemaRef("PluginStorageEntry")),
      ),
    },
  },
  "GET /api/v1/campaigns/{campaignId}/plugins/{pluginId}/storage/{key}": {
    responses: {
      "200": jsonResponse(
        "Plugin storage entry",
        schemaRef("PluginStorageEntry"),
      ),
    },
  },
  "PUT /api/v1/campaigns/{campaignId}/plugins/{pluginId}/storage/{key}": {
    requestBody: jsonRequestBody(schemaRef("PluginStorageSetRequest")),
    responses: {
      "200": jsonResponse(
        "Updated plugin storage entry",
        schemaRef("PluginStorageEntry"),
      ),
    },
  },
  "DELETE /api/v1/campaigns/{campaignId}/plugins/{pluginId}/storage/{key}": {
    responses: {
      "200": jsonResponse(
        "Deleted plugin storage key result",
        schemaRef("PluginStorageDeleteResponse"),
      ),
    },
  },
  "POST /api/v1/campaigns/{campaignId}/plugins/{pluginId}/chat-command": {
    requestBody: jsonRequestBody(schemaRef("PluginChatCommandRequest")),
    responses: {
      "200": jsonResponse(
        "Staged plugin command output as reviewable proposals",
        schemaRef("PluginChatCommandResponse"),
      ),
    },
  }
};
