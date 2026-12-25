import type { Campaign, Item } from "@open-tabletop/core";
import type { FastifyReply } from "fastify";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest } from "./route-errors.js";
import { normalizeNonEmptyString } from "./route-input.js";
import type { StateStore } from "./store.js";

type RevisionResourceType =
  | "actor" | "calculation_override" | "campaign" | "campaign_invite" | "campaign_member" | "campaign_session"
  | "card_deck" | "character_transfer" | "combat" | "content_import" | "encounter" | "fog_preset" | "item" | "journal" | "organization"
  | "organization_member" | "plugin_storage" | "rollable_table" | "rulebook" | "scene" | "token" | "user" | "world_record" | "world_relation";

interface CurrentRevision {
  resourceType: RevisionResourceType;
  resourceId: string;
  currentUpdatedAt: string;
  current: unknown;
}

export function requireExpectedRevision(
  reply: FastifyReply,
  input: CurrentRevision & { expectedUpdatedAt: unknown; label: string }
): true | FastifyReply {
  const expectedUpdatedAt = normalizeNonEmptyString(input.expectedUpdatedAt);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    return badRequest(reply, `${input.label} expectedUpdatedAt must be a valid date-time`);
  }
  if (expectedUpdatedAt !== input.currentUpdatedAt) {
    return staleWriteConflict(reply, { ...input, expectedUpdatedAt });
  }
  return true;
}

export function staleWriteConflict(reply: FastifyReply, input: CurrentRevision & { expectedUpdatedAt: string }): FastifyReply {
  const label = input.resourceType === "user" ? "Profile" : input.resourceType === "journal" ? "Journal entry"
    : input.resourceType.charAt(0).toUpperCase() + input.resourceType.slice(1).replaceAll("_", " ");
  return reply.code(409).send({
    error: "conflict",
    code: "stale_write",
    message: `${label} changed after this action was prepared. Review the latest state and retry.`,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    expectedUpdatedAt: input.expectedUpdatedAt,
    currentUpdatedAt: input.currentUpdatedAt,
    current: input.current
  });
}

export function advanceCampaignAggregateRevision(store: StateStore, campaignId: string): Campaign | undefined {
  const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId);
  if (campaign) campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
  return campaign;
}

/** Compare all current revisions, including items added or removed since the preview. */
export function ownedItemRevisionMismatch(
  items: readonly Item[],
  expected: Record<string, string>
): { id: string; name: string; updatedAt?: string } | undefined {
  const currentIds = new Set<string>();
  for (const item of items) {
    currentIds.add(item.id);
    if (expected[item.id] !== item.updatedAt) return { id: item.id, name: item.name, updatedAt: item.updatedAt };
  }
  const removedId = Object.keys(expected).find((id) => !currentIds.has(id));
  return removedId ? { id: removedId, name: "An attached item" } : undefined;
}

/** An action can cover a subset of campaign records. Missing or newer references invalidate it. */
export function matchesCampaignRevisions(
  records: readonly { id: string; campaignId: string; updatedAt: string }[],
  campaignId: string,
  expected: Readonly<Record<string, string>>
): boolean {
  const pending = new Set(Object.keys(expected));
  if (!pending.size) return true;
  for (const record of records) {
    if (record.campaignId !== campaignId || !pending.delete(record.id)) continue;
    if (record.updatedAt !== expected[record.id]) return false;
    if (!pending.size) return true;
  }
  return false;
}
