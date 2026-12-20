import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { sessionRecapScope, type SessionRecapSnapshot } from "./session-recap.js";
import { partialRecapHistory } from "./session-recap-sources.js";
import {
  buildReplay, CAPTION_LIMIT, initialReplayDraft, parseReplay, REPLAY_LIMIT, replayJournal, replayReady,
  replaySources, replayTranscript, selectedHighlights, suggestedHighlights, type Replay, type ReplayAudience, type ReplaySource,
} from "./session-replay.js";
import { replayDocument } from "./session-replay-download.js";
import { restoreReplayEdits, saveReplayEdits, saveReviewedReplay, validReplayEdits } from "./session-replay-draft.js";
import { createDeviceDraft } from "./use-device-draft.js";
import { createChatCorrections, invalidatesEarlierHistory, type ChatCorrection } from "./chat-corrections.js";
import { correctReplayHistory, initialReplayHistory, loadReplayHistory, withReplayHistory, type ReplayHistory } from "./session-replay-history.js";
import { ReplayTimeline } from "./session-replay-timeline.js";

const campaignId = "camp";
const start = "2026-10-30T23:58:00.000Z";
const rollTime = "2026-10-30T23:59:00.000Z";
const finish = "2026-10-31T00:04:00.000Z";
const publicLine = "We return at midnight.";
const timestamp = { campaignId, userId: "player-id", createdAt: start, updatedAt: start };
const message: ChatMessage = { ...timestamp, id: "chat-id", type: "plain", body: publicLine, visibility: "public", recipientUserIds: [] };
const roll: DiceRoll = {
  ...timestamp, id: "roll-id", visibility: "public", label: "Hidden actor", formula: "1d20+8", total: 28, createdAt: rollTime,
  terms: [{ type: "die", sides: 20, results: [20] }],
};

function fixture(): SessionRecapSnapshot {
  return {
    campaignSessions: [{ id: "session-id", number: 4, status: "completed", title: "Hidden gate", notes: "Hidden notes",
      startedAt: start, endedAt: finish, encounterIds: ["gate"] }],
    chat: [
      { ...message, id: "last", body: "At last!", createdAt: finish },
      { ...message, id: "prior", body: "Too early", createdAt: "2026-10-30T21:00:00.000Z" },
      message,
      { ...message, id: "whisper", type: "whisper", visibility: "whisper", body: "Secret whisper" },
      { ...message, id: "reply", replyToMessageId: "whisper", body: "Secret reply" },
      { ...message, id: "generated", type: "system", body: "Secret derivative" },
      { ...message, id: "filtered", body: "Secret roll link", rollId: "linked", visibility: "whisper" },
      { ...message, id: "later", body: "Too late", createdAt: "2026-10-31T00:04:00.001Z" },
    ],
    rolls: [
      roll,
      { ...roll, id: "gm", formula: "1d20", total: 1, terms: [{ type: "die", sides: 20, results: [1] }], visibility: "gm_only", label: "Hidden roll" },
      { ...roll, id: "linked", formula: "Secret linked roll" },
      { ...roll, id: "whisper", formula: "Secret whispered roll", visibility: "whisper" },
      { ...roll, id: "reroll", formula: "Secret reroll", heroicInspiration: { kind: "reroll", originalRollId: "whisper" } },
    ],
    combatAudit: [
      { id: "ended", targetType: "combat", targetId: "one", action: "combat.ended", createdAt: finish,
        after: { encounterId: "gate", combatants: [{ name: "Hidden guard" }], round: 4, defeatedCount: 1 } },
      { id: "wrong", targetType: "combat", targetId: "two", action: "combat.started", createdAt: start,
        after: { encounterId: "other", combatants: [{ name: "Unrelated wolf" }] } },
    ],
    actors: [], journals: [], tokens: [], combats: [],
  } as unknown as SessionRecapSnapshot;
}

function sessionScope(snapshot: SessionRecapSnapshot) {
  return sessionRecapScope(snapshot, new Date(finish), "session-id");
}

