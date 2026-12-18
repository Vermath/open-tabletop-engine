import { createId, nowIso, tokenCenter, type StoredTableRule, type StoredTableRulePrompt } from "@open-tabletop/core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CurrentUserId } from "./campaign-route-types.js";
import { foregroundContains } from "./scene-foreground.js";
import { receiveTrigger, saveRules, suspended, type RuleRuntime } from "./table-rules.js";
import { playerToken } from "./table-rules-preview.js";
import { tableToolsForUser } from "./table-tools.js";
import type { StateStore } from "./store.js";

/** Explicit interactive routes only. Imports, proposals, rule effects, background
 * jobs and plugin traffic do not start another round of matching. */
const watch = new Map<string, "scene" | "move" | "door" | "round" | "clock">([
  ["PATCH /api/v1/scenes/:sceneId", "scene"],
  ["POST /api/v1/scenes/:sceneId/levels", "scene"],
  ["POST /api/v1/campaign-sessions/:sessionId/start", "scene"],
  ["POST /api/v1/campaigns/:campaignId/audio/cue", "scene"],
  ["PATCH /api/v1/scenes/:sceneId/walls/:wallId", "door"],
  ["PATCH /api/v1/tokens/:tokenId", "move"],
  ["POST /api/v1/scenes/:sceneId/tokens/move", "move"],
  ["POST /api/v1/campaigns/:campaignId/combats", "round"],
  ["POST /api/v1/campaigns/:campaignId/combats/start", "round"],
  ["PATCH /api/v1/combats/:combatId", "round"],
  ["POST /api/v1/campaigns/:campaignId/table-tools", "clock"],
]);

type Match = () => StoredTableRulePrompt | undefined;
interface Source {
  channel: "scene" | "move" | "door" | "round" | "clock";
  campaignId: string;
  sceneId?: string;
  wallId?: string;
  clockId?: string;
  tokenIds: Set<string>;
}

function sourceFor(store: StateStore, request: FastifyRequest): Source | undefined {
  const channel = watch.get(request.method + " " + request.routeOptions.url);
  if (!channel) return;
  const { state } = store;
  const { campaignId, sceneId, sessionId, combatId, tokenId, wallId } = request.params as Record<string, string>;
  const body = request.body as { action?: string; id?: string; changes?: Array<{ tokenId: string }> } | undefined;
  if (channel === "clock" && body?.action !== "clock.set") return;
  const map = sceneId ?? (tokenId && state.tokens.find((row) => row.id === tokenId)?.sceneId);
  const campaign = campaignId ?? (map && state.scenes.find((row) => row.id === map)?.campaignId)
    ?? (sessionId && state.campaignSessions.find((row) => row.id === sessionId)?.campaignId)
    ?? (combatId && state.combats.find((row) => row.id === combatId)?.campaignId);
  if (!campaign) return;
  const tokenIds = new Set<string>();
  if (tokenId) tokenIds.add(tokenId);
  if (channel === "move" && Array.isArray(body?.changes)) {
    for (const change of body.changes) if (typeof change?.tokenId === "string") tokenIds.add(change.tokenId);
  }
  return { channel, campaignId: campaign, sceneId: map, tokenIds, wallId, clockId: body?.id };
}

