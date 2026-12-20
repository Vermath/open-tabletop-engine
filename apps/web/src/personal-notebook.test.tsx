import type { Actor, JournalEntry } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { JournalPanel } from "./journal-panel.js";
import { clearSession } from "./api.js";
import { watchNotebookSession } from "./notebook-session.js";
import { allowOfflineNotebook, forgetOfflineNotebook, offlineNotebookOwner, offlineNotebookPointer, readOfflineNotebook, reconcileOfflineNotebook } from "./offline-notebook.js";
import { NotebookEditor } from "./personal-notebook-editor.js";
import PersonalNotebook from "./personal-notebook-panel.js";
import {
  canKeepBoth, discardDamagedCopy, loadNotebook, NotebookChangedError, restoreNotebook, reviewSavedNotebook, saveNotebook,
} from "./personal-notebook-store.js";
import {
  decodeNotes, encodeNotes, matchingNotes, notebookKey, notebookLimits, notebookTargets, notesAsText, reviewNotebook,
  type NotebookContext, type PersonalNote,
} from "./personal-notebook.js";

const campaignId = "camp";
const userId = "player";
const createdAt = "2026-10-22T01:00:00.000Z";
const seat: CampaignMemberInfo = {
  id: "seat", userId, campaignId, active: true, role: "player", createdAt, updatedAt: createdAt,
  user: { id: userId, displayName: "Player", email: "unused" }, permissions: ["campaign.read", "journal.read", "actor.read", "scene.read"],
};
const key = notebookKey(seat);
const at = Date.parse(createdAt);
const entry: PersonalNote = {
  id: "note-1", text: "Speak with the ferryman.", task: true, done: false, pinned: true,
  createdAt: at, updatedAt: at, link: { kind: "journal", id: "folio-1" },
};
const memo: PersonalNote = {
  id: "note-2", text: "Find the lost shrine", task: false, done: false, pinned: false, createdAt: at, updatedAt: at,
};
const journal = { campaignId, id: "folio-1", title: "Lake crossing", body: "Other text", visibility: "public", visibleToUserIds: [], visibleToActorIds: [] } as unknown as JournalEntry;
const actors = [{ campaignId, id: "friend", name: "Elio", ownerUserId: userId }] as Actor[];

function storageFixture() {
  const memory = new Map<string, string>();
  const saved = new Map<string, string>();
  const storage = {
    getItem: (name: string) => saved.get(name) ?? null,
    setItem: vi.fn((name: string, value: string) => saved.set(name, value)),
    removeItem: vi.fn((name: string) => saved.delete(name)),
  };
  vi.stubGlobal("localStorage", storage);
  return { memory, saved, storage };
}

afterEach(() => vi.unstubAllGlobals());