function source(text: string, index: number): ReplaySource {
  return { key: String(index), original: text, at: start, kind: "Chat", text };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("saving one recap with two edited drafts", () => {
  function edits(blocked = false) {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) {
        if (blocked) throw new Error("Quota exceeded");
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key)
    } });
    const scope = sessionScope(fixture());
    function copy(audience: ReplayAudience) {
      const draft = initialReplayDraft(scope, audience);
      draft.intro = audience === "public" ? "We cross the lake." : "The hidden trap.";
      const edits = saveReplayEdits(draft, scope, audience);
      const editor = createDeviceDraft<typeof edits | undefined>(audience, undefined,
        (candidate): candidate is typeof edits => validReplayEdits(candidate, audience));
      editor.setValue(edits);
      const submitted = editor.snapshot();
      return {
        draft, snapshot: editor.snapshot, canKeep: () => editor.hasStoredCopy(submitted),
        clear: vi.fn(() => editor.reset(undefined, submitted))
      };
    }
    const copies = { current: { public: copy("public"), gm_only: copy("gm_only") } };
    const replay = buildReplay(copies.current.public.draft, [source(publicLine, 1)], false);
    return { copies, values, replay };
  }

  it("keeps the GM draft editable when storage is blocked and sends only public writing", async () => {
    const { copies, replay } = edits(true);
    const create = vi.fn(async (_entry: ReturnType<typeof replayJournal>) => {});
    expect(await saveReviewedReplay(replay, "public", "public-key", create, copies)).toBe("gm_only");
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      visibility: "public", idempotencyKey: "public-key", body: expect.stringContaining("We cross the lake.")
    }));
    expect(JSON.stringify(create.mock.calls)).not.toMatch(/hidden trap|Hidden gate/);
    expect(copies.current.public.snapshot().value).toBeUndefined();
    expect(copies.current.gm_only.snapshot().value?.intro).toBe("The hidden trap.");
    expect(copies.current.gm_only.clear).not.toHaveBeenCalled();
  });

  it.each(["deleted", "replaced"])("rechecks the hidden draft after a delayed save when another tab %s it", async (action) => {
    const { copies, values, replay } = edits();
    let release!: () => void;
    const response = new Promise<void>((resolve) => { release = resolve; });
    const saving = saveReviewedReplay(replay, "public", "public-key", () => response, copies);
    expect(copies.current.gm_only.canKeep()).toBe(true);
    if (action === "deleted") values.delete("gm_only");
    else values.set("gm_only", "another tab");
    release();
    expect(await saving).toBe("gm_only");
    expect(copies.current.gm_only.snapshot().value?.intro).toBe("The hidden trap.");
    expect(values.get("gm_only")).toBe(action === "deleted" ? undefined : "another tab");
  });

  it("keeps newer or unconfirmed edits intact", async () => {
    const { copies, values, replay } = edits();
    await expect(saveReviewedReplay(replay, "public", "key", async () => { throw new Error("Offline"); }, copies)).rejects.toThrow("Offline");
    expect(values.size).toBe(2);
    const saving = saveReviewedReplay(replay, "public", "key", async () => {}, copies);
    copies.current.public = { ...copies.current.public, draft: { ...copies.current.public.draft, title: "Newer edits" } };
    expect(await saving).toBe("public");
    expect(copies.current.public.clear).not.toHaveBeenCalled();
  });

  it("allows closing after a GM save when the public copy is verified", async () => {
    const { copies, values } = edits();
    const privateReplay = buildReplay(copies.current.gm_only.draft, [source("Private moment", 1)], false);
    expect(await saveReviewedReplay(privateReplay, "gm_only", "gm-key", async () => {}, copies)).toBeUndefined();
    expect([...values.keys()]).toEqual(["public"]);
  });
});

