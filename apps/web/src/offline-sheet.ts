import type { Actor } from "@open-tabletop/core";
import type { ActorCoreStatistics } from "./actor-sheet-data.js";
import { tableStorageKey } from "./table-path.js";

const key = tableStorageKey("otte:offline-sheet:1");

export interface OfflineSheet {
  actorId: string;
  campaignId: string;
  userId: string;
  name: string;
  savedAt: number;
  vitals: Array<{ label: string; value: string }>;
  tags: string[];
  rolls: Array<{ label: string; formula: string }>;
}

export interface SheetSource {
  actor: Pick<Actor, "id" | "name" | "type" | "campaignId" | "ownerUserId">;
  userId: string;
  hp?: { current?: number; max?: number };
  armor?: number;
  resources: string[];
  conditions: string[];
  stats: ActorCoreStatistics;
}

/** Build a personal reference card. Never copy raw actors, rules metadata, assets or the campaign. */
export function personalSheet({ actor, userId, hp, armor, stats, resources, conditions }: SheetSource): OfflineSheet | undefined {
  if (!userId || actor.ownerUserId !== userId || actor.type !== "character") return undefined;
  const vitals: OfflineSheet["vitals"] = [];
  const rolls: OfflineSheet["rolls"] = [];
  const roll = (label: string, formula?: string) => {
    if (formula) rolls.push({ label, formula });
  };
  if (hp?.current !== undefined) vitals.push({ label: "Hit points", value: hp.max === undefined ? String(hp.current) : hp.current + " / " + hp.max });
  if (armor !== undefined) vitals.push({ label: "Armor class", value: String(armor) });
  if (stats.speed !== undefined) vitals.push({ label: "Speed", value: stats.speed + " ft" });
  for (const { label, value } of stats.passives) vitals.push({ label, value: String(value) });
  roll("Initiative", stats.initiative?.formula);
  for (const ability of stats.abilities) {
    if (ability.score !== undefined) vitals.push({ label: ability.label, value: String(ability.score) });
    roll(ability.label + " check", ability.check?.formula);
    roll(ability.label + " save", ability.save?.formula);
  }
  for (const skill of stats.skills) roll(skill.label, skill.formula);
  return {
    actorId: actor.id, campaignId: actor.campaignId, userId,
    name: actor.name, savedAt: Date.now(), vitals, tags: [...resources, ...conditions], rolls
  };
}

function validSheet(value: unknown): value is OfflineSheet {
  if (!value || typeof value !== "object") return false;
  const card = value as OfflineSheet;
  return [card.actorId, card.campaignId, card.userId, card.name].every(text => typeof text === "string" && text.length > 0)
    && Number.isFinite(card.savedAt)
    && Array.isArray(card.vitals) && card.vitals.every(row => typeof row?.label === "string" && typeof row.value === "string")
    && Array.isArray(card.tags) && card.tags.every(tag => typeof tag === "string")
    && Array.isArray(card.rolls) && card.rolls.every(row => typeof row?.label === "string" && typeof row.formula === "string");
}

export function activeOfflineUser(userId: string) {
  return localStorage.getItem(tableStorageKey("otte:userId")) === userId && localStorage.getItem(tableStorageKey("otte:sessionTransport")) === "cookie";
}

export function saveOfflineSheet(card: OfflineSheet) {
  try {
    if (!activeOfflineUser(card.userId) || !validSheet(card)) return false;
    localStorage.setItem(key, JSON.stringify(card));
    return true;
  } catch { return false; }
}

export function readOfflineSheet(): OfflineSheet | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const card: unknown = JSON.parse(raw);
    if (validSheet(card) && activeOfflineUser(card.userId)) return card;
    clearOfflineSheet();
  } catch { /* No access or partial storage. */ }
}

export function clearOfflineSheet() {
  try {
    localStorage.removeItem(key);
    return true;
  } catch { return false; }
}

/** Discard a saved copy if the next authoritative refresh no longer grants ownership. */
export function reconcileOfflineSheet(userId: string, campaigns: { id: string }[], selectedId?: string, actors?: Actor[]) {
  const card = readOfflineSheet();
  if (!card) return;
  if (userId !== card.userId || !campaigns.some(c => c.id === card.campaignId)
      || (selectedId === card.campaignId && !actors?.some(actor => actor.id === card.actorId && actor.ownerUserId === userId && actor.type === "character"))) {
    clearOfflineSheet();
  }
}
