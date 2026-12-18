import type { Actor, DndControlledCreatureCreatePrefill, DndControlledCreatureCreateRequest } from "@open-tabletop/core";
import type { Dnd5eSrdCharacterOriginOptions } from "@open-tabletop/system-sdk";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { expect } from "vitest";
import type { MemoryStateStore } from "../store.js";
import { srdAdvancementPayload } from "./srd-advancement.js";

const base = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };

let preparedDndMutationSequence = 0;

type Reply = Promise<LightMyRequestResponse>;

type PreparedDndTestRequest = {
  method: "POST";
  url: string;
  headers?: Record<string, string>;
  payload?: Record<string, unknown>;
};

function preparedDndTestKeys(headers: Record<string, string> | undefined, kind: "advance" | "rest" | "action") {
  const suppliedCommitKey = headers?.["idempotency-key"];
  const sequence = ++preparedDndMutationSequence;
  return {
    previewKey: suppliedCommitKey ? `${suppliedCommitKey}:preview` : `app-test-dnd-${kind}-preview-${sequence}`,
    commitKey: suppliedCommitKey ?? `app-test-dnd-${kind}-commit-${sequence}`
  };
}

// Advancement and rests use the rules preview endpoint. Rolls prepare on
// their own endpoint and return a different set of actor revisions.
async function preparedRuleChange(
  app: FastifyInstance,
  actorId: string,
  kind: "advance" | "rest",
  payload: Record<string, unknown>,
  headers: Record<string, string>
): Reply {
  const url = `${base}/actors/${actorId}`;
  const { previewKey, commitKey } = preparedDndTestKeys(headers, kind);
  const preview = await app.inject({
    method: "POST",
    url: `${url}/rules-preview`,
    headers: { ...headers, "idempotency-key": previewKey },
    payload: { operation: kind === "advance" ? "advancement" : "rest", prepare: true, ...payload }
  });
  const previewBody = preview.statusCode === 200 ? preview.json() : undefined;
  const preparation = previewBody?.status === "ready" ? previewBody.preparation : undefined;
  if (!preparation?.preparedPreviewKey || typeof preparation.actorUpdatedAt !== "string") {
    if (kind === "advance" && preview.statusCode === 200) {
      throw new Error(`Expected a ready D&D advancement preview: ${JSON.stringify(previewBody)}`);
    }
    return preview;
  }
  return app.inject({
    method: "POST",
    url: `${url}/${kind}`,
    headers: { ...headers, "idempotency-key": commitKey },
    payload: {
      preparedPreviewKey: preparation.preparedPreviewKey,
      expectedUpdatedAt: preparation.actorUpdatedAt
    }
  });
}

export async function injectPreparedDndAction(
  app: FastifyInstance,
  request: PreparedDndTestRequest
): Reply {
  const { previewKey, commitKey } = preparedDndTestKeys(request.headers, "action");
  const payload = request.payload ?? {};
  const { preparedPreviewKey: _preparedPreviewKey, ...action } = payload;
  const preview = await app.inject({
    method: "POST",
    url: request.url,
    headers: { ...request.headers, "idempotency-key": previewKey },
    payload: { ...action, prepare: true }
  });
  const preparation = preview.statusCode === 200 ? preview.json().preparation : undefined;
  const actorUpdatedAt = preparation?.revisions?.actorUpdatedAt?.[preparation?.sourceActorId];
  if (!preparation?.preparedPreviewKey || typeof actorUpdatedAt !== "string") return preview;
  return app.inject({
    method: "POST",
    url: request.url,
    headers: { ...request.headers, "idempotency-key": commitKey },
    payload: {
      preparedPreviewKey: preparation.preparedPreviewKey,
      expectedUpdatedAt: actorUpdatedAt
    }
  });
}

export async function injectPreparedDndControlledAction(
  app: FastifyInstance,
  request: PreparedDndTestRequest,
  review: (prefill: DndControlledCreatureCreatePrefill) => DndControlledCreatureCreateRequest
): Promise<{
  prepared: LightMyRequestResponse;
  lifecyclePreview?: LightMyRequestResponse;
  confirmed?: LightMyRequestResponse;
  base?: string;
}> {
  const { previewKey, commitKey } = preparedDndTestKeys(request.headers, "action");
  const prepared = await app.inject({
    method: "POST",
    url: request.url,
    headers: { ...request.headers, "idempotency-key": previewKey },
    payload: { ...(request.payload ?? {}), prepare: true }
  });
  const preparedBody = prepared.statusCode === 200 ? prepared.json() : undefined;
  const prefill = preparedBody?.controlledCreatureHandoff?.prefill as DndControlledCreatureCreatePrefill | undefined;
  const route = /^\/api\/v1\/campaigns\/([^/]+)\/systems\/([^/]+)\/actors\//.exec(request.url);
  if (!prefill || !route) return { prepared };
  const base = `/api/v1/campaigns/${route[1]}/systems/${route[2]}/controlled-creatures`;
  const lifecycleRequest = review(structuredClone(prefill));
  const lifecyclePreview = await app.inject({ method: "POST", url: `${base}/preview`, headers: request.headers, payload: lifecycleRequest });
  if (lifecyclePreview.statusCode !== 200) return { prepared, lifecyclePreview, base };
  const confirmed = await app.inject({
    method: "POST",
    url: base,
    headers: { ...request.headers, "idempotency-key": commitKey },
    payload: { request: lifecycleRequest, previewToken: lifecyclePreview.json().previewToken, expectedUpdatedAt: lifecyclePreview.json().requiredRevisions }
  });
  return { prepared, lifecyclePreview, confirmed, base };
}