function captureEdge(store: StateStore, rule: StoredTableRule, source: Source): Match | undefined {
  const { trigger } = rule;
  const { campaignId, channel } = source;
  const prompt = (reason: string, sourceId: string, sourceRevision?: string): StoredTableRulePrompt => ({
    id: createId("rule_prompt"), ruleId: rule.id, reason: reason.slice(0, 1000), occurredAt: nowIso(), sourceId, sourceRevision,
  });
  if (channel === "round" && trigger.kind === "round") {
    const matches = () => store.state.combats.filter((item) => item.campaignId === campaignId && item.active && item.round === trigger.round);
    const prior = new Set(matches().map((row) => row.id));
    return () => {
      const combat = matches().find((row) => !prior.has(row.id));
      if (combat) return prompt("Round " + trigger.round + " began", combat.id);
    };
  }
  if (channel === "clock" && trigger.kind === "clock" && trigger.clockId === source.clockId) {
    const clock = () => store.state.tableClocks.find((row) => row.campaignId === campaignId && row.id === trigger.clockId);
    const before = clock();
    if (!before || before.filled === before.segments) return;
    return () => {
      const current = clock();
      if (current && current.filled === current.segments) return prompt(current.label + " filled", current.id, current.updatedAt);
    };
  }
  if (!("sceneId" in trigger)) return;
  const scene = () => store.state.scenes.find((row) => row.campaignId === campaignId && row.id === trigger.sceneId);
  const before = scene();
  if (!before) return;
  if (trigger.kind === "scene" && channel === "scene" && !before.active) {
    return () => {
      const current = scene();
      if (current?.active) return prompt(current.name + " went live", current.id);
    };
  }
  if (!before.active || before.id !== source.sceneId) return;
  if (trigger.kind === "door" && channel === "door" && source.wallId === trigger.wallId) {
    const door = () => scene()?.walls.find((row) => row.id === trigger.wallId && row.kind === "door");
    const previous = door();
    if (!previous || previous.open) return;
    return () => {
      const current = door();
      if (current?.open) return prompt("Door opened on " + before.name, current.id);
    };
  }
  if (trigger.kind !== "area" || channel !== "move") return;
  const area = before.foregroundTiles?.find((row) => row.id === trigger.tileId);
  if (!area) return;
  // Only changed tokens that genuinely moved from outside to inside. A batch
  // entering one doorway triggers its rule once, regardless of party size.
  const outside = new Map(store.state.tokens.filter((token) => source.tokenIds.has(token.id) && token.sceneId === before.id
    && !foregroundContains(area, tokenCenter(token)) && playerToken(store, campaignId, token))
    .map((token) => [token.id, { x: token.x, y: token.y }]));
  if (!outside.size) return;
  return () => {
    for (const token of store.state.tokens) {
      const old = outside.get(token.id);
      if (!old || token.sceneId !== before.id || (old.x === token.x && old.y === token.y)) continue;
      if (foregroundContains(area, tokenCenter(token)) && playerToken(store, campaignId, token)) {
        return prompt(token.name + " entered " + area.label, token.id);
      }
    }
  };
}

interface Observation { userId: string; source: Source; revision: string; matches: Match[] }

/** The request's durable mutation gate is already held here. Capture targeted
 * source values, then evaluate all edges before applying any resulting effects.
 * A failed flush rolls back both the original command and all effects. */
export function registerTableRuleObservation(app: FastifyInstance, runtime: RuleRuntime & { currentUserId: CurrentUserId }) {
  const { store } = runtime;
  const observations = new WeakMap<FastifyRequest, Observation>();
  app.addHook("preHandler", async (request) => {
    if (!store.state.tableRules.length) return;
    const source = sourceFor(store, request);
    if (!source) return;
    const { campaignId } = source;
    const board = store.state.tableRules.find((row) => row.campaignId === campaignId);
    if (!board || board.paused || suspended(store, campaignId)) return;
    const userId = runtime.currentUserId(store, request.headers);
    if (!userId || !store.state.members.some((row) => row.campaignId === campaignId && row.userId === userId
      && ["owner", "gm", "assistant_gm", "player"].includes(row.role))) return;
    const matches = board.rules.flatMap((rule) => rule.authorization ? captureEdge(store, rule, source) ?? [] : []);
    if (matches.length) observations.set(request, { userId, source, revision: board.updatedAt, matches });
  });

  app.addHook("preSerialization", async (request, reply, payload) => {
    const observation = observations.get(request);
    if (!observation) return payload;
    observations.delete(request);
    if (reply.statusCode < 200 || reply.statusCode >= 300 || reply.hasHeader("Idempotency-Replayed")) return payload;
    const { source: { campaignId, channel }, userId, matches, revision } = observation;
    const board = store.state.tableRules.find((item) => item.campaignId === campaignId);
    if (!board || board.updatedAt !== revision || board.paused || suspended(store, campaignId)) return payload;
    const matchesNow = matches.flatMap((match) => match() ?? []);
    let changed = false;
    for (const prompt of matchesNow) {
      const rule = board.rules.find((item) => item.id === prompt.ruleId);
      if (rule?.authorization && receiveTrigger(runtime, board, rule, prompt)) changed = true;
    }
    if (!changed) return payload;
    saveRules(runtime, board);
    // A clock can advance a different clock. Include that result in the same
    // seat-specific reply so the caller does not undo the realtime update.
    return channel === "clock" ? tableToolsForUser(store.state, campaignId, userId) : payload;
  });
}
