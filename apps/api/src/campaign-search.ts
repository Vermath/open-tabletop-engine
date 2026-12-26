import {
  aiMemoryFactStatus, type CampaignSearchMatchKind, type CampaignSearchResult, type CampaignSearchResultType,
  type CampaignSearchSourceKind, normalizeAiMemoryFact, normalizeHandout,
} from "@open-tabletop/core";
import { campaignCompendiumEntries } from "./campaign-compendium.js";
import {
  canAccessPreparedScenes, canCampaign, canReadActorPrivateData, canReadHandout, canReadJournalEntry, readableScenesForUser,
  visibleChatHistory, visibleItemsForUser,
} from "./campaign-record-access.js";
import { findRegisteredSystem } from "./registries.js";
import { visibleTokensForUser } from "./scene-sight.js";
import type { StateStore } from "./store.js";
import { hasSystemRuntimeCapability } from "./system-catalog.js";

const CAMPAIGN_SEARCH_TYPES = new Set<CampaignSearchResultType>(["world", "scene", "actor", "item", "journal", "handout", "encounter", "memory", "chat", "roll", "compendium"]);

export function normalizeCampaignSearchTypes(value: string | undefined): { ok: true; value: Set<CampaignSearchResultType> } | { ok: false; error: string } {
  if (!value?.trim()) return { ok: true, value: new Set(CAMPAIGN_SEARCH_TYPES) };
  const requested = [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
  const invalid = requested.find((item) => !CAMPAIGN_SEARCH_TYPES.has(item as CampaignSearchResultType));
  if (invalid) return { ok: false, error: `Unsupported search type: ${invalid}` };
  return { ok: true, value: new Set(requested as CampaignSearchResultType[]) };
}

export function campaignSearchResults(store: StateStore, userId: string, campaignId: string, query: string, types: Set<CampaignSearchResultType>, worldId?: string): CampaignSearchResult[] {
  const results: CampaignSearchResult[] = [];
  const rawQuery = query.trim().toLocaleLowerCase();
  const normalizedQuery = normalizeCampaignSearchText(query);
  if (!rawQuery || !normalizedQuery) return results;
  const add = (input: Omit<CampaignSearchResult, "score" | "snippet" | "matchKind" | "target"> & { searchable: string; snippetSource?: string; actorId?: string; systemId?: string; sourceKind?: CampaignSearchSourceKind }) => {
    const title = input.title.trim();
    const match = campaignSearchMatch(input.id, title, input.searchable, rawQuery, normalizedQuery);
    if (!match) return;
    const sourceKind = input.sourceKind ?? "campaign";
    results.push({
      type: input.type,
      id: input.id,
      title,
      snippet: campaignSearchSnippet(input.snippetSource ?? input.searchable, normalizedQuery),
      updatedAt: input.updatedAt,
      ...(input.worldId ? { worldId: input.worldId } : {}),
      ...(input.visibility ? { visibility: input.visibility } : {}),
      score: match.score,
      matchKind: match.kind,
      target: {
        type: input.type,
        id: input.id,
        sourceKind,
        ...(input.worldId ? { worldId: input.worldId } : {}),
        ...(input.actorId ? { actorId: input.actorId } : {}),
        ...(input.systemId ? { systemId: input.systemId } : {}),
      },
    });
  };
  const inWorld = (recordWorldId: string | undefined) => !worldId || recordWorldId === worldId;

  if (types.has("world") && canCampaign(store, userId, campaignId, "world.read")) {
    for (const world of store.state.worlds) {
      if (world.campaignId !== campaignId || (worldId && world.id !== worldId)) continue;
      add({ type: "world", id: world.id, title: world.name, searchable: world.description, snippetSource: world.description, updatedAt: world.updatedAt, worldId: world.id });
    }
  }
  const searchActors = types.has("actor") && canCampaign(store, userId, campaignId, "actor.read");
  const readableScenes = types.has("scene") || searchActors ? readableScenesForUser(store, userId, campaignId) : [];
  if (types.has("scene")) {
    const canViewPrep = canAccessPreparedScenes(store, userId, campaignId);
    for (const scene of readableScenes) {
      if (!inWorld(scene.worldId)) continue;
      const searchable = canViewPrep ? `${scene.folder ?? ""} ${JSON.stringify(scene.metadata)} ${(scene.difficultTerrain ?? []).map((region) => region.label).join(" ")} ${(scene.coverOverrides ?? []).map((cover) => `${cover.level} ${cover.note ?? ""}`).join(" ")}` : (scene.folder ?? "");
      add({ type: "scene", id: scene.id, title: scene.name, searchable, snippetSource: scene.folder ?? (scene.active ? "Active scene" : "Prepared scene"), updatedAt: scene.updatedAt, worldId: scene.worldId });
    }
  }
  if (searchActors) {
    const readableSceneIds = new Set(readableScenes.map((scene) => scene.id));
    const tokens = store.state.tokens.filter((token) => readableSceneIds.has(token.sceneId));
    const visibleTokenActorIds = new Set<string>();
    for (const token of visibleTokensForUser(store, userId, campaignId, tokens)) {
      if (token.actorId) visibleTokenActorIds.add(token.actorId);
    }
    for (const actor of store.state.actors) {
      if (actor.campaignId !== campaignId || !inWorld(actor.worldId)) continue;
      const canReadPrivate = canReadActorPrivateData(store, userId, campaignId, actor);
      if (!canReadPrivate && !visibleTokenActorIds.has(actor.id)) continue;
      add({ type: "actor", id: actor.id, title: actor.name, searchable: canReadPrivate ? `${actor.type} ${actor.systemId} ${JSON.stringify(actor.data)}` : actor.type, snippetSource: actor.type, updatedAt: actor.updatedAt, worldId: actor.worldId });
    }
  }
  if (types.has("item") && canCampaign(store, userId, campaignId, "actor.read")) {
    for (const item of visibleItemsForUser(store, userId, campaignId)) {
      if (!inWorld(item.worldId)) continue;
      add({ type: "item", id: item.id, title: item.name, searchable: `${item.type} ${JSON.stringify(item.data)}`, snippetSource: item.type, updatedAt: item.updatedAt, worldId: item.worldId, actorId: item.actorId, systemId: item.systemId, sourceKind: item.actorId ? "actor_instance" : "campaign" });
    }
  }
  if (types.has("compendium") && !worldId) {
    const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId);
    if (campaign) {
      const systemIds = new Set<string>([
        campaign.defaultSystemId,
        ...store.state.actors.filter((actor) => actor.campaignId === campaignId).map((actor) => actor.systemId),
        ...store.state.items.filter((item) => item.campaignId === campaignId).map((item) => item.systemId),
      ]);
      for (const systemId of [...systemIds].sort()) {
        if (!findRegisteredSystem(store.state, systemId) || !hasSystemRuntimeCapability(systemId, "compendium")) continue;
        const entries = campaignCompendiumEntries(store, campaignId, systemId, canCampaign(store, userId, campaignId, "campaign.update"));
        for (const entry of entries) {
          const sourceKind: CampaignSearchSourceKind = entry.provenance.sourceKind === "srd" ? "srd" : entry.provenance.sourceKind === "user" ? "homebrew" : "bundled";
          add({ type: "compendium", id: entry.id, title: entry.name, searchable: `${entry.type} ${entry.summary} ${entry.provenance.sourceName} ${entry.provenance.contentVersion}`, snippetSource: entry.summary, updatedAt: campaign.updatedAt, systemId, sourceKind });
        }
      }
    }
  }
  if (types.has("journal")) {
    for (const journal of store.state.journals) {
      if (journal.campaignId !== campaignId || !inWorld(journal.worldId) || !canReadJournalEntry(store, userId, journal)) continue;
      add({ type: "journal", id: journal.id, title: journal.title, searchable: `${journal.tags.join(" ")} ${journal.body}`, snippetSource: journal.body, updatedAt: journal.updatedAt, worldId: journal.worldId, visibility: journal.visibility });
    }
  }
  if (types.has("handout")) {
    for (const rawHandout of store.state.handouts) {
      const handout = normalizeHandout(rawHandout);
      if (handout.campaignId !== campaignId || !inWorld(handout.worldId) || !canReadHandout(store, userId, handout)) continue;
      add({ type: "handout", id: handout.id, title: handout.title, searchable: `${handout.tags?.join(" ") ?? ""} ${handout.body}`, snippetSource: handout.body, updatedAt: handout.updatedAt, worldId: handout.worldId, visibility: handout.visibility });
    }
  }
  if (types.has("encounter")) {
    const canViewPrep = canAccessPreparedScenes(store, userId, campaignId);
    const activeEncounterIds = new Set(store.state.combats.filter((combat) => combat.campaignId === campaignId && combat.active && combat.encounterId).map((combat) => combat.encounterId!));
    for (const encounter of store.state.encounters) {
      if (encounter.campaignId !== campaignId || !inWorld(encounter.worldId) || (!canViewPrep && !activeEncounterIds.has(encounter.id))) continue;
      const searchable = canViewPrep ? `${encounter.difficulty ?? ""} ${encounter.summary}` : "Active encounter";
      add({ type: "encounter", id: encounter.id, title: encounter.name, searchable, snippetSource: searchable, updatedAt: encounter.updatedAt, worldId: encounter.worldId });
    }
  }
  if (types.has("memory")) {
    const canReadPublic = canCampaign(store, userId, campaignId, "ai.readPublicMemory");
    const canReadGm = canCampaign(store, userId, campaignId, "ai.readGmMemory");
    for (const rawMemory of store.state.aiMemory) {
      const memory = normalizeAiMemoryFact(rawMemory);
      if (memory.campaignId !== campaignId || !inWorld(memory.worldId) || aiMemoryFactStatus(memory) !== "approved") continue;
      if (memory.visibility === "public" ? !canReadPublic && !canReadGm : !canReadGm) continue;
      add({ type: "memory", id: memory.id, title: memory.subject || memory.type?.replaceAll("_", " ") || "Campaign memory", searchable: `${memory.type ?? ""} ${memory.subject ?? ""} ${memory.text} ${memory.sourceIds.join(" ")}`, snippetSource: memory.text, updatedAt: memory.updatedAt, worldId: memory.worldId, visibility: memory.visibility });
    }
  }
  const history = !worldId && (types.has("chat") || types.has("roll")) && canCampaign(store, userId, campaignId, "chat.read")
    ? visibleChatHistory(store, userId, campaignId)
    : undefined;
  if (history && types.has("chat")) {
    for (const message of history.chat) {
      const author = store.state.users.find((candidate) => candidate.id === message.userId)?.displayName ?? message.userId;
      const byline = message.speakerName ? `${author} as ${message.speakerName}` : author;
      add({ type: "chat", id: message.id, title: `${byline} - ${message.type}`, searchable: message.body, snippetSource: message.body, updatedAt: message.updatedAt, visibility: message.visibility });
    }
  }
  if (history && types.has("roll")) {
    for (const roll of history.rolls) {
      const title = roll.label?.trim() || roll.formula;
      const summary = `${roll.formula} = ${roll.total}`;
      add({ type: "roll", id: roll.id, title, searchable: `${roll.label ?? ""} ${summary}`, snippetSource: summary, updatedAt: roll.updatedAt, visibility: roll.visibility });
    }
  }
  return results.sort((left, right) => right.score - left.score || left.title.localeCompare(right.title) || left.type.localeCompare(right.type) || left.id.localeCompare(right.id) || (left.target.systemId ?? "").localeCompare(right.target.systemId ?? ""));
}