describe("personal notes stay with the signed-in seat", () => {
  it.each([
    { reason: "logout", name: "otte:sessionTransport", before: "cookie", after: null },
    { reason: "account switch", name: "otte:userId", before: userId, after: "gm" },
  ])("clears only this tab’s temporary writing on a sibling tab’s $reason", ({ name, before, after }) => {
    const { storage, memory, saved } = storageFixture();
    const browser = Object.assign(new EventTarget(), { localStorage: storage });
    vi.stubGlobal("window", browser);
    saveNotebook(memory, loadNotebook(key, memory), [entry], false);
    const other = notebookKey({ ...seat, campaignId: "another" });
    saveNotebook(memory, loadNotebook(other, memory), [memo]);
    // A second login can finish before this tab processes the sign-out event.
    saved.set("otte:userId", userId);
    saved.set("otte:sessionTransport", "cookie");
    saved.set(offlineNotebookPointer, other);
    const persisted = new Map(saved);
    const end = vi.fn();
    const stop = watchNotebookSession(userId, memory, end);
    const send = (key: string, oldValue: string | null, newValue: string | null, storageArea: object = storage) =>
      browser.dispatchEvent(Object.assign(new Event("storage"), { key, oldValue, newValue, storageArea }));
    browser.dispatchEvent(new Event("offline"));
    send("/t/tbl_another_public_table:" + name, before, after);
    send(name, before, after, {});
    send("otte:userId", null, userId);
    send("otte:sessionTransport", null, "cookie");
    expect(end).not.toHaveBeenCalled();
    expect(loadNotebook(key, memory).notes).toEqual([entry]);
    send(name, before, after);
    send("otte:sessionTransport", null, "cookie");
    expect(end).toHaveBeenCalledOnce();
    expect(memory.size).toBe(0);
    expect(saved).toEqual(persisted);
    stop();
  });

  it("explains expiring links and keeps a second publication separate until a backup is reviewed", async () => {
    const { memory, saved } = storageFixture();
    const context: NotebookContext = { session: memory, openActor: vi.fn(), openScene: vi.fn(), scenes: [] };
    async function open(path: string) {
      vi.stubGlobal("location", new URL(path, "https://relay.test"));
      vi.resetModules();
      const { default: Panel } = await import("./personal-notebook-panel.js");
      const { notebookKey, allowOfflineNotebook } = await import("./offline-notebook.js");
      const render = () => renderToStaticMarkup(<Panel seat={seat} context={context} journals={[journal]} actors={[]}
        close={vi.fn()} onJournal={vi.fn()} />);
      return { storage: notebookKey(seat), allowOfflineNotebook, render };
    }
    const first = await open("/t/tbl_synthetic_public_table_A/");
    const current = saveNotebook(memory, loadNotebook(first.storage, memory), [entry], true, { text: "Unfinished", link: "", task: false });
    expect(first.render()).toContain("This link can expire");
    expect(first.render()).toContain(entry.text);
    expect(first.allowOfflineNotebook(seat)).toBe(false);
    const second = await open("/t/tbl_synthetic_public_table_B/");
    expect(second.storage).not.toBe(first.storage);
    expect(second.render()).not.toMatch(/ferryman|Unfinished/);
    const backup = new File([encodeNotes(current.notes, true)], "private.json");
    const { additions } = await reviewNotebook(backup, []);
    expect(additions[0]?.link).toBeUndefined();
    expect(saved.get(second.storage)).toBeUndefined();
    saveNotebook(memory, loadNotebook(second.storage, memory), additions);
    expect(second.render()).toContain(entry.text);
    expect(second.render()).not.toMatch(/Unfinished/);
    expect(saved.get(first.storage)).toBe(current.raw);
    expect((await open("/")).render()).not.toContain("This link can expire");
  });

  it("links just one existing notebook offline by consent, without copying personal content", () => {
    const { saved, memory } = storageFixture();
    saveNotebook(memory, loadNotebook(key, memory), [entry], true, { text: "Private thread", link: "", task: false });
    expect(allowOfflineNotebook(seat)).toBe(false);
    saved.set("otte:userId", userId);
    saved.set("otte:sessionTransport", "cookie");
    expect(readOfflineNotebook()).toBeUndefined();
    expect(allowOfflineNotebook(seat)).toBe(true);
    expect(readOfflineNotebook()).toEqual(key);
    expect(saved.get(offlineNotebookPointer)).toEqual(key);
    expect(Array.from(saved.values()).filter(raw => raw.includes("Private thread"))).toHaveLength(1);
    const other = { ...seat, campaignId: "different" };
    expect(allowOfflineNotebook(other)).toBe(true);
    expect(forgetOfflineNotebook(key)).toBe(true);
    expect(readOfflineNotebook()).toBe(notebookKey(other));
    clearSession();
    expect(saved.get(offlineNotebookPointer)).toBeUndefined();
    expect(saved.get(key)).toContain(entry.text);
  });

  it("fails closed for session-only, stale or unrecognized offline references", () => {
    const { saved, memory } = storageFixture();
    saved.set("otte:userId", userId);
    saved.set("otte:sessionTransport", "cookie");
    for (const name of ["otte:userId", key + " ", "otte:personal-notes:1:{}", notebookKey({ ...seat, userId: "different" })]) {
      saved.set(offlineNotebookPointer, name);
      expect(readOfflineNotebook()).toBeUndefined();
    }
    expect(allowOfflineNotebook({ ...seat, permissions: ["campaign.read"] })).toBe(false);
    expect(allowOfflineNotebook({ ...seat, active: false })).toBe(false);
    expect(allowOfflineNotebook(seat)).toBe(true);
    const campaigns = [{ id: campaignId }];
    reconcileOfflineNotebook(userId, campaigns, campaignId, [seat]);
    expect(readOfflineNotebook()).toBe(key);
    reconcileOfflineNotebook(userId, campaigns, campaignId, [{ ...seat, id: "replacement" }]);
    expect(readOfflineNotebook()).toBeUndefined();
    allowOfflineNotebook(seat);
    reconcileOfflineNotebook(userId, []);
    expect(readOfflineNotebook()).toBeUndefined();
    allowOfflineNotebook(seat);
    saveNotebook(memory, loadNotebook(key, memory), [entry], false);
    expect(readOfflineNotebook()).toBeUndefined();
    expect(allowOfflineNotebook(seat)).toBe(false);
    expect(saved.get(offlineNotebookPointer)).toBeUndefined();
  });

  it("distinguishes blocked identity reads from an explicit offline sign-out or account switch", () => {
    const { saved, storage } = storageFixture();
    saved.set("otte:userId", userId);
    saved.set("otte:sessionTransport", "cookie");
    expect(allowOfflineNotebook(seat)).toBe(true);
    const change = (name: string, newValue: string | null) =>
      ({ key: name, newValue, storageArea: localStorage } as StorageEvent);
    const switched = change("otte:userId", "someone-else");
    const logout = change("otte:sessionTransport", null);
    const read = vi.spyOn(storage, "getItem").mockImplementation(name => {
      if (name === "otte:userId") throw new Error("blocked");
      return saved.get(name) ?? null;
    });
    expect(readOfflineNotebook()).toBeUndefined();
    expect(offlineNotebookOwner(key)).toBe("unavailable");
    expect(offlineNotebookOwner(key, change("otte:userId", userId))).toBe("unavailable");
    expect(offlineNotebookOwner(key, switched)).toBe("revoked");
    expect(offlineNotebookOwner(key, logout)).toBe("revoked");
    read.mockRestore();
    expect(offlineNotebookOwner(key)).toBe("active");
    expect(offlineNotebookOwner(key, switched)).toBe("revoked");
    expect(offlineNotebookOwner(key, logout)).toBe("revoked");
  });

  it("does not mark an ignored browser write as saved", () => {
    const { memory, storage } = storageFixture();
    storage.setItem.mockImplementationOnce(() => new Map());
    expect(() => saveNotebook(memory, loadNotebook(key, memory), [entry])).toThrow("couldn’t update");
  });

  it.each(["damaged", "unavailable"])("offers a file if the offline notebook is %s at open", (problem) => {
    const { saved, storage } = storageFixture();
    saved.set("otte:userId", userId);
    saved.set("otte:sessionTransport", "cookie");
    expect(allowOfflineNotebook(seat)).toBe(true);
    const original = problem === "damaged" ? "unreadable private content" : encodeNotes([entry]);
    saved.set(key, original);
    const shortcut = readOfflineNotebook();
    expect(shortcut).toBe(key);
    if (problem === "unavailable") vi.spyOn(storage, "getItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    const open = () => renderToStaticMarkup(<NotebookEditor storageKey={shortcut!} close={vi.fn()} />);
    const html = open();
    expect(html).toContain(problem === "damaged" ? "contents are untouched" : "Browser storage is unavailable");
    expect(html).toContain("This draft will disappear when you close My notes");
    expect(html).toContain("Save draft file</button>");
    expect(html).not.toMatch(/temporary notes|Autosaves|Add note|Save backup|Task|Retry autosave|Review saved copy|aria-keyshortcuts/);
    expect(html).not.toContain(original);
    expect(html).not.toContain(entry.text);
    expect(saved.get(key)).toBe(original);
    expect(readOfflineNotebook()).toBe(key);
    if (problem === "unavailable") {
      expect(open()).toContain(entry.text);
      expect(open()).toContain("Add note");
    } else {
      const context = { session: new Map<string, string>(), openActor: vi.fn(), openScene: vi.fn(), scenes: [] };
      const live = renderToStaticMarkup(<PersonalNotebook context={context} seat={seat} journals={[]} actors={[]}
        close={vi.fn()} onJournal={vi.fn()} />);
      expect(live).toContain("You can still take temporary notes");
      expect(live).toContain("Files and storage");
    }
  });

  it("allows readers to take notes without giving them shared journal controls", () => {
    const context = { session: new Map(), scenes: [], openActor: vi.fn(), openScene: vi.fn() };
    const render = (member: CampaignMemberInfo) => renderToStaticMarkup(<JournalPanel campaignId={campaignId} currentUserId={userId}
      journals={[]} members={[member]} actors={[]} linkTargets={[]} notebook={context} onOpenJournal={vi.fn()}
      canCreate={false} canUpdate={false} canDelete={false} canReadHistory={false} canCanonReview={false}
      onCreate={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} onGenerateRecap={vi.fn()} onCanonReview={vi.fn()} />);
    expect(render(seat)).toContain("My notes");
    expect(render(seat)).not.toContain("New journal record");
    for (const invalid of [{ active: false }, { userId: "someone-else" }, { campaignId: "other" }, { permissions: [] }]) {
      expect(render({ ...seat, ...invalid })).not.toContain("My notes");
    }
  });

  it("keeps temporary changes in memory and moves rather than duplicates a device copy", () => {
    const { memory, saved, storage } = storageFixture();
    const firstVisit = loadNotebook(key, memory);
    expect(firstVisit.device).toBe(true);
    expect(storage.setItem).not.toHaveBeenCalled();
    const temporary = saveNotebook(memory, firstVisit, [entry], false);
    expect(loadNotebook(key, new Map()).device).toBe(false);
    expect(saved.get(key)).not.toContain(entry.text);
    expect(loadNotebook(key, memory).notes).toEqual([entry]);
    expect(loadNotebook(key, new Map()).notes).toEqual([]);
    const persisted = saveNotebook(memory, temporary, [entry], true);
    expect(memory.size).toBe(0);
    expect(loadNotebook(key, new Map())).toEqual(persisted);
    expect(saved.get(key)).not.toMatch(/Player|Lake crossing|Other text/);
    for (const other of [{ campaignId: "other" }, { userId: "other" }, { id: "joined-again" }, { role: "gm" as const }]) {
      expect(loadNotebook(notebookKey({ ...seat, ...other }), memory).notes).toEqual([]);
    }
    saved.set("unrelated", "keep");
    const restored = saveNotebook(memory, persisted, [entry], false);
    expect(saved).toEqual(new Map([["unrelated", "keep"], [key, "session-only"]]));
    expect(loadNotebook(key, memory).notes).toEqual([entry]);
    saveNotebook(memory, restored, []);
    expect(memory.size).toBe(0);
  });

  it("restores unfinished edits without duplicating entries, leaking drafts into backups or losing old versions", () => {
    const { memory, saved } = storageFixture();
    saved.set(key, encodeNotes([entry]));
    const legacy = loadNotebook(key, memory);
    const draft = { text: "New clue", task: true, edit: entry.id, link: "journal:folio-1" };
    const editing = saveNotebook(memory, legacy, legacy.notes, true, draft);
    expect(loadNotebook(key, new Map())).toEqual(editing);
    expect(encodeNotes(editing.notes, true)).not.toContain(draft.text);
    expect(() => decodeNotes(editing.raw!, true)).toThrow();
    expect(() => saveNotebook(memory, legacy, legacy.notes, true, draft)).toThrow("another tab");
    for (const invalid of [{ edit: "missing" }, { link: "raw secret" }, { text: "x".repeat(notebookLimits.text + 1) }, { task: 1 }]) {
      const raw = JSON.stringify({ ...JSON.parse(editing.raw!), draft: { ...draft, ...invalid } });
      saved.set(key, raw);
      expect(loadNotebook(key, new Map()).problem).toBe("damaged");
      expect(saved.get(key)).toEqual(raw);
    }
    saved.set(key, editing.raw!);
    const finished = saveNotebook(memory, editing, [{ ...entry, text: draft.text }]);
    expect(loadNotebook(key, new Map())).toEqual(finished);
    expect(finished.draft).toBeUndefined();
    expect(finished.raw?.match(/New clue/g)).toHaveLength(1);
  });

  it("keeps drafts usable when storage is unavailable and never silently persists them later", () => {
    const { memory, storage } = storageFixture();
    const draft = { text: "Only here", task: false, link: "" };
    vi.spyOn(storage, "getItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    const book = loadNotebook(key, memory);
    expect(book.problem).toBe("unavailable");
    const next = saveNotebook(memory, book, [], book.device, draft);
    expect(next.draft).toEqual(draft);
    expect(storage.setItem).not.toHaveBeenCalled();
    const reopened = loadNotebook(key, memory);
    expect(reopened.problem).toBeUndefined();
    expect(reopened).toMatchObject({ device: false, draft });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(loadNotebook(key, new Map()).draft).toBeUndefined();
    const optedOut = saveNotebook(memory, loadNotebook(key, new Map()), [], false, draft);
    const onboard = saveNotebook(memory, optedOut, [], true, draft);
    expect(loadNotebook(key, new Map())).toEqual(onboard);
    expect(memory.size).toBe(0);
  });

  it("never overwrites a damaged or stale browser copy, and preserves notes on quota errors", () => {
    const { memory, saved, storage } = storageFixture();
    saved.set(key, "broken");
    const damaged = loadNotebook(key, memory);
    expect(damaged.problem).toBe("damaged");
    expect(() => saveNotebook(memory, damaged, [entry], true)).toThrow("storage");
    expect(saved.get(key)).toBe("broken");
    const temporary = saveNotebook(memory, damaged, [entry]);
    saved.set(key, "changed");
    expect(() => discardDamagedCopy(temporary)).toThrow("another tab");
    saved.set(key, "broken");
    const repaired = discardDamagedCopy(temporary);
    expect(repaired.notes).toEqual([entry]);
    storage.setItem.mockImplementationOnce(() => { throw new Error("quota"); });
    expect(() => saveNotebook(memory, repaired, [memo], true)).toThrow("unchanged");
    expect(loadNotebook(key, memory).notes).toEqual([entry]);
    const original = saveNotebook(memory, repaired, [entry], true);
    const newer = saveNotebook(memory, original, [memo]);
    expect(() => saveNotebook(memory, original, [])).toThrow("another tab");
    expect(() => saveNotebook(memory, original, [], false)).toThrow("another tab");
    expect(loadNotebook(key, memory)).toEqual(newer);
  });

  it("matches canonically equivalent notes and live titles without rewriting backups or exposing a revoked link", () => {
    const text = "سؤال ٤ · Cafe\u0301 🦊";
    const note = { ...entry, text };
    const reference = { ...journal, title: "הדרך · Noe\u0308l" };
    const targets = notebookTargets(seat, [reference], actors, []);
    for (const query of ["CAFÉ", "سؤال", "Noël"]) expect(matchingNotes([note], "all", query, targets)).toEqual([note]);
    expect(matchingNotes([note], "all", "Cafe", targets)).toEqual([]);
    expect(matchingNotes([note], "all", "Noël", new Map())).toEqual([]);

    const { memory } = storageFixture();
    saveNotebook(memory, loadNotebook(key, memory), [note], true, { task: false, text, link: "" });
    const book = loadNotebook(key, memory);
    expect(book.draft?.text).toBe(text);
    expect(decodeNotes(encodeNotes(book.notes, true), true)[0]?.text).toBe(text);
    expect(notesAsText(book.notes)).toContain(text);
    expect(book.raw).not.toContain(reference.title);
    const html = renderToStaticMarkup(<PersonalNotebook seat={seat} context={{ session: memory, openActor: vi.fn(), openScene: vi.fn(), scenes: [] }}
      journals={[reference]} actors={[]} close={vi.fn()} onJournal={vi.fn()} />);
    expect(html).toContain(`<p dir="auto">${text}</p>`);
    expect(html).toContain(`<bdi>${reference.title}</bdi>`);
    expect(html).toContain('<textarea dir="auto"');
  });

  it("resolves links, labels and search anew after a visibility or ownership change", () => {
    const targets = notebookTargets(seat, [
      journal,
      { ...journal, id: "other", campaignId: "other" },
      { ...journal, id: "gm", visibility: "gm_only" },
      { ...journal, id: "my", visibility: "specific_characters", visibleToActorIds: ["friend"] },
      { ...journal, id: "their", visibility: "specific_players", visibleToUserIds: ["other"] },
    ], actors, [{ id: "scene", campaignId, name: "The marsh" }]);
    expect([...targets.keys()]).toEqual(["journal:folio-1", "journal:my", "actor:friend", "scene:scene"]);
    expect(matchingNotes([memo, entry], "all", "lake", targets)).toEqual([entry]);
    expect(matchingNotes([memo, entry], "tasks", "", targets)).toEqual([entry]);
    expect(matchingNotes([memo, { ...entry, done: true }], "done", "", targets)).toHaveLength(1);
    const inaccessible = notebookTargets(seat, [{ ...journal, visibility: "specific_characters", visibleToActorIds: ["friend"] }], [], []);
    expect(matchingNotes([entry], "all", "lake", inaccessible)).toEqual([]);
    const { memory } = storageFixture();
    saveNotebook(memory, loadNotebook(key, memory), [entry]);
    const context: NotebookContext = { session: memory, openActor: vi.fn(), openScene: vi.fn(), scenes: [] };
    const render = (journals: JournalEntry[]) => renderToStaticMarkup(<PersonalNotebook seat={seat} context={context}
      journals={journals} actors={[]} close={vi.fn()} onJournal={vi.fn()} />);
    expect(render([journal])).toContain("Lake crossing");
    expect(render([])).toContain("Reference unavailable");
    expect(render([])).not.toMatch(/Lake crossing|folio-1|Other text/);
  });
});

describe("local notebook recovery", () => {
  const mine = { text: " My task ", task: true, link: "actor:friend", edit: entry.id };
  const theirs = { text: "Other tab", task: false, link: "journal:folio-1" };

  it("refuses an earlier discard when only the saved draft changed, even before a storage event", () => {
    const { memory, storage } = storageFixture();
    const earlier = saveNotebook(memory, loadNotebook(key, memory), [], true, theirs);
    const newer = saveNotebook(new Map(), earlier, [], true, { ...theirs, text: "Newer clue" });
    expect(() => saveNotebook(memory, earlier, earlier.notes)).toThrow(NotebookChangedError);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(loadNotebook(key, memory)).toEqual(newer);
  });

  it("adds a separate unlinked entry without taking over the newer draft or its records", () => {
    const { memory } = storageFixture();
    const current = saveNotebook(memory, loadNotebook(key, memory), [entry], true, mine);
    saveNotebook(new Map(), current, [memo], true, theirs);
    const reviewed = reviewSavedNotebook(current);
    expect(canKeepBoth(current, reviewed, mine)).toBe(true);
    expect(canKeepBoth(current, reviewed, theirs)).toBe(false);
    expect(canKeepBoth(current, reviewed, { ...mine, text: memo.text })).toBe(false);
    const next = restoreNotebook(memory, current, reviewed, mine);
    expect(next.notes).toEqual([{
      id: expect.any(String), text: "My task", done: false, task: true, pinned: false,
      createdAt: expect.any(Number), updatedAt: expect.any(Number),
    }, memo]);
    expect(next.notes[0]?.id).not.toBe(entry.id);
    expect(next.draft).toEqual(theirs);
    expect(loadNotebook(key, new Map())).toEqual(next);
  });

  it("requires a new review after another edit and rejects unrelated or damaged copies", () => {
    const { memory, saved } = storageFixture();
    const current = loadNotebook(key, memory);
    const reviewed = saveNotebook(new Map(), current, [memo], true, theirs);
    const latest = saveNotebook(new Map(), reviewed, [memo, entry], true, { ...theirs, text: "One more change" });
    expect(() => restoreNotebook(memory, current, reviewed)).toThrow(NotebookChangedError);
    expect(() => restoreNotebook(memory, current, reviewed, mine)).toThrow(NotebookChangedError);
    expect(() => restoreNotebook(memory, current, { ...latest, key: "different-seat" })).toThrow("different notebook");
    expect(saved.get(key)).toBe(latest.raw);
    saved.set(key, "{");
    expect(() => reviewSavedNotebook(current)).toThrow("Unable to read");
    expect(saved.get(key)).toBe("{");
  });

  it("cannot revive an erased notebook or a device copy switched to session-only", () => {
    const { memory, saved } = storageFixture();
    const old = saveNotebook(memory, loadNotebook(key, memory), [entry], true, mine);
    const temporary = saveNotebook(new Map(), old, [memo], false, theirs);
    const optedOut = reviewSavedNotebook(old);
    expect(optedOut).toMatchObject({ device: false, notes: [] });
    expect(canKeepBoth(old, optedOut, mine)).toBe(false);
    expect(() => restoreNotebook(memory, old, optedOut, mine)).toThrow("separate entry");
    expect(restoreNotebook(memory, old, optedOut)).toEqual(optedOut);
    expect(saved.get(key)).toBe(temporary.raw);
    saved.delete(key);
    const erased = reviewSavedNotebook(old);
    expect(canKeepBoth(old, erased, mine)).toBe(false);
    expect(() => restoreNotebook(memory, old, erased, mine)).toThrow("separate entry");
    expect(restoreNotebook(memory, old, erased).notes).toEqual([]);
    expect(saved.has(key)).toBe(false);
  });

  it("recovers the prior draft without writing and leaves a temporary session isolated", () => {
    const { memory, saved, storage } = storageFixture();
    const current = saveNotebook(memory, loadNotebook(key, memory), [entry], true, mine);
    storage.setItem.mockImplementationOnce(() => { throw new Error("quota"); });
    expect(() => saveNotebook(memory, current, [entry], true, theirs)).toThrow("saved copy");
    storage.setItem.mockClear();
    expect(restoreNotebook(memory, current, reviewSavedNotebook(current)).draft).toEqual(mine);
    expect(storage.setItem).not.toHaveBeenCalled();
    const temporary = saveNotebook(memory, current, [entry], false, mine);
    saved.set(key, encodeNotes([memo]));
    expect(reviewSavedNotebook(temporary)).toBe(temporary);
    expect(restoreNotebook(memory, temporary, temporary)).toBe(temporary);
    expect(saved.get(key)).toBe(encodeNotes([memo]));
  });
});

describe("portable notebook review", () => {
  it("exports only the writer's content and keeps existing task state when merging duplicates", async () => {
    const portable = encodeNotes([entry, memo, { ...memo, id: "repeat" }], true);
    expect(portable).not.toMatch(/note-1|folio-1|campaignId|link|userId/);
    const backup = new File([portable], "private.json");
    const current = [{ ...entry, done: true }];
    const review = await reviewNotebook(backup, current);
    expect(review.skipped).toBe(2);
    expect(review.additions).toMatchObject([{ text: memo.text, task: false }]);
    expect(review.additions[0]!.id).not.toBe(memo.id);
    expect(current[0]!.done).toBe(true);
    expect((await reviewNotebook(backup, [...current, ...review.additions])).additions).toEqual([]);
    expect(notesAsText(current)).toContain("[x] Speak with the ferryman.");
    expect(notesAsText(current)).not.toContain("folio-1");
  });

  it("offers every repeated task in file order with fresh local IDs, preserving existing notes and their links", async () => {
    const { memory } = storageFixture();
    const source = [
      { ...entry, id: "first", pinned: false, done: true, createdAt: at + 1, updatedAt: at + 2 },
      memo,
      { ...entry, id: "second", createdAt: at + 3, updatedAt: at + 4 },
    ];
    const portable = encodeNotes(source, true);
    const backup = new File([portable], "repeated.json");
    const book = saveNotebook(memory, loadNotebook(key, memory), [entry]);
    const review = await reviewNotebook(backup, book.notes);
    expect(review.additions).toEqual([review.all[1]]);
    expect(review.skipped).toBe(2);
    expect(encodeNotes(review.all, true)).toBe(portable);
    expect(review.all.every(note => !note.link)).toBe(true);
    const again = await reviewNotebook(backup, []);
    expect(again.additions).toEqual(again.all.slice(0, 2));
    expect(again.skipped).toBe(1);
    const ids = [entry, ...source, ...review.all, ...again.all].map(note => note.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(loadNotebook(key, memory)).toEqual(book);
    saveNotebook(memory, book, [...book.notes, ...review.all]);
    expect(loadNotebook(key, new Map()).notes).toEqual([entry, ...review.all]);
  });

  it.each([{ id: "old-id" }, { link: entry.link }, { owner: "someone" }])(
    "rejects untrusted fields even on a repeat the default merge would skip (%o)", async extra => {
      const valid = JSON.parse(encodeNotes([entry], true));
      valid.notes.push({ ...valid.notes[0], ...extra });
      const file = new File([JSON.stringify(valid)], "invalid.json");
      await expect(reviewNotebook(file, [entry])).rejects.toThrow("invalid text, fields or dates");
    },
  );

  it.each([
    { limit: "512 KiB", count: 26, size: 19_500 },
    { limit: "200 entries", count: notebookLimits.count, size: 10 },
  ])("preserves the draft when restoring repeats would exceed $limit and allows the default merge", async ({ limit, count, size }) => {
    const { memory, storage } = storageFixture();
    const draft = { text: "a".repeat(notebookLimits.text), task: true, edit: entry.id, link: "journal:folio-1" };
    const book = saveNotebook(memory, loadNotebook(key, memory), [entry], true, draft);
    const rows = Array.from({ length: count }, (_, i) => ({ ...memo, id: String(i), text: "b".repeat(size) }));
    const file = new File([encodeNotes(rows, true)], "repeated.json");
    const { all, additions } = await reviewNotebook(file, book.notes);
    const full = [...book.notes, ...all];
    expect(additions).toHaveLength(1);
    expect(all).toHaveLength(count);
    // For the byte limit, the entries fit until the local draft is included.
    if (limit === "512 KiB") expect(() => encodeNotes(full)).not.toThrow();
    storage.setItem.mockClear();
    expect(() => saveNotebook(memory, book, full, true, book.draft)).toThrow(limit);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(loadNotebook(key, new Map())).toEqual(book);
    const merged = [...book.notes, ...additions];
    saveNotebook(memory, book, merged, true, book.draft);
    expect(loadNotebook(key, new Map())).toMatchObject({ notes: merged, draft });
  });

  it("keeps a long draft and backup intact at the text limit without replacing it on overflow", () => {
    const { memory } = storageFixture();
    const text = "🌒".repeat(notebookLimits.text / 2);
    const draft = { text, task: false, link: "" };
    const editing = saveNotebook(memory, loadNotebook(key, memory), [], true, draft);
    expect(loadNotebook(key, new Map()).draft).toEqual(draft);
    expect(() => saveNotebook(memory, editing, [], true, { ...draft, text: text + "!" })).toThrow();
    expect(loadNotebook(key, new Map())).toEqual(editing);
    const complete = saveNotebook(memory, editing, [{ ...memo, text }]);
    expect(decodeNotes(encodeNotes(complete.notes, true), true)[0]?.text).toBe(text);
  });

  it("rejects oversized, malformed, cross-format and linked records before adding anything", async () => {
    const read = vi.fn();
    await expect(reviewNotebook({ size: notebookLimits.bytes + 1, arrayBuffer: read }, [])).rejects.toThrow("512 KiB");
    expect(read).not.toHaveBeenCalled();
    expect(() => decodeNotes(encodeNotes([entry]), true)).toThrow("fields");
    const valid = JSON.parse(encodeNotes([entry], true));
    for (const raw of ["{}", "not json", JSON.stringify({ ...valid, version: 2 }), JSON.stringify({ ...valid, external: "https://invalid" })]) {
      expect(() => decodeNotes(raw, true)).toThrow();
    }
    for (const bad of [{ done: 1 }, { createdAt: -20 }, { text: " " }, { text: "a".repeat(notebookLimits.text + 1) },
      { link: { kind: "journal", id: "injected" } }, { task: false, done: true }]) {
      const raw = JSON.stringify({ ...valid, notes: [{ ...valid.notes[0], ...bad }] });
      expect(() => decodeNotes(raw, true)).toThrow();
    }
    const existing = Array.from({ length: notebookLimits.count }, (_, i) => ({ ...memo, id: String(i), text: String(i) }));
    await expect(reviewNotebook(new File([encodeNotes([entry], true)], "one.json"), existing)).rejects.toThrow("200 entries");
    expect(() => encodeNotes(existing.map((row) => ({ ...row, text: "藤".repeat(1000) })))).toThrow("512 KiB");
  });
});
