import { createHash } from "node:crypto";
import {
  createEvent, createTimestamped, hasPermission,
  type Actor, type DiceRoll, type EngineEvent, type PartyRollChoice, type PartyRollRecipient,
  type PartyRollRequest, type PermissionName, type StoredPartyRollRequest,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { partyRollCommand, partyRollFingerprint } from "./party-roll-command.js";
import type { StateStore } from "./store.js";

type Headers = FastifyRequest["headers"];
interface PartyRollDependencies {
  store: StateStore;
  requirePermission(reply: FastifyReply, headers: Headers, campaignId: string, permission: PermissionName): true | FastifyReply;
  currentUserId(headers: Headers): string;
  nextRevisionTimestamp(current: string): string;
  quickRolls(actor: Actor): Array<{ id: string; label: string; formula: string }>;
  broadcast(event: EngineEvent): void;
}

function permitted(store: StateStore, userId: string, campaignId: string, permission: PermissionName): boolean {
  return hasPermission({ userId, campaignId, permission, members: store.state.members, grants: store.state.permissionGrants });
}

function seat(store: StateStore, userId: string, campaignId: string) {
  return store.state.members.find((member) => member.userId === userId && member.campaignId === campaignId);
}

function managesRequests(store: StateStore, userId: string, campaignId: string): boolean {
  const role = seat(store, userId, campaignId)?.role;
  return (role === "owner" || role === "gm" || role === "assistant_gm") && permitted(store, userId, campaignId, "combat.manage");
}

function eligibleCharacter(store: StateStore, actor: Actor): actor is Actor & { ownerUserId: string } {
  const owner = actor.ownerUserId;
  return actor.type === "character" && Boolean(owner && store.state.users.some((user) => user.id === owner && !user.disabledAt)
    && seat(store, owner, actor.campaignId)?.role === "player"
    && permitted(store, owner, actor.campaignId, "actor.read") && permitted(store, owner, actor.campaignId, "dice.roll"));
}

function recipientIdentity(store: StateStore, actor: Actor) {
  const member = seat(store, actor.ownerUserId!, actor.campaignId)!;
  const playerName = store.state.users.find((user) => user.id === member.userId)!.displayName;
  const recipientVersion = hashParts([actor.campaignId, actor.id, actor.name, member.userId, member.id, member.createdAt, playerName]);
  return { memberId: member.id, playerName, recipientVersion };
}

// Actor IDs can collide across owners in imported history. Each lookup
// retains the first eligible actor for that exact pair in this campaign.
type RequestedCharacters = Map<string, Map<string, Actor | undefined>>;

function currentPlayerCharacter(
  store: StateStore, campaignId: string, row: StoredPartyRollRequest["recipients"][number], userId: string,
  characters?: RequestedCharacters,
): Actor | undefined {
  if (row.userId !== userId || (row.memberId && seat(store, userId, campaignId)?.id !== row.memberId)) return undefined;
  if (characters) return characters.get(row.actorId)?.get(userId);
  return store.state.actors.find((actor) => actor.id === row.actorId && actor.campaignId === campaignId
    && actor.ownerUserId === userId && eligibleCharacter(store, actor));
}

export function partyRollForUser(store: StateStore, userId: string, stored: StoredPartyRollRequest): PartyRollRequest | undefined {
  return projectPartyRoll(store, userId, stored, managesRequests(store, userId, stored.campaignId));
}

export function partyRollsForUser(store: StateStore, userId: string, campaignId: string): PartyRollRequest[] {
  const requests = store.state.partyRollRequests.filter((entry) => entry.campaignId === campaignId);
  if (requests.length < 2) return requests.flatMap((entry) => partyRollForUser(store, userId, entry) ?? []);
  const manager = managesRequests(store, userId, campaignId);
  // Index only the requested pairs. A player may have no invitations in
  // this history, and most actors in a large campaign are NPCs.
  const characters: RequestedCharacters = new Map();
  let remaining = 0;
  for (const request of requests) {
    for (const { actorId, userId: owner } of request.recipients) {
      if (!manager && owner !== userId) continue;
      let owners = characters.get(actorId);
      if (!owners) {
        owners = new Map();
        characters.set(actorId, owners);
      }
      if (owners.has(owner)) continue;
      owners.set(owner, undefined);
      remaining++;
    }
  }
  if (!remaining) return [];
  for (const actor of store.state.actors) {
    if (actor.campaignId !== campaignId || !actor.ownerUserId) continue;
    const owners = characters.get(actor.id);
    if (!owners?.has(actor.ownerUserId) || owners.get(actor.ownerUserId) || !eligibleCharacter(store, actor)) continue;
    owners.set(actor.ownerUserId, actor);
    if (--remaining === 0) break;
  }
  return requests.flatMap((entry) => projectPartyRoll(store, userId, entry, manager, characters) ?? []);
}

function projectPartyRoll(
  store: StateStore, userId: string, stored: StoredPartyRollRequest, manager: boolean, characters?: RequestedCharacters,
): PartyRollRequest | undefined {
  const { id, campaignId, rollId, label, instruction, challenge, closedAt, createdAt, updatedAt } = stored;
  const recipients: PartyRollRecipient[] = [];
  for (const row of stored.recipients) {
    const active = currentPlayerCharacter(store, campaignId, row, manager ? row.userId : userId, characters);
    if (!manager && !active) continue;
    recipients.push({
      actorId: row.actorId, actorName: row.actorName, userId: row.userId,
      ...(row.result ? { result: row.result } : !active ? { unavailable: true as const } : {}),
    });
  }
  if (!recipients.length) return;
  return {
    id, campaignId, rollId, label, createdAt, updatedAt, recipients,
    ...(instruction && { instruction }), ...(closedAt && { closedAt }),
    ...(challenge && (manager || challenge.audience === "recipients") ? { challenge } : {}),
  };
}

export function partyRollChangedEvent(request: PartyRollRequest): EngineEvent {
  // Socket recipients get a permission-filtered projection of the committed roster.
  return createEvent({ campaignId: request.campaignId, type: "partyRoll.updated", targetId: request.id, payload: {} });
}

export function replacePartyRollResult(store: StateStore, original: DiceRoll, replacement: DiceRoll, nextRevision: (timestamp: string) => string): PartyRollRequest | undefined {
  for (const request of store.state.partyRollRequests) {
    if (request.campaignId !== original.campaignId) continue;
    const row = request.recipients.find((recipient) => recipient.actorId === original.actorId && recipient.result?.id === original.id);
    if (!row) continue;
    row.result = { id: replacement.id, formula: replacement.formula, total: replacement.total };
    request.updatedAt = nextRevision(request.updatedAt);
    return request;
  }
  return undefined;
}

function hashParts(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function sheetChecks(dependencies: PartyRollDependencies, actor: Actor) {
  // Declarative actions can carry costs and effects. Only built-in sheet checks are plain roll requests.
  if (!["dnd-5e-srd", "stellar-frontiers", "mystic-noir", "generic-fantasy"].includes(actor.systemId)) return [];
  return dependencies.quickRolls(actor).filter((roll) => /^(skill|save)-/.test(roll.id));
}

export function registerPartyRollRoutes(app: FastifyInstance, dependencies: PartyRollDependencies): void {
  const { store, currentUserId, requirePermission, broadcast } = dependencies;
  const requireManager = (reply: FastifyReply, headers: Headers, campaignId: string) => {
    const allowed = requirePermission(reply, headers, campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    return managesRequests(store, currentUserId(headers), campaignId) || reply.code(403).send({ error: "forbidden", message: "A GM must request party rolls" });
  };
  const changed = (request: PartyRollRequest) => {
    store.save();
    broadcast(partyRollChangedEvent(request));
  };

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/party-roll-requests/choices", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireManager(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    return store.state.actors.filter((actor) => actor.campaignId === campaignId && eligibleCharacter(store, actor)).flatMap((actor): PartyRollChoice[] => {
      const rolls = sheetChecks(dependencies, actor).map(({ id, label }) => ({ id, label }));
      const { playerName, recipientVersion } = recipientIdentity(store, actor);
      return rolls.length ? [{ actorId: actor.id, actorName: actor.name, playerName, recipientVersion, rolls }] : [];
    });
  });

  app.post<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/party-roll-requests", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireManager(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim() || key.length > 160) return reply.code(400).send({ error: "bad_request", message: "Supply an Idempotency-Key of 1–160 characters" });
    const command = partyRollCommand(request.body);
    if (!command) return reply.code(400).send({ error: "bad_request", message: "Choose a check for 1–100 characters with valid instructions and difficulty, or close a current request" });
    const scopedKeyHash = hashParts([campaignId, currentUserId(request.headers), key.trim()]);
    const inputHash = hashParts(partyRollFingerprint(command));
    const prior = store.state.partyRollRequests.find((entry) => entry.campaignId === campaignId
      && (entry.creation?.scopedKeyHash === scopedKeyHash || entry.closure?.scopedKeyHash === scopedKeyHash));
    if (prior) {
      const identity = "action" in command ? prior.closure : prior.creation;
      if (identity?.scopedKeyHash !== scopedKeyHash || identity.inputHash !== inputHash) return reply.code(409).send({ error: "conflict", message: "This Idempotency-Key already identifies a different party roll request" });
      return reply.code("action" in command ? 200 : 201).header("Idempotency-Replayed", "true").send({ id: prior.id });
    }
    if ("action" in command) {
      const entry = store.state.partyRollRequests.find((row) => row.campaignId === campaignId && row.id === command.requestId);
      if (!entry) return reply.code(404).send({ error: "not_found", message: "Roll request unavailable" });
      if (entry.closedAt || entry.updatedAt !== command.expectedUpdatedAt) return reply.code(409).send({ error: "conflict", message: "This request changed. Review the latest results before closing." });
      entry.closedAt = entry.updatedAt = dependencies.nextRevisionTimestamp(entry.updatedAt);
      entry.closure = { scopedKeyHash, inputHash };
      changed(entry);
      return { id: entry.id };
    }
    const { rollId, actorIds, instruction, challenge, expectedRecipients } = command;
    const recipients: StoredPartyRollRequest["recipients"] = [];
    let label = "";
    for (const id of actorIds) {
      const actor = store.state.actors.find((candidate) => candidate.id === id && candidate.campaignId === campaignId);
      if (!actor || !eligibleCharacter(store, actor)) return reply.code(400).send({ error: "bad_request", message: "Choose current player-owned characters in this campaign" });
      const { memberId, recipientVersion } = recipientIdentity(store, actor);
      if (expectedRecipients && !expectedRecipients.some((row) => row.actorId === id && row.recipientVersion === recipientVersion)) {
        return reply.code(409).send({ error: "conflict", message: "A selected character or player changed. Refresh the roster and review who will receive this check." });
      }
      const roll = sheetChecks(dependencies, actor).find((candidate) => candidate.id === rollId);
      if (!roll) return reply.code(400).send({ error: "bad_request", message: `This check is unavailable for ${actor.name}` });
      label = roll.label;
      recipients.push({ actorId: actor.id, actorName: actor.name, userId: actor.ownerUserId, memberId });
    }
    const entry = createTimestamped("partyroll", {
      campaignId, rollId, label, recipients, creation: { scopedKeyHash, inputHash },
      ...(instruction && { instruction }), ...(challenge && { challenge }),
    });
    store.state.partyRollRequests.push(entry);
    changed(entry);
    return reply.code(201).send({ id: entry.id });
  });

  app.post<{ Params: { campaignId: string; requestId: string; actorId: string } }>("/api/v1/campaigns/:campaignId/party-roll-requests/:requestId/actors/:actorId/roll", async (request, reply) => {
    const { campaignId, requestId, actorId } = request.params;
    const allowed = requirePermission(reply, request.headers, campaignId, "dice.roll");
    if (allowed !== true) return allowed;
    const userId = currentUserId(request.headers);
    const entry = store.state.partyRollRequests.find((candidate) => candidate.id === requestId && candidate.campaignId === campaignId);
    const row = entry?.recipients.find((candidate) => candidate.actorId === actorId);
    const actor = row && currentPlayerCharacter(store, campaignId, row, userId);
    if (!entry || !row || !actor) return reply.code(404).send({ error: "not_found", message: "Roll request unavailable" });
    if (row.result) return { id: row.result.id };
    if (entry.closedAt) return reply.code(409).send({ error: "conflict", message: "This roll request is closed" });
    const definition = sheetChecks(dependencies, actor).find((roll) => roll.id === entry.rollId);
    if (!definition) return reply.code(409).send({ error: "conflict", message: "This character no longer has the requested check" });
    const { rolled, fairness } = rollFormulaWithFairness(definition.formula);
    const roll = createTimestamped("roll", { campaignId, userId, actorId, label: definition.label, formula: definition.formula,
      total: rolled.total, terms: rolled.terms, fairness, visibility: "whisper" as const }) satisfies DiceRoll;
    row.result = { id: roll.id, formula: roll.formula, total: roll.total };
    entry.updatedAt = dependencies.nextRevisionTimestamp(entry.updatedAt);
    store.state.rolls.push(roll);
    changed(entry);
    return { id: roll.id };
  });
}
