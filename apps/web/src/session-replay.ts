import type { JournalCreateOptions } from "./journal-panel.js";
import type { SessionRecapScope, SessionRecapSnapshot } from "./session-recap.js";
import { keptD20s, recapChat, recapRolls, recapRollText } from "./session-recap-sources.js";
import { recordValue } from "./sheet-format.js";

export type ReplayAudience = "public" | "gm_only";
export const replayKinds = ["Chat", "Roll", "Natural 20", "Natural 1", "Combat", "Note"] as const;
export const REPLAY_LIMIT = 60;
export const CAPTION_LIMIT = 280;
export const INTRO_LIMIT = 1_000;

export interface ReplayMoment {
  at: string;
  kind: (typeof replayKinds)[number];
  text: string;
}

/** Keys and source text are editor-only. The journal and download take the smaller Replay type. */
export interface ReplaySource extends ReplayMoment {
  key: string;
  original: string;
  private?: boolean;
  total?: number;
}

export interface Replay {
  title: string;
  intro: string;
  moments: ReplayMoment[];
}

export interface ReplayDraft {
  title: string;
  intro: string;
  captions: Map<string, string>;
  picked?: Set<string>;
  previousPicks?: Set<string>;
  notes: ReplaySource[];
}

export function initialReplayDraft(scope: SessionRecapScope, audience: ReplayAudience): ReplayDraft {
  const session = scope.session;
  const title = session
    ? "Session " + session.number + (audience === "gm_only" ? " · " + session.title : " highlights")
    : "Campaign highlights · " + scope.endsAt.toLocaleDateString();
  return { title: title.slice(0, 120), intro: "", captions: new Map(), notes: [] };
}

