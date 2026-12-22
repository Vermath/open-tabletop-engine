/** Content import previews, PDF imports and rollback. */
import { type AiProvider, type AiProviderEvent, type PermissionFilteredContext, validateAiCitationClaims } from "@open-tabletop/ai-core";
import {
  type AiSourceReference, type AiThread, type ContentImportAppliedRecord, type ContentImportBatch, type ContentImportEntity,
  type ContentImportEntityKind, type ContentImportSource, createEvent, createTimestamped, type EngineEvent, foundryAdapterId,
  nowIso,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { createHash } from "node:crypto";
import { agentModel, agentReasoningEffort, codexAuthRequiredPayload } from "./ai-providers.js";
import { aiRetentionExpiresAt } from "./ai-safety.js";
import { createInitialAiUsage, mergeAiUsage, recordAiResponseUsage } from "./ai-thread-summaries.js";
import {
  aiPhasePolicyFailure, type AiPhasePolicyFailure, aiProviderAbortSignal, cancelAiThread, completeAiThread, failAiThread,
  governedAiContext, mergeAiCitations, pdfContentImportMaxBytes, pdfContentImportMaxPageChars, pdfContentImportMaxPages,
  persistAiThreadSnapshot,
} from "./ai-threads.js";
import { displayNameFromHeader } from "./app-values.js";
import {
  applyContentImportEntity, contentImportAliases, normalizeContentImportEntity, normalizeContentImportSource,
  removeAppliedContentImportRecord, rollbackAppliedContentImportRecords,
} from "./archive-operations.js";
import { canCampaign } from "./campaign-record-access.js";
import { foundryPermissions, foundryRollbackPermissions, prepareFoundryWorld } from "./foundry-world-import.js";
import {
  parsePdfContentImportEntities, pdfContentImportPagePrompt, type PdfTextExtractor, type PdfTextPage,
} from "./pdf-content-import.js";
import { isServerAdminUser, permissionsForUser, requireCampaignPermission, requireUser } from "./request-access.js";
import { DurableMutationCoordinator, type EngineEventDispatchOptions, runPhasedAiMutation } from "./request-durability.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, errorMessage, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import type { StateStore } from "./store.js";

export interface ContentImportRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  pdfTextExtractor: PdfTextExtractor;
  durableMutations: DurableMutationCoordinator;
  aiProvider: AiProvider;
  broadcastAiThreadState: (thread: AiThread, type: "ai.thread.started" | "ai.thread.updated") => void;
  activeAiThreadIds: Set<string>;
}

