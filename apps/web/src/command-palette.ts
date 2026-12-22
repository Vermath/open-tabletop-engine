import { parseFormula } from "@open-tabletop/dice-engine";
import { t } from "./i18n.js";

export interface PaletteCommand {
  id: string;
  label: string;
  section: string;
  hint?: string;
  keywords?: string;
  open?: () => void;
  formula?: string;
  // Commands that change the current editor must check for unsaved scene edits.
  navigates?: boolean;
}

export function campaignRecordPaletteCommands(input: {
  actors: ReadonlyArray<{ id: string; name: string }>;
  journals: ReadonlyArray<{ id: string; title: string; tags: string[] }>;
  includeJournals: boolean;
  openActor?(id: string): void;
  openJournal?(id: string): void;
}): PaletteCommand[] {
  return [
    ...input.actors.map((actor) => ({ id: `actor:${actor.id}`, label: t("Select actor: {0}", actor.name), section: "Actors", keywords: "character npc token sheet select focus", navigates: true, open: () => input.openActor?.(actor.id) })),
    ...(input.includeJournals ? input.journals.map((journal) => ({ id: `journal:${journal.id}`, label: t("Open journal: {0}", journal.title), section: "Journal", hint: journal.tags[0], keywords: "note entry log lore", navigates: true, open: () => input.openJournal?.(journal.id) })) : [])
  ];
}

/** Accepts "2d6+3", "/roll 2d6", "/r d20" style queries and returns the bare formula. */
export function paletteDiceFormula(query: string): string | null {
  const trimmed = query.trim().replace(/^\/(?:roll|r)\s+/i, "");
  // Private commands and character bindings need their own audience and sheet review.
  if (!trimmed || trimmed.includes("/") || trimmed.includes("@")) return null;
  try {
    return parseFormula(trimmed).some((term) => term.type === "die") ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Subsequence fuzzy match. Returns null when the query does not match,
 * otherwise a score that rewards adjacency and word starts and slightly
 * penalizes long targets so tight labels rank first.
 */
export function fuzzyScore(query: string, target: string): number | null {
  let score = 0;
  let searchFrom = 0;
  let previousMatch = -2;
  for (const char of query) {
    if (char === " ") continue;
    const found = target.indexOf(char, searchFrom);
    if (found === -1) return null;
    score += 1;
    if (found === previousMatch + 1) score += 3;
    if (found === 0 || target[found - 1] === " " || target[found - 1] === "-" || target[found - 1] === ":") score += 2;
    previousMatch = found;
    searchFrom = found + 1;
  }
  return score - target.length / 100;
}

const searchText = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function rankCommand(command: PaletteCommand, query: string) {
  const label = searchText(command.label);
  if (label === query) return 1000;
  if (label.includes(query)) return 500 - label.indexOf(query) / 100;
  const keywords = searchText(`${command.keywords ?? ""} ${command.section}`);
  if (keywords.includes(query)) return 250;
  const target = label + " " + keywords;
  if (query.includes(" ") && query.split(/\s+/).every((word) => target.includes(word))) return 200;
  const score = fuzzyScore(query, target);
  return score === null ? null : Math.min(150, score);
}

export function filterPaletteCommands(commands: readonly PaletteCommand[], query: string): PaletteCommand[] {
  const trimmed = searchText(query.trim());
  if (!trimmed) return [...commands];
  return commands
    .map((command) => ({ command, score: rankCommand(command, trimmed) }))
    .filter((entry): entry is { command: PaletteCommand; score: number } => entry.score !== null)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.command);
}

export function movePaletteIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (current + delta + length) % length;
}

export type RollAudience = "Public" | "GM only";
export const palettePinKey = (campaignId: string, userId: string) => "otte:pinnedTools:1:" + JSON.stringify([campaignId, userId]);

export function parsePinnedTools(value: string): string[] {
  try {
    const ids: unknown = JSON.parse(value);
    return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string" && /^tool:[a-z-]+$/.test(id)))].slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function paletteResults(commands: readonly PaletteCommand[], query: string, section: string, pins: string[], audience?: RollAudience): PaletteCommand[] {
  const matches = filterPaletteCommands(section ? commands.filter((command) => command.section === section) : commands, query);
  if (!query.trim()) {
    const first = pins.flatMap((id) => matches.find((command) => command.id === id) ?? []);
    return first.length ? [...first, ...matches.filter((command) => !pins.includes(command.id))] : matches;
  }
  if (!audience || (section && section !== "Dice")) return matches;
  const formula = paletteDiceFormula(query);
  if (!formula) return matches;
  const id = "roll:" + formula;
  return [{ id, formula, label: "Roll " + formula, section: "Dice", hint: audience }, ...matches.filter((command) => command.id !== id)];
}
