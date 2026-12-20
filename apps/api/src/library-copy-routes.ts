import type { LibraryCopyDraft, LibraryCopyRequest } from "@open-tabletop/api-contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AssetUploadError, type ImageImportDependencies } from "./asset-upload.js";
import { commitLibraryCopy } from "./library-copy-commit.js";
import { eligibleLibraries, libraryCatalog, LibraryCopyError } from "./library-copy-catalog.js";
import { prepareLibraryCopy } from "./library-copy-plan.js";
import { badRequest, conflict } from "./route-errors.js";

type Params = { campaignId: string };

export function registerLibraryCopyRoutes(app: FastifyInstance, dependencies: ImageImportDependencies) {
  const { store, requireCampaignPermission, currentUserId } = dependencies;

  async function withLibraries(
    request: FastifyRequest<{ Params: Params }>, reply: FastifyReply, sourceId: string | undefined,
    handle: (catalog: ReturnType<typeof libraryCatalog>) => unknown,
  ) {
    reply.header("Cache-Control", "private, no-store");
    const destinationId = request.params.campaignId;
    const access = requireCampaignPermission(store, reply, request.headers, destinationId, "campaign.update");
    if (access !== true) return access;
    const userId = currentUserId(store, request.headers)!;
    try {
      const libraries = eligibleLibraries(store, userId, destinationId, sourceId);
      if (sourceId !== undefined) {
        const sourceAccess = requireCampaignPermission(store, reply, request.headers, sourceId, "campaign.update");
        if (sourceAccess !== true) return sourceAccess;
      }
      return await handle(libraryCatalog(store, userId, libraries, dependencies.maxAssetBytes));
    } catch (error) {
      if (error instanceof LibraryCopyError) return reply.code(error.status).send({ error: error.code, message: error.message });
      if (error instanceof AssetUploadError) return reply.code(error.statusCode).send(error.payload);
      throw error;
    }
  }

  app.get<{ Params: Params; Querystring: { sourceCampaignId?: string } }>("/api/v1/campaigns/:campaignId/library-copy", async (request, reply) =>
    withLibraries(request, reply, request.query.sourceCampaignId, ({ catalog }) => catalog));

  app.post<{ Params: Params; Body: LibraryCopyDraft }>("/api/v1/campaigns/:campaignId/library-copy/preview", async (request, reply) =>
    withLibraries(request, reply, request.body.sourceCampaignId, (context) => prepareLibraryCopy(store.state, context, request.body).preview));

  app.post<{ Params: Params; Body: LibraryCopyRequest }>("/api/v1/campaigns/:campaignId/library-copy", async (request, reply) =>
    withLibraries(request, reply, request.body.sourceCampaignId, async (context) => {
      const key = request.headers["idempotency-key"];
      if (typeof key !== "string" || !key.trim()) return badRequest(reply, "Copying library items requires an Idempotency-Key.");
      const draft = request.body;
      if (!draft.confirmRights || !draft.expectedUpdatedAt) return badRequest(reply, "Check the destination and confirm permission to copy this material.");
      const plan = prepareLibraryCopy(store.state, context, draft);
      if (plan.preview.fingerprint !== draft.fingerprint) return conflict(reply, "That review has changed. Preview the selection again.");
      const result = await commitLibraryCopy(dependencies, request, plan, () => {
        const current = eligibleLibraries(store, context.userId, request.params.campaignId, draft.sourceCampaignId);
        const catalog = libraryCatalog(store, context.userId, current, dependencies.maxAssetBytes);
        if (prepareLibraryCopy(store.state, catalog, draft).preview.fingerprint !== draft.fingerprint) {
          throw new LibraryCopyError(409, "The selection changed during image processing. Review again.");
        }
      });
      return reply.code(201).send(result);
    }));
}