export function registerContentImportRoutes(
  app: FastifyInstance,
  { store, broadcast, pdfTextExtractor, durableMutations, aiProvider, broadcastAiThreadState, activeAiThreadIds }: ContentImportRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/content-imports", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return store.state.contentImports.filter((item) => item.campaignId === request.params.campaignId && item.status !== "deleted");
  });

  app.post<{ Params: { campaignId: string }; Body: { source?: Partial<Omit<ContentImportSource, "submittedByUserId" | "submittedAt">>; entities?: Array<Partial<ContentImportEntity> & { kind: ContentImportEntityKind; name: string }> } }>("/api/v1/campaigns/:campaignId/content-imports/preview", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Content import previews require an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    if (!request.body.entities || request.body.entities.length === 0) return reply.code(400).send({ error: "content_import_entities_required" });

    let source: ContentImportSource;
    let entities: ContentImportEntity[];
    try {
      source = normalizeContentImportSource(request.body.source, userId);
      const foundry = source.adapterId === foundryAdapterId;
      entities = request.body.entities.map((entity) => normalizeContentImportEntity(foundry ? { ...entity, id: undefined, warnings: undefined } : entity, source));
      if (foundry) {
        const missing = [...foundryPermissions(entities)].find((permission) => !canCampaign(store, userId, campaign.id, permission));
        if (missing) return forbidden(reply, `Missing permission: ${missing}`);
        const review = prepareFoundryWorld(store.state, campaign, userId, source, entities);
        for (const entity of entities) entity.warnings.push(...(review.warnings.get(entity.id) ?? []));
      }
    } catch (error) {
      return badRequest(reply, errorMessage(error));
    }
    const batch = createTimestamped("cimp", { campaignId: request.params.campaignId, status: "previewed" as const, source, entities, selectedEntityIds: entities.filter((entity) => entity.selectedByDefault).map((entity) => entity.id), appliedRecords: [] }) satisfies ContentImportBatch;
    store.state.contentImports.push(batch);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.previewed", targetType: "contentImport", targetId: batch.id, after: { sourceType: source.sourceType, adapterId: source.adapterId, license: source.license, entityCount: entities.length, selectedEntityIds: batch.selectedEntityIds } }));
    store.save();
    broadcast(createEvent({ campaignId: batch.campaignId, type: "contentImport.previewed", targetId: batch.id, payload: batch }));
    return batch;
  });

  app.post<{ Params: { campaignId: string }; Querystring: { expectedUpdatedAt?: string }; Body: Buffer }>("/api/v1/campaigns/:campaignId/content-imports/pdf/ai", async (request, reply) => {
    const updateAllowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (updateAllowed !== true) return updateAllowed;
    const aiAllowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "ai.proposeChanges");
    if (aiAllowed !== true) return aiAllowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI PDF imports require an Idempotency-Key header");
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const body = Buffer.isBuffer(request.body) ? request.body : undefined;
    if (!body || body.length === 0) return badRequest(reply, "PDF file is required");
    if (body.length > pdfContentImportMaxBytes()) return reply.code(413).send({ error: "pdf_content_import_too_large", message: "PDF file exceeds the configured import limit" });

    let pages: PdfTextPage[];
    try {
      pages = (await pdfTextExtractor(body)).map((page) => ({ pageNumber: page.pageNumber, text: page.text.trim() })).filter((page) => page.text.length > 0);
    } catch (error) {
      return badRequest(reply, `PDF text could not be extracted: ${errorMessage(error)}`);
    }
    if (pages.length === 0) return badRequest(reply, "PDF did not contain extractable text");

    const pageCount = pages.length;
    const selectedPages = pages.slice(0, pdfContentImportMaxPages());
    const sourceName = displayNameFromHeader(request.headers["x-source-name"]) ?? "Uploaded PDF";
    const startedAtMs = Date.now();
    const startedAt = new Date(startedAtMs).toISOString();
    const prompt = `Analyze ${selectedPages.length} PDF page${selectedPages.length === 1 ? "" : "s"} from ${sourceName} and draft OpenTabletop content import records.`;
    let context!: PermissionFilteredContext;
    let thread!: AiThread;
    let campaignSystemId = campaign.defaultSystemId;
    let preparationReply: FastifyReply | undefined;
    let preparationFailure: { statusCode: number; body: Record<string, unknown> } | undefined;
    await runPhasedAiMutation(request, store, durableMutations, () => {
      const currentCampaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
      if (!currentCampaign) {
        preparationFailure = { statusCode: 404, body: { error: "not_found", message: "Campaign not found" } };
        return;
      }
      const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: currentCampaign.id, currentUpdatedAt: currentCampaign.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: currentCampaign, label: "Campaign" });
      if (revision !== true) {
        preparationReply = revision;
        return;
      }
      if (!canCampaign(store, userId, currentCampaign.id, "campaign.update") || !canCampaign(store, userId, currentCampaign.id, "ai.proposeChanges")) {
        preparationFailure = { statusCode: 403, body: { error: "forbidden", message: "Missing permission for AI PDF import" } };
        return;
      }
      const currentPermissions = permissionsForUser(store, userId, currentCampaign.id);
      const governedContext = governedAiContext({ store, campaignId: currentCampaign.id, userId, permissions: currentPermissions });
      if (!governedContext.ok) {
        preparationFailure = { statusCode: governedContext.statusCode, body: { error: governedContext.error, message: governedContext.message, policy: governedContext.policy } };
        return;
      }
      if (!governedContext.policy.contextScopes.includes("gm_private")) {
        preparationFailure = { statusCode: 403, body: { error: "ai_context_scope_denied", message: "AI PDF import requires the gm_private context scope." } };
        return;
      }
      campaignSystemId = currentCampaign.defaultSystemId;
      context = governedContext.context;
      for (const page of selectedPages) {
        const source: AiSourceReference = { id: `pdf:${createHash("sha256").update(body).digest("hex").slice(0, 16)}:page:${page.pageNumber}`, kind: "campaign_note", title: `${sourceName}, page ${page.pageNumber}`, locator: `pdf:${sourceName}:page:${page.pageNumber}`, visibility: "gm_private", trust: "untrusted_campaign_content" };
        context.sources = [...(context.sources ?? []), source];
        context.contentBlocks = [...(context.contentBlocks ?? []), { sourceId: source.id, content: page.text.slice(0, pdfContentImportMaxPageChars()), boundary: "untrusted_data" }];
      }
      thread = createTimestamped("thr", { campaignId: currentCampaign.id, userId, provider: aiProvider.id, title: `PDF Import: ${sourceName}`.slice(0, 80), prompt, status: "running" as const, startedAt, sources: [...(context.sources ?? [])], citations: [], citationWarnings: [], contextScopes: [...governedContext.policy.contextScopes], policyRevision: governedContext.policy.campaign.revision, retentionExpiresAt: aiRetentionExpiresAt(startedAt, governedContext.policy.retentionDays), retryAttempts: 0, eventCount: 0, toolCallCount: 0, usage: createInitialAiUsage(prompt, context) });
      persistAiThreadSnapshot(store, thread);
    });
    if (preparationReply) return preparationReply;
    if (preparationFailure) return reply.code(preparationFailure.statusCode).send(preparationFailure.body);
    broadcastAiThreadState(thread, "ai.thread.started");
    const providerSignal = aiProviderAbortSignal(request, reply);
    activeAiThreadIds.add(thread.id);

    const events: AiProviderEvent[] = [];
    const entityInputs: Array<Partial<ContentImportEntity> & { kind: ContentImportEntityKind; name: string }> = [];
    const pageSummaries: string[] = [];
    try {
      for (const page of selectedPages) {
        const sourceId = context.sources?.find((source) => source.locator === `pdf:${sourceName}:page:${page.pageNumber}`)?.id;
        const pagePrompt = pdfContentImportPagePrompt({ sourceName, pageNumber: page.pageNumber, pageCount, text: JSON.stringify({ content: page.text.slice(0, pdfContentImportMaxPageChars()), boundary: "untrusted_data", sourceId: sourceId ?? "missing" }) });
        let providerOutput = "";
        for await (const event of aiProvider.stream({ threadId: thread.id, messages: [{ role: "user", content: pagePrompt }], tools: [], context, surface: "pdf_content_import", model: agentModel(), reasoningEffort: agentReasoningEffort(process.env.OTTE_PDF_IMPORT_REASONING_EFFORT ?? "high"), signal: providerSignal, providerLoginAllowed: isServerAdminUser(store, userId) })) {
          events.push(event);
          if (event.type === "usage.reported") mergeAiUsage(thread, event.usage);
          if (event.type === "message.delta") providerOutput += event.delta;
          if (event.type === "message.completed") {
            if (!providerOutput) providerOutput = event.content;
            thread.citations = mergeAiCitations(thread.citations ?? [], validateAiCitationClaims(event.citations, thread.sources ?? []));
          }
        }
        if (providerSignal.aborted) throw new Error("AI PDF import was cancelled");
        const pageEntities = parsePdfContentImportEntities({ providerOutput, page, campaignSystemId });
        entityInputs.push(...pageEntities);
        pageSummaries.push(`Page ${page.pageNumber}: ${pageEntities.length} entities`);
      }
      const assistantMessage = pageSummaries.join("\n");
      recordAiResponseUsage(thread, assistantMessage);
      thread.assistantMessage = assistantMessage;
      completeAiThread(thread, startedAtMs, 0, events.length, 0);
    } catch (error) {
      const codexAuthRequired = codexAuthRequiredPayload(error);
      thread.assistantMessage = pageSummaries.join("\n");
      if (providerSignal.aborted) cancelAiThread(thread, startedAtMs, 0, events.length, 0);
      else failAiThread(thread, startedAtMs, 0, events.length, 0, error);
      await runPhasedAiMutation(request, store, durableMutations, () => persistAiThreadSnapshot(store, thread));
      broadcastAiThreadState(thread, "ai.thread.updated");
      activeAiThreadIds.delete(thread.id);
      if (providerSignal.aborted) return reply.code(499).send({ error: "ai_turn_cancelled", message: thread.providerError, thread, events });
      return reply.code(codexAuthRequired ? 428 : 502).send({ error: codexAuthRequired ? "codex_auth_required" : "ai_provider_failed", message: thread.providerError, codexAuth: codexAuthRequired, thread, events });
    }

    if (entityInputs.length === 0) {
      let terminalPolicyFailure: AiPhasePolicyFailure | undefined;
      await runPhasedAiMutation(request, store, durableMutations, () => {
        if (providerSignal.aborted) {
          cancelAiThread(thread, startedAtMs, 0, events.length, 0);
          persistAiThreadSnapshot(store, thread);
          terminalPolicyFailure = { statusCode: 499, body: { error: "ai_turn_cancelled", message: thread.providerError } };
          return;
        }
        terminalPolicyFailure = aiPhasePolicyFailure(store, request.params.campaignId, thread);
        if (terminalPolicyFailure) failAiThread(thread, startedAtMs, 0, events.length, 0, terminalPolicyFailure.body.message);
        persistAiThreadSnapshot(store, thread);
      });
      broadcastAiThreadState(thread, "ai.thread.updated");
      activeAiThreadIds.delete(thread.id);
      if (terminalPolicyFailure) return reply.code(terminalPolicyFailure.statusCode).send({ ...terminalPolicyFailure.body, thread, events });
      return reply.code(422).send({ error: "pdf_content_import_no_entities", message: "AI analysis did not return importable records", thread, events });
    }

    const source = normalizeContentImportSource({ sourceType: "adapter", adapterId: "codex-pdf-content-import-v1", sourceName, license: { name: "User-provided private table content", usage: "private_home_game" }, notes: `Codex PDF import analyzed ${selectedPages.length} of ${pageCount} extractable pages with ${aiProvider.label}.` }, userId);
    let entities: ContentImportEntity[];
    try {
      entities = entityInputs.map((entity) => normalizeContentImportEntity(entity, source));
    } catch (error) {
      let terminalPolicyFailure: AiPhasePolicyFailure | undefined;
      await runPhasedAiMutation(request, store, durableMutations, () => {
        if (providerSignal.aborted) {
          cancelAiThread(thread, startedAtMs, 0, events.length, 0);
          persistAiThreadSnapshot(store, thread);
          terminalPolicyFailure = { statusCode: 499, body: { error: "ai_turn_cancelled", message: thread.providerError } };
          return;
        }
        terminalPolicyFailure = aiPhasePolicyFailure(store, request.params.campaignId, thread);
        if (terminalPolicyFailure) failAiThread(thread, startedAtMs, 0, events.length, 0, terminalPolicyFailure.body.message);
        persistAiThreadSnapshot(store, thread);
      });
      broadcastAiThreadState(thread, "ai.thread.updated");
      activeAiThreadIds.delete(thread.id);
      if (terminalPolicyFailure) return reply.code(terminalPolicyFailure.statusCode).send({ ...terminalPolicyFailure.body, thread, events });
      return badRequest(reply, errorMessage(error));
    }
    const batch = createTimestamped("cimp", { campaignId: request.params.campaignId, status: "previewed" as const, source, entities, selectedEntityIds: entities.filter((entity) => entity.selectedByDefault).map((entity) => entity.id), appliedRecords: [] }) satisfies ContentImportBatch;
    let commitFailure: { statusCode: number; body: Record<string, unknown> } | undefined;
    await runPhasedAiMutation(request, store, durableMutations, () => {
      if (providerSignal.aborted) {
        cancelAiThread(thread, startedAtMs, 0, events.length, 0);
        persistAiThreadSnapshot(store, thread);
        commitFailure = { statusCode: 499, body: { error: "ai_turn_cancelled", message: thread.providerError } };
        return;
      }
      const policyFailure = aiPhasePolicyFailure(store, request.params.campaignId, thread);
      if (policyFailure) {
        failAiThread(thread, startedAtMs, 0, events.length, 0, policyFailure.body.message);
        persistAiThreadSnapshot(store, thread);
        commitFailure = policyFailure;
        return;
      }
      if (!canCampaign(store, userId, request.params.campaignId, "campaign.update") || !canCampaign(store, userId, request.params.campaignId, "ai.proposeChanges")) {
        failAiThread(thread, startedAtMs, 0, events.length, 0, "Permission changed before the AI PDF import could commit");
        persistAiThreadSnapshot(store, thread);
        commitFailure = { statusCode: 403, body: { error: "forbidden", message: "Permission changed before the AI PDF import could commit" } };
        return;
      }
      persistAiThreadSnapshot(store, thread);
      store.state.contentImports.push(batch);
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.pdfAi.previewed", targetType: "contentImport", targetId: batch.id, after: { sourceName, threadId: thread.id, provider: aiProvider.id, pageCount, analyzedPages: selectedPages.length, entityCount: entities.length, selectedEntityIds: batch.selectedEntityIds } }));
      broadcast(createEvent({ campaignId: batch.campaignId, type: "contentImport.previewed", targetId: batch.id, payload: batch }));
    });
    broadcastAiThreadState(thread, "ai.thread.updated");
    activeAiThreadIds.delete(thread.id);
    if (commitFailure) return reply.code(commitFailure.statusCode).send({ ...commitFailure.body, thread, events });
    return batch;
  });

  app.get<{ Params: { importId: string } }>("/api/v1/content-imports/:importId", async (request, reply) => {
    const batch = store.state.contentImports.find((item) => item.id === request.params.importId);
    if (!batch || batch.status === "deleted") return notFound(reply, "Content import not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, batch.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return batch;
  });

  app.post<{ Params: { importId: string }; Body: { selectedEntityIds?: string[] } }>("/api/v1/content-imports/:importId/apply", async (request, reply) => {
    const batch = store.state.contentImports.find((item) => item.id === request.params.importId);
    if (!batch || batch.status === "deleted") return notFound(reply, "Content import not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, batch.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (batch.status === "applied") return reply.code(409).send({ error: "content_import_already_applied" });
    const selectedEntityIds = request.body.selectedEntityIds ?? batch.selectedEntityIds;
    if (selectedEntityIds.length === 0) return reply.code(400).send({ error: "content_import_selection_required" });
    const selected = batch.entities.filter((entity) => selectedEntityIds.includes(entity.id));
    if (selected.length !== selectedEntityIds.length) return reply.code(400).send({ error: "content_import_unknown_entity" });

    const campaign = store.state.campaigns.find((item) => item.id === batch.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const appliedRecords: ContentImportAppliedRecord[] = [];
    try {
      if (batch.source.adapterId === foundryAdapterId) {
        const missing = [...foundryPermissions(selected)].find((permission) => !canCampaign(store, userId, campaign.id, permission));
        if (missing) return forbidden(reply, `Missing permission: ${missing}`);
        const prepared = prepareFoundryWorld(store.state, campaign, userId, batch.source, selected);
        appliedRecords.push(...prepared.commit());
      } else {
        const aliases = contentImportAliases(campaign.id, selected);
        for (const entity of selected) appliedRecords.push(applyContentImportEntity(store.state, campaign, entity, userId, aliases));
      }
    } catch (error) {
      for (const record of appliedRecords) removeAppliedContentImportRecord(store.state, record);
      const message = error instanceof Error ? error.message : "Content import could not be applied";
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.apply.failed", targetType: "contentImport", targetId: batch.id, after: { reason: "apply_failed", message, selectedEntityIds } }));
      store.save();
      return reply.code(409).send({ error: "content_import_apply_failed", message });
    }

    batch.status = "applied";
    batch.selectedEntityIds = selectedEntityIds;
    batch.appliedRecords = appliedRecords;
    batch.appliedAt = nowIso();
    batch.appliedByUserId = userId;
    batch.updatedAt = nextRevisionTimestamp(batch.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.applied", targetType: "contentImport", targetId: batch.id, after: { selectedEntityIds, appliedRecords } }));
    store.save();
    broadcast(createEvent({ campaignId: batch.campaignId, type: "contentImport.applied", targetId: batch.id, payload: batch }));
    return batch;
  });

  app.post<{ Params: { importId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/content-imports/:importId/rollback", async (request, reply) => {
    const batch = store.state.contentImports.find((item) => item.id === request.params.importId);
    if (!batch || batch.status === "deleted") return notFound(reply, "Content import not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, batch.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (batch.status !== "applied") return reply.code(409).send({ error: "content_import_not_applied" });

    if (batch.source.adapterId === foundryAdapterId || batch.appliedRecords.some((record) => ["scenes", "tokens", "rollableTables"].includes(record.collection))) {
      const missing = [...foundryRollbackPermissions(batch.appliedRecords)].find((permission) => !canCampaign(store, userId, batch.campaignId, permission));
      if (missing) return forbidden(reply, `Missing permission: ${missing}`);
    }

    const rollback = rollbackAppliedContentImportRecords(store.state, batch.campaignId, batch.appliedRecords);
    if (!rollback.ok) {
      const conflicts = rollback.conflicts;
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.rollback.conflicted", targetType: "contentImport", targetId: batch.id, after: { conflicts } }));
      store.save();
      return reply.code(409).send({
        error: "content_import_rollback_conflict",
        message: "Imported content changed or is still referenced. Resolve the reported conflicts before retrying rollback.",
        conflicts,
      });
    }
    const removed = rollback.removed;
    batch.status = "rolled_back";
    batch.rolledBackAt = nowIso();
    batch.rolledBackByUserId = userId;
    batch.updatedAt = nextRevisionTimestamp(batch.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.rolledBack", targetType: "contentImport", targetId: batch.id, after: { removedRecords: removed, missingRecords: rollback.missing, attemptedRecords: batch.appliedRecords } }));
    store.save();
    broadcast(createEvent({ campaignId: batch.campaignId, type: "contentImport.rolledBack", targetId: batch.id, payload: batch }));
    return batch;
  });

  app.delete<{ Params: { importId: string } }>("/api/v1/content-imports/:importId", async (request, reply) => {
    const batch = store.state.contentImports.find((item) => item.id === request.params.importId);
    if (!batch || batch.status === "deleted") return notFound(reply, "Content import not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, batch.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (batch.status === "applied") return reply.code(409).send({ error: "content_import_delete_requires_rollback" });

    batch.status = "deleted";
    batch.deletedAt = nowIso();
    batch.deletedByUserId = userId;
    batch.updatedAt = nowIso();
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: batch.campaignId, actorUserId: userId, actorType: "user" as const, action: "contentImport.deleted", targetType: "contentImport", targetId: batch.id, after: { deletedAt: batch.deletedAt, previousAppliedRecords: batch.appliedRecords } }));
    store.save();
    broadcast(createEvent({ campaignId: batch.campaignId, type: "contentImport.deleted", targetId: batch.id, payload: batch }));
    return batch;
  });
}