describe("session highlight sources and edits", () => {
  it("restores authored edits without caching sources or retaining a changed chat selection", () => {
    const original = fixture();
    const scope = sessionScope(original);
    const chat = replaySources(original, scope, "public").find((item) => item.text === publicLine)!;
    const note = { ...chat, kind: "Note" as const, key: "highlights:custom" };
    const draft = {
      ...initialReplayDraft(scope, "public"), notes: [note], picked: new Set([note.key, chat.key]),
      previousPicks: new Set([chat.key]), captions: new Map([[note.key, "My note"], [chat.key, "Edited speech"]]),
    };
    const stored = saveReplayEdits(draft, scope, "public");
    const raw = JSON.stringify(stored);
    expect(raw).not.toContain(publicLine);
    expect(raw).not.toMatch(/Hidden|Secret/);
    expect(validReplayEdits(JSON.parse(raw), "public")).toBe(true);
    expect(validReplayEdits(stored, "gm_only")).toBe(false);
    for (const bad of [{ notes: [chat] }, { notes: [null] }, { picked: ["k", 2] }, { captions: [["key", null]] }]) {
      expect(validReplayEdits({ ...stored, ...bad }, "public")).toBe(false);
    }
    const restored = restoreReplayEdits(JSON.parse(raw));
    expect(restored.previousPicks).toEqual(new Set([chat.key]));
    const changed = fixture();
    changed.chat = changed.chat.map((item) => item.id === message.id ? { ...item, updatedAt: finish, body: "Revised" } : item);
    const sources = replaySources(changed, scope, "public", restored.notes);
    const selected = selectedHighlights(restored, sources);
    expect(selected).toEqual(new Set([note.key]));
    const result = buildReplay(restored, sources.filter((row) => selected.has(row.key)), false);
    expect(result.moments).toEqual([{ kind: "Note", at: chat.at, text: "My note" }]);
  });

  it("scopes by inclusive dates, keeps private drafts separate and never derives from whispers", () => {
    const snapshot = fixture();
    const scope = sessionScope(snapshot);
    const shared = replaySources(snapshot, scope, "public");
    expect(shared.map(({ kind, text }) => [kind, text])).toEqual([
      ["Chat", publicLine], ["Natural 20", "1d20+8 = 28"], ["Chat", "At last!"],
    ]);
    const gm = replaySources(snapshot, scope, "gm_only");
    expect(gm.map((row) => row.kind)).toEqual(["Chat", "Natural 20", "Natural 1", "Chat", "Combat"]);
    expect(JSON.stringify(gm)).toContain("Hidden guard");
    expect(JSON.stringify(gm)).toContain("Hidden roll");
    expect(JSON.stringify(gm)).not.toMatch(/Secret|Unrelated|Too early|Too late/);
    const draft = initialReplayDraft(scope, "public");
    const privateDraft = initialReplayDraft(scope, "gm_only");
    privateDraft.captions.set(shared[0]!.key, "A GM-only caption");
    expect(privateDraft.title).toContain("Hidden gate");
    const payload = replayJournal(buildReplay(draft, shared, false), "public", "retry");
    expect(JSON.stringify(payload)).not.toMatch(/Hidden|Secret|GM-only|player-id|roll-id|chat-id|session-id/);
    expect(payload).toMatchObject({ visibility: "public", visibleToUserIds: [], visibleToActorIds: [], links: [], tags: "recap,session-highlights" });
  });

  it("offers a compact set of suggested highlights based on kept dice, chat and the largest result", () => {
    const snapshot = fixture();
    snapshot.rolls = [
      { ...roll, id: "disadvantage", terms: [{ type: "die", sides: 20, results: [20, 1], kept: [1] }], total: 9 },
      { ...roll, id: "largest", formula: "10d20", terms: [], total: 101 },
      ...Array.from({ length: 40 }, (_, index) => ({ ...roll, id: "lucky" + index })),
    ];
    const sources = replaySources(snapshot, sessionScope(snapshot), "public");
    const picks = suggestedHighlights(sources);
    expect(sources[1]?.kind).toBe("Natural 1");
    expect(picks).toContain("roll:disadvantage");
    expect(picks).toContain("roll:largest");
    expect(picks.size).toBe(12);
    expect(picks.has(sources.at(-1)!.key)).toBe(true);
  });

  it("labels the last update of a historical combat without claiming an exact ending", () => {
    const snapshot = fixture();
    snapshot.combatAudit = [];
    snapshot.combats = [
      { id: "yes", encounterId: "gate", createdAt: start, updatedAt: finish, active: false, round: 6, combatants: [] },
      { id: "other", encounterId: "road", createdAt: start, updatedAt: finish, active: false, round: 2, combatants: [] },
    ] as unknown as SessionRecapSnapshot["combats"];
    const scope = sessionScope(snapshot);
    const combats = replaySources(snapshot, scope, "gm_only").filter((item) => item.kind === "Combat");
    expect(combats.map((item) => item.text)).toEqual(["Combat began", "Last combat update · round 6"]);
    expect(replaySources(snapshot, scope, "public").some((item) => item.kind === "Combat")).toBe(false);
  });

  it("retains text when a pick is reversed and removes stale edits if the source is replaced", () => {
    const snapshot = fixture();
    const scope = sessionScope(snapshot);
    const draft = initialReplayDraft(scope, "public");
    const moments = replaySources(snapshot, scope, "public");
    const key = moments[0]!.key;
    draft.captions.set(key, "New\ncaption");
    draft.picked = new Set();
    expect(selectedHighlights(draft, moments).size).toBe(0);
    draft.picked.add(key);
    expect(selectedHighlights(draft, moments)).toContain(key);
    const visible = moments.filter((row) => draft.picked?.has(row.key));
    const edited = buildReplay(draft, visible, false);
    expect(edited.moments[0]?.text).toBe("New caption");
    expect(visible[0]?.original).toBe(publicLine);
    snapshot.chat = snapshot.chat.map((row) => row.id !== message.id ? row : { ...row, body: "Edited", updatedAt: finish });
    expect(selectedHighlights(draft, replaySources(snapshot, scope, "public")).size).toBe(0);
    expect(replayReady(buildReplay(draft, [], false))).toBe(false);
    expect(replayReady(buildReplay(draft, Array(REPLAY_LIMIT + 1).fill(visible[0]), false))).toBe(false);
  });

  it("bounds the caption without breaking an emoji, retains its source and supports keyboard scrubbing", () => {
    const snapshot = fixture();
    const original = "A".repeat(CAPTION_LIMIT - 2) + "🎲🎲🎲";
    snapshot.chat = [{ ...message, body: original }];
    snapshot.rolls = [roll];
    const sources = replaySources(snapshot, sessionScope(snapshot), "public");
    expect(sources[0]?.text).toBe("A".repeat(CAPTION_LIMIT - 2) + "…");
    expect(sources[0]?.original).toBe(original);
    const html = renderToStaticMarkup(<ReplayTimeline moments={sources} cursor={sources[1]!.key} jump={vi.fn()} />);
    expect(html).toContain('aria-label="Replay position"');
    expect(html).toContain('aria-valuetext="2 of 2');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Play replay");
  });
});

