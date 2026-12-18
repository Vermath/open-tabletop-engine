import type { Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { tokenInputPatch, TokenInspectorField } from "./token-inspector-field.js";
import { checkInspectorEdit } from "./token-inspector-state.js";
import { openTokenNotes, saveTokenNotes, storeTokenNotes, TokenNotesEditor, tokenNotesKey, validTokenNotes, type TokenNoteDrafts } from "./token-notes-editor.js";
import { keepSavedDraft } from "./use-device-draft.js";

const token = { id: "pawn", sceneId: "map", createdAt: "issued", updatedAt: "revision",
  name: "Rook", x: 12, y: 8, width: 50, height: 50, rotation: 0, notes: "The drawbridge is down." } as Token;
const seat = { id: "membership", user: { id: "user" }, userId: "user", role: "gm", active: true,
  campaignId: "campaign", createdAt: "issued", updatedAt: "granted", permissions: ["token.read", "token.update"] } as CampaignMemberInfo;

function allowStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } });
}

describe("token inspector", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("follows shared values with no write on an unchanged blur or empty input", () => {
    for (const field of ["name", "x", "y", "width", "height", "rotation", "elevation"] as const) {
      expect(tokenInputPatch(field, String(token[field] ?? 0), token)).toBeUndefined();
      for (const text of ["", "  "]) expect(() => tokenInputPatch(field, text, token)).toThrow();
      if (field !== "name") expect(() => tokenInputPatch(field, "Infinity", token)).toThrow();
      const html = renderToStaticMarkup(<TokenInspectorField token={token} field={field} update={vi.fn()} canEdit />);
      expect(html).toContain(`aria-label="Token ${field === "name" ? "inspector name" : field}"`);
    }
    expect(tokenInputPatch("name", " Rook 2 ", token)).toEqual({ name: "Rook 2" });
    expect(tokenInputPatch("width", "61", token)).toEqual({ width: 61, height: 50 });
    expect(() => tokenInputPatch("height", "-1", token)).toThrow("size");
    const next = { ...token, x: 30 };
    expect(checkInspectorEdit(token, next, { name: "Bishop" })).toBe(next);
    expect(() => checkInspectorEdit(token, next, { height: 70 })).toThrow("changed");
    expect(() => checkInspectorEdit(token, undefined, { height: 70 })).toThrow("available");
  });

  it("uses one authorized seat and token incarnation for local writing", () => {
    const key = tokenNotesKey(seat, token);
    expect(key).toBeTruthy();
    for (const other of [{ active: false }, { permissions: ["token.read"] as const }, { userId: "someone" }])
      expect(tokenNotesKey({ ...seat, ...other } as CampaignMemberInfo, token)).toBeUndefined();
    for (const change of [{ id: "new" }, { campaignId: "other" }, { updatedAt: "changed" }])
      expect(tokenNotesKey({ ...seat, ...change }, token)).not.toBe(key);
    for (const change of [{ id: "other" }, { sceneId: "other" }, { createdAt: "later" }])
      expect(tokenNotesKey(seat, { ...token, ...change })).not.toBe(key);
    expect(tokenNotesKey(seat, { ...token, updatedAt: "moved" })).toBe(key);
  });

  it("keeps local text separate from the incoming shared copy, including clears and large pastes", () => {
    for (const text of ["", "new", "📝".repeat(10_000)]) {
      const draft = { revision: token.updatedAt, text, original: token.notes };
      expect(storeTokenNotes(draft)).toEqual({ revision: token.updatedAt, text });
      expect(validTokenNotes(storeTokenNotes(draft))).toBe(true);
      expect(validTokenNotes(draft)).toBe(false);
    }
    const oversize = { text: "x".repeat(20_001), revision: "one" };
    expect(validTokenNotes(oversize)).toBe(false);
    expect(storeTokenNotes(oversize)).toBe(keepSavedDraft);
    const html = renderToStaticMarkup(<TokenNotesEditor token={token} canEdit={false} demo={false} update={vi.fn()} />);
    expect(html).toContain("Table members who can see this token");
    expect(html).toContain("Notes stay off the projector");
    expect(html).toContain(token.notes);
    expect(html).not.toContain("Save token notes");
  });

  it("keeps a blocked draft in this seat's open table and protects edits made during a delayed save", async () => {
    vi.stubGlobal("window", {});
    const drafts: TokenNoteDrafts = new Map();
    const key = tokenNotesKey(seat, token)!;
    const editor = openTokenNotes(key, drafts);
    const first = { text: "First", revision: token.updatedAt };
    editor.setValue(first);
    expect(editor.snapshot().status).toBe("failed");
    expect(openTokenNotes(key, drafts)).toBe(editor);
    expect(openTokenNotes(key, new Map()).snapshot().value).toBeUndefined();
    expect(openTokenNotes(undefined, drafts).snapshot().value).toBeUndefined();
    expect(openTokenNotes(tokenNotesKey(seat, { ...token, id: "other" }), drafts).snapshot().value).toBeUndefined();
    await expect(saveTokenNotes(editor, drafts, first, async () => false)).resolves.toBe(false);
    expect(openTokenNotes(key, drafts).snapshot().value).toBe(first);

    let finish!: (ok: boolean) => void;
    const update = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const pending = saveTokenNotes(editor, drafts, first, update);
    const newer = { ...first, text: "Still working" };
    const reopened = openTokenNotes(key, drafts);
    reopened.setValue(newer);
    finish(true);
    await pending;
    expect(update).toHaveBeenCalledExactlyOnceWith({ notes: "First" });
    expect(openTokenNotes(key, drafts).snapshot().value).toBe(newer);
    await expect(saveTokenNotes(editor, drafts, first, update)).resolves.toBe(false);
    await expect(saveTokenNotes(reopened, drafts, newer, async () => true)).resolves.toBe(true);
    expect(drafts.size).toBe(0);
    expect(openTokenNotes(key, drafts).snapshot().value).toBeUndefined();
  });

  it("hands off an in-flight device draft through a remount without clearing the next revision", async () => {
    allowStorage();
    const drafts: TokenNoteDrafts = new Map();
    const key = tokenNotesKey(seat, token)!;
    const editor = openTokenNotes(key, drafts);
    const first = { text: "Sent", revision: token.updatedAt };
    const newer = { ...first, text: "Next edit" };
    editor.setValue(first);
    expect(drafts.size).toBe(0);
    const pending = saveTokenNotes(editor, drafts, first, async () => true);
    const reopened = openTokenNotes(key, drafts);
    expect(reopened).toBe(editor);
    reopened.setValue(newer);
    await pending;
    expect(drafts.size).toBe(0);
    expect(readLocalDraft(key)).toEqual(newer);
  });

  it("never writes over another tab after restoring or discarding a conflicted edit", () => {
    allowStorage();
    const drafts: TokenNoteDrafts = new Map();
    const key = tokenNotesKey(seat, token)!;
    const editor = openTokenNotes(key, drafts);
    const other = { text: "Second tab", revision: token.updatedAt };
    writeLocalDraft(key, other);
    editor.setValue({ ...other, text: "My edit" });
    const restored = openTokenNotes(key, drafts);
    expect(restored.snapshot().value?.text).toBe("My edit");
    restored.setValue({ ...other, text: "More writing" });
    expect(restored.snapshot().status).toBe("conflict");
    expect(readLocalDraft(key)).toEqual(other);
    restored.reset(undefined, restored.snapshot());
    expect(drafts.size).toBe(0);
    expect(openTokenNotes(key, drafts).snapshot().value).toEqual(other);
  });
});
