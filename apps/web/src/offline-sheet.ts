import type { Actor, CampaignMember } from "@open-tabletop/core";
import type { ActorCoreStatistics } from "./actor-sheet-model.js";
import type { CampaignMemberInfo } from "./api.js";
import { outboxSeatKey, validOutboxSeatKey } from "./table-outbox-store.js";
import { tableStorageKey } from "./table-path.js";
import { seatStorageScope } from "./table-seat.js";

const key = tableStorageKey("otte:offline-sheet:1");
export { key as offlineSheetKey };

export interface OfflineSheet {
  actorId: string;
  campaignId: string;
  userId: string;
  outboxSeat?: string;
  /** The owner changed seats. Only an explicit save can enable the new queue. */
  outboxPaused?: true;
  name: string;
  savedAt: number;
  vitals: Array<{ label: string; value: string }>;
  tags: string[];
  rolls: Array<{ label: string; formula: string }>;
}

export interface SheetSource {
  actor: Pick<Actor, "id" | "name" | "type" | "campaignId" | "ownerUserId">;
  userId: string;
  seat?: CampaignMemberInfo;
  hp?: { current?: number; max?: number };
  armor?: number;
  resources: string[];
  conditions: string[];
  stats: ActorCoreStatistics;
}

/** Build a personal reference card. Never copy raw actors, rules metadata, assets or the campaign. */
export function personalSheet({ actor, userId, seat, hp, armor, stats, resources, conditions }: SheetSource): OfflineSheet | undefined {
  if (!userId || actor.ownerUserId !== userId || actor.type !== "character") return undefined;
  const outboxSeat = outboxSeatKey(seat);
  if (seat && !validOutboxSeatKey(outboxSeat, actor.campaignId, userId)) return undefined;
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
    actorId: actor.id, campaignId: actor.campaignId, userId, ...(outboxSeat ? { outboxSeat } : {}),
    name: actor.name, savedAt: Date.now(), vitals, tags: [...resources, ...conditions], rolls
  };
}

function validSheet(value: unknown): value is OfflineSheet {
  if (!value || typeof value !== "object") return false;
  const card = value as OfflineSheet;
  return [card.actorId, card.campaignId, card.userId, card.name].every(text => typeof text === "string" && text.length > 0)
    && (card.outboxSeat === undefined || validOutboxSeatKey(card.outboxSeat, card.campaignId, card.userId))
    && (card.outboxPaused === undefined || (card.outboxPaused === true && !!card.outboxSeat))
    && Number.isFinite(card.savedAt)
    && Array.isArray(card.vitals) && card.vitals.every(row => typeof row?.label === "string" && typeof row.value === "string")
    && Array.isArray(card.tags) && card.tags.every(tag => typeof tag === "string")
    && Array.isArray(card.rolls) && card.rolls.every(row => typeof row?.label === "string" && typeof row.formula === "string");
}

export function activeOfflineUser(userId: string) {
  return localStorage.getItem(tableStorageKey("otte:userId")) === userId && localStorage.getItem(tableStorageKey("otte:sessionTransport")) === "cookie";
}

/** Capture the exact offline record before logout. A browser may ignore a
 * removal but still accept an empty value. Never blank another tab's copy. */
export function prepareOfflineRemoval(storageKey: string, matches: (value: string) => boolean) {
  let original: string | null;
  try { original = localStorage.getItem(storageKey); } catch { return () => false; }
  if (!original || !matches(original)) return () => true;
  return () => {
    try {
      if (localStorage.getItem(storageKey) !== original) return true;
      try { localStorage.removeItem(storageKey); } catch { /* Check before the fallback write. */ }
      if (localStorage.getItem(storageKey) !== original) return true;
      localStorage.setItem(storageKey, "");
      return localStorage.getItem(storageKey) !== original;
    } catch { return false; }
  };
}

export function prepareOfflineSheetRemoval(userId: string | null) {
  return prepareOfflineRemoval(key, raw => {
    try { return JSON.parse(raw)?.userId === userId; } catch { return false; }
  });
}

/** Match the copy the player saw, including all stats. A first save expects
 * an empty slot. A missed storage event must not silently replace a sheet. */
function matchesSheet(expected?: OfflineSheet) {
  const value = localStorage.getItem(key);
  if (!expected) return !value;
  return value !== null && JSON.stringify(JSON.parse(value)) === JSON.stringify(expected);
}

export function isCurrentOfflineSheet(expected: OfflineSheet) {
  try { return activeOfflineUser(expected.userId) && matchesSheet(expected); }
  catch { return false; }
}

/** Also guards a still-open offline tab before its storage event arrives. */
export function canQueueFromSheet(card: OfflineSheet) {
  return !card.outboxPaused && isCurrentOfflineSheet(card);
}

export function saveOfflineSheet(card: OfflineSheet, expected?: OfflineSheet) {
  try {
    if (!validSheet(card) || !activeOfflineUser(card.userId) || (expected && expected.userId !== card.userId)) return false;
    const value = JSON.stringify(card);
    if (!matchesSheet(expected)) return false;
    localStorage.setItem(key, value);
    return localStorage.getItem(key) === value;
  } catch { return false; }
}

export function readOfflineSheet(): OfflineSheet | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    let card: unknown;
    try { card = JSON.parse(raw); } catch { /* Treat unreadable JSON like an invalid sheet. */ }
    if (validSheet(card) && activeOfflineUser(card.userId)) return card;
    clearOfflineSheet();
  } catch { /* No access or partial storage. */ }
}

/** Manual removal supplies the displayed copy. Direct cleanup without a
 * reference still attempts removal when reads are unavailable. */
export function clearOfflineSheet(expected?: OfflineSheet) {
  try {
    if (expected && !isCurrentOfflineSheet(expected)) return false;
    localStorage.removeItem(key);
    return localStorage.getItem(key) === null;
  } catch { return false; }
}

/** Keep the reference only while the same account can read its own character.
 * A role change or reissued seat cannot take over an existing seat's queue. */
export function reconcileOfflineSheet(userId: string, campaigns: { id: string }[], selectedId?: string,
  actors?: Actor[], members?: CampaignMemberInfo[], memberships?: CampaignMember[]) {
  const card = readOfflineSheet();
  if (!card || card.userId !== userId) return;
  const revoke = () => prepareOfflineRemoval(key, raw => raw === JSON.stringify(card))();
  if (!campaigns.some(c => c.id === card.campaignId)) return void revoke();
  let seat: CampaignMember | undefined;
  if (selectedId === card.campaignId) {
    const owner = actors?.some(actor => actor.campaignId === selectedId && actor.id === card.actorId && actor.ownerUserId === userId && actor.type === "character");
    seat = members?.find(member => member.campaignId === selectedId && member.userId === userId && member.user.id === userId && member.active
      && member.permissions.includes("campaign.read") && member.permissions.includes("actor.read"));
    if (!owner || !seat) return void revoke();
  } else {
    if (!memberships) return;
    seat = memberships.find(member => member.campaignId === card.campaignId && member.userId === userId);
    if (!seat) return void revoke();
  }
  if (card.outboxSeat && !card.outboxPaused && card.outboxSeat !== JSON.stringify(seatStorageScope(seat))) {
    // Never drop the binding and accidentally make the old sheet a legacy sender.
    // If storage is full, invalidate only the exact obsolete copy we inspected.
    if (!saveOfflineSheet({ ...card, outboxPaused: true }, card)) revoke();
  }
}