describe("saved and portable replay", () => {
  it("round-trips readable UTC headings and marker-like player text across line ending conventions", () => {
    const draft = initialReplayDraft(sessionScope(fixture()), "public");
    draft.intro = "Story so far\n\n## Highlights\n\nOpening the vault.";
    const replay = buildReplay(draft, [source("## Highlights", 0), source("The end.", 1)], true);
    const body = replayTranscript(replay);
    expect(body).toContain("Earlier activity may be missing");
    expect(body).toContain("2026-10-30 23:58:00 UTC · Chat");
    expect(parseReplay(draft.title, body.replaceAll("\n", "\r\n"))).toEqual(replay);
    expect(parseReplay(draft.title, body.replaceAll("23:58", "25:15"))).toBeUndefined();
    expect(parseReplay(draft.title, body.replace("UTC · Chat", "UTC · Unknown"))).toBeUndefined();
    expect(parseReplay(draft.title, body.repeat(500))).toBeUndefined();
    expect(parseReplay(draft.title, "A regular journal")).toBeUndefined();
  });

  it("keeps captions inert and uses local navigation in the downloadable file", () => {
    const replay: Replay = {
      title: '</title><img src="https://example.test">',
      intro: "<style>h1{display:none}</style>",
      moments: [source("<script>alert('x')</script>", 0), source("One & two", 1)],
    };
    const html = replayDocument(replay, true);
    expect(html).toContain("Private copy");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('href="#moment-2"');
    expect(html).toContain('href="#moment-1"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("One &amp; two");
    expect(html).not.toMatch(/<script|<img|<style>h1/);
  });
});

describe("bounded source history", () => {
  function bounded() {
    const snapshot = fixture();
    const meta = { returned: 1, total: 10, truncated: true };
    snapshot.history = { limit: 1, collections: { chat: meta, rolls: meta, "bundled.combatAudit": meta } };
    snapshot.chat = [message];
    snapshot.rolls = [roll];
    return snapshot;
  }

  it("resets earlier pages for cascading or redacted removals but keeps unrelated history", () => {
    expect(invalidatesEarlierHistory("scene.deleted", false)).toBe(true);
    expect(invalidatesEarlierHistory("chat.message.deleted", true)).toBe(true);
    expect(invalidatesEarlierHistory("chat.message.deleted", false)).toBe(false);
    expect(invalidatesEarlierHistory("handout.updated", true)).toBe(false);
  });

  it("forwards corrections to active readers of this table only, without replaying them to the next reader", () => {
    const table = createChatCorrections();
    const notify = vi.fn();
    const stop = table.subscribe(notify);
    const edit: ChatCorrection = { kind: "message", message, edit: true };
    const deletion: ChatCorrection = { kind: "delete", id: message.id };
    createChatCorrections().publish(edit);
    table.publish({ kind: "message", message });
    table.publish({ kind: "roll", roll });
    expect(notify).not.toHaveBeenCalled();
    table.publish(edit);
    table.publish(deletion);
    table.invalidate();
    table.publish({ kind: "roll", roll: { ...roll, heroicInspiration: {
      kind: "reroll", actorId: "hero", originalRollId: "prior", selectedTermIndex: 0,
      selectedResultIndex: 0, originalResult: 3, replacementResult: 20,
    } } });
    expect(notify.mock.calls).toEqual([[edit], [deletion], [{ kind: "invalidate" }], [{ kind: "invalidate" }]]);
    stop();
    table.publish(edit);
    const next = vi.fn();
    table.subscribe(next);
    expect(notify).toHaveBeenCalledTimes(4);
    expect(next).not.toHaveBeenCalled();
  });

  it("honors moderation on earlier messages and ignores missing, repeated and superseded edits", () => {
    const snapshot = bounded();
    const old = { ...message, id: "old" };
    const history = { ...initialReplayHistory(snapshot), chat: { records: [old], more: true, cursor: "next" } };
    const edit: ChatCorrection = { kind: "message", edit: true, message: { ...old, updatedAt: finish, moderationStatus: "follow_up" } };
    const updated = correctReplayHistory(history, edit);
    expect(updated.chat).toEqual({ ...history.chat, records: [edit.message] });
    expect(history.chat.records).toEqual([old]);
    expect(correctReplayHistory(updated, edit)).toBe(updated);
    expect(correctReplayHistory(updated, { ...edit, message: old })).toBe(updated);
    expect(correctReplayHistory(updated, { ...edit, message })).toBe(updated);
    const sources = (pages: ReplayHistory) => replaySources(withReplayHistory(snapshot, pages), sessionScope(snapshot), "public");
    expect(sources(history)).toHaveLength(2);
    expect(sources(updated)).toHaveLength(1);
  });

  it("removes the linked roll from earlier sources even if the deleted message is on another page", () => {
    const chat = { records: [{ ...message, rollId: roll.id }], more: true, cursor: "chat-page" };
    const rolls = { records: [roll], more: false };
    const removed = correctReplayHistory({ chat, rolls }, { kind: "delete", id: message.id });
    expect(removed.chat.records).toEqual([]);
    expect(removed.rolls.records).toEqual([]);
    const unlinked = correctReplayHistory({ chat, rolls }, { kind: "delete", id: "unloaded", rollId: roll.id });
    expect(unlinked.chat.records).toEqual(chat.records);
    expect(unlinked.rolls.records).toEqual([]);
  });

  it("requires a public link for a roll while chat is partial, then follows campaign-scoped cursors without duplicates", async () => {
    const snapshot = bounded();
    const scope = sessionScope(snapshot);
    expect(replaySources(snapshot, scope, "public").map((item) => item.kind)).toEqual(["Chat"]);
    const earlier = { ...message, id: "earlier", body: "Wait!" };
    const link = { ...message, id: "link", type: "roll", rollId: roll.id };
    const apiGet = vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
      if (path.includes("/rolls")) return { items: [roll], pagination: { totalCount: 1 } };
      if (path.includes("cursor=")) return { items: [earlier, link], pagination: { totalCount: 3 } };
      return { items: [message, earlier], pagination: { totalCount: 3, nextCursor: "read+more" } };
    });
    const signal = new AbortController().signal;
    const result = await loadReplayHistory(campaignId, initialReplayHistory(snapshot), snapshot, signal);
    const updated = withReplayHistory(snapshot, result);
    expect(apiGet).toHaveBeenCalledWith("/api/v1/chat/messages?campaignId=camp&limit=200&cursor=read%2Bmore", { signal });
    expect(updated.chat).toHaveLength(3);
    expect(updated.rolls).toHaveLength(1);
    expect(replaySources(updated, scope, "public").map((item) => item.kind)).toEqual(["Chat", "Chat", "Natural 20"]);
    expect(partialRecapHistory(updated, "public")).toBe(false);
    expect(partialRecapHistory(updated, "gm_only")).toBe(true);
    expect(snapshot.history?.collections.chat?.truncated).toBe(true);
  });

  it("caps work per click and rejects mixed-campaign pages", async () => {
    const snapshot = bounded();
    const signal = new AbortController().signal;
    let calls = 0;
    const apiGet = vi.spyOn(api, "apiGet").mockImplementation(async () =>
      ({ items: [message], pagination: { nextCursor: String(++calls), totalCount: 2_500 } }));
    const earlier = await loadReplayHistory(campaignId, initialReplayHistory(snapshot), snapshot, signal);
    expect(calls).toBe(10);
    expect(earlier.chat.more && earlier.rolls.more).toBe(true);
    apiGet.mockResolvedValue({ items: [{ ...message, campaignId: "other" }], pagination: {} });
    await expect(loadReplayHistory(campaignId, earlier, snapshot, signal)).rejects.toThrow("does not match");
  });
});