function normalizeCampaignSearchText(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function campaignSearchMatch(id: string, title: string, body: string, rawQuery: string, normalizedQuery: string): { kind: CampaignSearchMatchKind; score: number } | undefined {
  if (id.toLocaleLowerCase() === rawQuery) return { kind: "exact_id", score: 1200 };
  const rawTitle = title.toLocaleLowerCase();
  if (rawTitle === rawQuery) return { kind: "exact_name", score: 1100 };
  const normalizedTitle = normalizeCampaignSearchText(title);
  if (normalizedTitle === normalizedQuery) return { kind: "normalized_name", score: 1000 };
  if (normalizedTitle.startsWith(normalizedQuery)) return { kind: "prefix", score: 800 };
  if (normalizedTitle.includes(normalizedQuery)) return { kind: "title", score: 600 };
  const normalizedBody = normalizeCampaignSearchText(body);
  const bodyIndex = normalizedBody.indexOf(normalizedQuery);
  if (bodyIndex >= 0) return { kind: "body", score: Math.max(100, 400 - Math.min(bodyIndex, 300)) };
  if (normalizedQuery.length >= 4 && normalizedTitle.length >= 4) {
    const distance = campaignSearchEditDistance(normalizedTitle, normalizedQuery, 2);
    if (distance <= 2) return { kind: "fuzzy", score: 500 - distance * 25 };
  }
  return undefined;
}

function campaignSearchEditDistance(left: string, right: string, maximum: number): number {
  if (Math.abs(left.length - right.length) > maximum) return maximum + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = current[0]!;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1]! + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      const value = Math.min(previous[rightIndex]! + 1, current[rightIndex - 1]! + 1, substitution);
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > maximum) return maximum + 1;
    previous = current;
  }
  return previous[right.length] ?? maximum + 1;
}

function campaignSearchSnippet(value: string, normalizedQuery: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const index = normalizeCampaignSearchText(compact).indexOf(normalizedQuery);
  const start = Math.max(0, index < 0 ? 0 : index - 70);
  const end = Math.min(compact.length, start + 220);
  return `${start > 0 ? "..." : ""}${compact.slice(start, end)}${end < compact.length ? "..." : ""}`;
}
