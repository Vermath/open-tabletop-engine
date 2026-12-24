import type { EngineEvent, PermissionName } from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ShowMoment } from "./map-moments.js";
import type { StateStore } from "./store.js";

type Headers = FastifyRequest["headers"];

/** Session resolution stays with the application. Each registrar accepts only the checks needed by its routes. */
export interface CampaignRouteDependencies {
  store: StateStore;
  broadcast(event: EngineEvent, options?: { refreshFor?: (userId: string) => boolean }): void;
  requireCampaignPermission(
    store: StateStore, reply: FastifyReply, headers: Headers, campaignId: string, permission: PermissionName
  ): true | FastifyReply;
}

export type CurrentUserId = (store: StateStore, headers: Headers) => string | undefined;
export type RequireUser = (store: StateStore, reply: FastifyReply, headers: Headers) => string | FastifyReply;
export type RequireActiveOrganization = (
  store: StateStore, reply: FastifyReply, headers: Headers, userId: string, campaignId: string
) => true | FastifyReply;
export type RequireCampaignPermissionForUser = (
  store: StateStore, reply: FastifyReply, headers: Headers, userId: string, campaignId: string, permission: PermissionName
) => true | FastifyReply;

export interface AuthenticatedCampaignRoutes extends CampaignRouteDependencies {
  requireUser: RequireUser;
}

/** Routes whose results are also played on the map. */
export interface MomentRouteDependencies { showMoment: ShowMoment }

/** Campaign records with actor identity and active organization checks. */
export interface ContentRouteDependencies extends AuthenticatedCampaignRoutes {
  currentUserId: CurrentUserId;
  requireCampaignActiveOrganization: RequireActiveOrganization;
}