export async function endDndControlledCreature(
  app: FastifyInstance,
  base: string,
  actorId: string,
  headers: Record<string, string>,
  idempotencyKey: string
): Reply {
  const listed = await app.inject({ method: "GET", url: base, headers });
  const entry = listed.json().records.find((candidate: { actor: Actor }) => candidate.actor.id === actorId);
  return app.inject({ method: "POST", url: `${base}/${actorId}/end`, headers: { ...headers, "idempotency-key": idempotencyKey }, payload: { reason: "dismissed", expectedUpdatedAt: entry.requiredRevisions } });
}

const itemMutationSequence = { compendium: 0, purchase: 0 };

export function injectItemMutation(
  app: FastifyInstance,
  store: MemoryStateStore,
  request: Required<PreparedDndTestRequest>
): Reply {
  const route = /\/actors\/([^/?]+)\/(compendium|purchase)(?:\?|$)/.exec(request.url);
  const actorId = route?.[1];
  const kind = route?.[2];
  const actor = actorId ? store.state.actors.find((candidate) => candidate.id === decodeURIComponent(actorId)) : undefined;
  if (!actor || (kind !== "compendium" && kind !== "purchase")) {
    throw new Error(`Item mutation test actor was not found for ${request.url}`);
  }
  return app.inject({
    ...request,
    headers: { ...request.headers, "idempotency-key": `app-test-${kind}-${++itemMutationSequence[kind]}` },
    payload: { ...request.payload, expectedUpdatedAt: actor.updatedAt }
  });
}

type Character = Dnd5eSrdCharacterOriginOptions & { templateId: string; name?: string; ownerUserId?: string };
type Rest = { restType: "long" | "short"; arcaneRecovery?: Record<string, number> };
type Encounter = { partyActorIds: string[]; threats: { id: string; count: number }[] };

// Keep assertions on responses in the scenarios. Each level still goes
// through an independent prepare and commit, with its own revision check.
export function createSrdGame(app: FastifyInstance, store: MemoryStateStore) {
  return {
    createCharacter(payload: Character): Reply {
      return app.inject({ method: "POST", url: `${base}/characters`, headers: gm, payload });
    },
    createTarget(name: string, current: number, ownerUserId = "usr_demo_gm"): Reply {
      return app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/actors",
        headers: gm,
        payload: {
          systemId: "dnd-5e-srd",
          ownerUserId,
          type: "character",
          name,
          data: {
            ruleset: "SRD 5.2.1",
            hp: { current, max: 12 },
            attributes: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
            conditions: []
          }
        }
      });
    },
    async advance(actorId: string, className: string, through: number, headers = player): Reply {
      if (through < 2) throw new Error("SRD characters begin at level one");
      for (let level = 2; level <= through; level += 1) {
        const actor = store.state.actors.find((candidate) => candidate.id === actorId);
        if (!actor) throw new Error(`Missing advancement test actor: ${actorId}`);
        const items = store.state.items.filter((item) => item.actorId === actorId);
        const payload = srdAdvancementPayload(level, className, actor, items);
        const response = await preparedRuleChange(app, actorId, "advance", payload, headers);
        expect(response.statusCode, `${className} level ${level}`).toBe(200);
        expect(response.json().actor.id).toBe(actorId);
        if (level === through) return response;
      }
      throw new Error(`Invalid advancement level: ${through}`);
    },
    rest(actorId: string, payload: Rest, headers = player): Reply {
      return preparedRuleChange(app, actorId, "rest", payload, headers);
    },
    roll(actorId: string, payload: { rollId: string } & Record<string, unknown>, headers = player): Reply {
      return injectPreparedDndAction(app, { method: "POST", url: `${base}/actors/${actorId}/roll`, headers, payload });
    },
    planEncounter(payload: Encounter): Reply {
      return app.inject({ method: "POST", url: `${base}/encounter-plan`, headers: gm, payload });
    },
    addEntry(actorId: string, entryId: string): Reply {
      return injectItemMutation(app, store, {
        method: "POST", url: `${base}/actors/${actorId}/compendium`, headers: gm, payload: { entryId }
      });
    },
    purchase(actorId: string, entryId: string, quantity: number): Reply {
      return injectItemMutation(app, store, {
        method: "POST", url: `${base}/actors/${actorId}/purchase`, headers: gm, payload: { entryId, quantity }
      });
    }
  };
}