function excerpt(body: string): string {
  const text = body.replace(/\s+/g, " ").trim();
  if (text.length <= CAPTION_LIMIT) return text;
  return text.slice(0, CAPTION_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + "…";
}

function combatSources(snapshot: SessionRecapSnapshot, scope: SessionRecapScope, inWindow: (at: string) => boolean): ReplaySource[] {
  const encounters = scope.session?.encounterIds ?? [];
  const combats = new Map(snapshot.combats.map((combat) => [combat.id, combat]));
  const moments: ReplaySource[] = [];
  const recorded = new Set<string>();
  for (const event of snapshot.combatAudit) {
    if (!inWindow(event.createdAt) || event.targetType !== "combat" || !event.targetId) continue;
    if (!["combat.started", "combat.ended", "combat.roundAdvanced"].includes(event.action)) continue;
    const after = recordValue(event.after);
    const encounterId = typeof after.encounterId === "string" ? after.encounterId : combats.get(event.targetId)?.encounterId;
    if (encounters.length && (!encounterId || !encounters.includes(encounterId))) continue;
    const label = event.action === "combat.started" ? "Combat began"
      : event.action === "combat.ended" ? "Combat ended" : "New round";
    const round = typeof after.round === "number" ? " · round " + after.round : "";
    const defeated = typeof after.defeatedCount === "number" && after.defeatedCount ? " · " + after.defeatedCount + " defeated" : "";
    const roster = Array.isArray(after.combatants) ? after.combatants.map((item) => recordValue(item).name)
      .filter((name): name is string => typeof name === "string").join(", ") : "";
    const original = label + round + defeated + (roster ? "\n" + roster : "");
    recorded.add(event.targetId + ":" + event.action);
    moments.push({ key: "combat:" + event.id, kind: "Combat", at: event.createdAt, original, text: excerpt(original), private: true });
  }
  // The snapshot normally bundles audit events only for the active combat.
  // For earlier fights, never present a last-update time as a known end time.
  for (const combat of combats.values()) {
    if (encounters.length && (!combat.encounterId || !encounters.includes(combat.encounterId))) continue;
    if (inWindow(combat.createdAt) && !recorded.has(combat.id + ":combat.started")) {
      const original = "Combat began";
      moments.push({ key: "start:" + combat.id, kind: "Combat", at: combat.createdAt, original, text: original, private: true });
    }
    if (!combat.active && inWindow(combat.updatedAt) && !recorded.has(combat.id + ":combat.ended")) {
      const count = combat.combatants.filter((item) => item.defeated).length;
      const original = "Last combat update · round " + combat.round + (count ? " · " + count + " defeated" : "");
      moments.push({ key: "update:" + combat.id, kind: "Combat", at: combat.updatedAt, original, text: original, private: true });
    }
  }
  return moments;
}

export function replaySources(snapshot: SessionRecapSnapshot, scope: SessionRecapScope, audience: ReplayAudience, notes: ReplaySource[] = []): ReplaySource[] {
  const inWindow = (value: string) => {
    const time = Date.parse(value);
    return time >= scope.startsAt.getTime() && time <= scope.endsAt.getTime();
  };
  const moments: ReplaySource[] = [];
  for (const message of recapChat(snapshot)) {
    if (!inWindow(message.createdAt)) continue;
    moments.push({
      key: "chat:" + message.id + ":" + message.updatedAt, kind: "Chat", at: message.createdAt,
      original: message.body, text: excerpt(message.body)
    });
  }
  for (const roll of recapRolls(snapshot, audience)) {
    if (!inWindow(roll.createdAt)) continue;
    const kept = keptD20s(roll);
    const text = recapRollText(roll, audience);
    const dice = kept.length ? "\nKept d20 · " + kept.join(", ") : "";
    moments.push({
      key: "roll:" + roll.id, kind: kept.includes(20) ? "Natural 20" : kept.includes(1) ? "Natural 1" : "Roll",
      at: roll.createdAt, original: text + dice, text: excerpt(text), total: roll.total, private: roll.visibility === "gm_only"
    });
  }
  if (audience === "gm_only") moments.push(...combatSources(snapshot, scope, inWindow));
  moments.push(...notes);
  return moments.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Preserve the opening and closing beats, standout dice and the first/last combat events. */
export function suggestedHighlights(moments: ReplaySource[]): Set<string> {
  const chosen = new Set<string>();
  const add = (item?: ReplaySource) => { if (item) chosen.add(item.key); };
  const chat = moments.filter((moment) => moment.kind === "Chat");
  const combat = moments.filter((moment) => moment.kind === "Combat");
  const rolls = moments.filter((moment) => moment.total !== undefined);
  add(chat[0]);
  add(chat.at(-1));
  add(combat[0]);
  add(combat.at(-1));
  add(rolls.reduce<ReplaySource | undefined>((best, item) => !best || item.total! > best.total! ? item : best, undefined));
  for (const item of moments) {
    if (chosen.size >= 12) break;
    if (item.kind === "Natural 20" || item.kind === "Natural 1" || item.kind === "Note") add(item);
  }
  return chosen;
}

export function selectedHighlights(draft: ReplayDraft, sources: ReplaySource[]): Set<string> {
  if (!draft.picked) return suggestedHighlights(sources);
  return new Set(sources.filter((item) => draft.picked!.has(item.key)).map((item) => item.key));
}

export function buildReplay(draft: ReplayDraft, selected: ReplaySource[], partial: boolean): Replay {
  const intro = [draft.intro.trim(), partial && "Earlier activity may be missing from this recap."].filter(Boolean).join("\n\n");
  return {
    title: draft.title.trim(), intro,
    moments: selected.map(({ kind, key, at, text }) => ({ kind, at, text: excerpt(draft.captions.get(key) ?? text) })),
  };
}

export function replayReady(replay: Replay): boolean {
  return !!replay.title && replay.moments.length > 0 && replay.moments.length <= REPLAY_LIMIT && replay.moments.every((moment) => !!moment.text);
}

// A readable, inert journal transcript doubles as the saved playback format.
// Stable UTC headings keep it portable between time zones and campaign archives.
const marker = "## Highlights\n\n";
export function replayTranscript(replay: Replay): string {
  return (replay.intro ? replay.intro + "\n\n" : "") + marker + replay.moments.map(({ at, kind, text }) => {
    const stamp = new Date(at).toISOString().slice(0, 19).replace("T", " ");
    return stamp + " UTC · " + kind + "\n" + text;
  }).join("\n\n");
}

export function parseReplay(title: string, body: string): Replay | undefined {
  if (body.length > 25_000) return;
  const lines = body.replace(/\r\n/g, "\n").trim();
  const divider = lines.lastIndexOf("\n\n" + marker);
  const start = divider < 0 ? 0 : divider + 2;
  if (!lines.startsWith(marker, start)) return;
  const sections = lines.slice(start + marker.length).split("\n\n");
  if (sections.length > REPLAY_LIMIT) return;
  const moments: ReplayMoment[] = [];
  for (const section of sections) {
    const row = section.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC · ([^\n]+)\n([^\n]+)$/);
    if (!row) return;
    const at = row[1] + "T" + row[2] + ".000Z";
    const kind = replayKinds.find((item) => item === row[3]);
    const text = row[4]?.trim();
    if (!kind || !text || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at || (moments.at(-1)?.at ?? "") > at) return;
    moments.push({ at, kind, text });
  }
  return { title, intro: lines.slice(0, start).trim(), moments };
}

export function replayJournal(replay: Replay, audience: ReplayAudience, idempotencyKey: string): JournalCreateOptions {
  return {
    kind: "entry", title: replay.title, body: replayTranscript(replay), visibility: audience,
    tags: "recap,session-highlights", visibleToUserIds: [], visibleToActorIds: [], links: [], idempotencyKey,
  };
}
