import type { CampaignMemberInfo } from "./api.js";
import type { BoardPosition, CatchUpCursor } from "./table-catch-up.js";
import { tableStorageKey } from "./table-path.js";

export function catchUpKey({ campaignId, userId, id, createdAt, role }: CampaignMemberInfo) {
  return tableStorageKey("otte:catch-up:1:" + JSON.stringify([campaignId, userId, id, createdAt, role]));
}

type Saved = BoardPosition & { bookmarked?: true };

export function synchronizePosition(cursor: CatchUpCursor, position: BoardPosition, stored?: Saved): CatchUpCursor {
  // Clearing settings releases a hold without immediately creating another copy on disk.
  if (!stored) return { key: cursor.key, mode: "live", mark: position };
  if (stored.bookmarked) return { key: cursor.key, mode: "bookmark", mark: stored };
  return cursor.mode === "bookmark" ? { key: cursor.key, mode: "away", mark: stored } : cursor;
}

export function loadPosition(key: string): Saved | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 4096) return;
    const value = JSON.parse(raw);
    if (Number.isSafeInteger(value?.through) && value.through > 0 && value.through <= 8_640_000_000_000_000
      && Number.isSafeInteger(value.round) && value.round >= 0 && typeof value.scene === "string"
      && typeof value.combat === "string" && typeof value.turn === "string") {
      const { through, round, scene, combat, turn } = value;
      return { through, scene, combat, round, turn, ...(value.bookmarked === true && { bookmarked: true as const }) };
    }
  } catch { /* The live tab still works with blocked storage or a damaged checkpoint. */ }
}

export function savePosition(key: string, position: BoardPosition, mode?: "bookmark" | "live"): boolean {
  try {
    // Passive progress from a second tab cannot release a deliberate hold.
    if (!mode && loadPosition(key)?.bookmarked) return true;
    const { through, round, scene, combat, turn } = position;
    localStorage.setItem(key, JSON.stringify({ through, scene, combat, round, turn, ...(mode === "bookmark" && { bookmarked: true }) }));
    return true;
  } catch {
    return false;
  }
}
