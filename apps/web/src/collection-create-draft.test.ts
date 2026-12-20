import type { CardDeckInput, RollableTableInput } from "@open-tabletop/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validDeckDraft } from "./card-deck-editor.js";
import { createCollectionDraft } from "./collection-create-draft.js";
import { validCreationKey } from "./creation-receipt.js";
import { localDraftKey, readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { validTableDraft } from "./rollable-table-editor.js";

const key = localDraftKey("deck", "campaign", "gm", "member", "owner", "issued");
const input: CardDeckInput = { name: "Playing cards", back: "indigo", allowPlayerDraw: true,
  visibility: "public", contents: { kind: "standard", jokers: true } };
const open = (scope = key) => createCollectionDraft(scope, () => ({ ...input }), validDeckDraft);
const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
});
afterEach(() => vi.unstubAllGlobals());

it("reserves even an untouched deck before dispatch and only confirms the submitted version", () => {
  const first = open();
  const reviewed = first.editor.snapshot().value;
  expect(storage.size).toBe(0);
  const attempt = first.prepare(reviewed)!;
  expect(attempt.creation.replayOnly).toBe(false);
  const { idempotencyKey } = attempt.creation;
  expect(validCreationKey(idempotencyKey)).toBe(true);
  expect(readLocalDraft(key)).toEqual({ draftKey: key, input, idempotencyKey });
  expect(first.prepare(reviewed)).toBeUndefined();
  const reload = open();
  const retry = reload.prepare(reload.editor.snapshot().value)!;
  expect(retry.creation).toEqual({ idempotencyKey, draftKey: key, replayOnly: true });
  retry.confirm();
  expect(storage.size).toBe(0);
  const fresh = reload.prepare(reload.editor.snapshot().value)!;
  expect(fresh.creation.idempotencyKey).not.toBe(idempotencyKey);
  attempt.confirm();
  expect(readLocalDraft(key)).toMatchObject({ idempotencyKey: fresh.creation.idempotencyKey });
});

it("reads a legacy table, preserves an explicit new copy and invalidates old callbacks", () => {
  const scope = localDraftKey("table", "campaign", "gm", "member", "owner", "issued");
  const table: RollableTableInput = { name: "Gifts", category: "loot", visibility: "gm_only", entries: [{ text: "Opal", weight: 1 }] };
  writeLocalDraft(scope, table);
  const { editor, prepare } = createCollectionDraft(scope, () => ({ ...table, name: "" }), validTableDraft);
  expect(editor.snapshot()).toEqual({ status: "restored", value: table });
  const attempt = prepare(editor.snapshot().value)!;
  editor.setValue(table);
  attempt.confirm();
  expect(readLocalDraft(scope)).toEqual(table);
  const newCopy = prepare(editor.snapshot().value)!;
  expect(newCopy.creation.idempotencyKey).not.toBe(attempt.creation.idempotencyKey);
  expect(newCopy.creation.replayOnly).toBe(false);
});

it("blocks a stale create or retry, preserving a replaced, removed or damaged copy", () => {
  const stale = open();
  const first = open();
  const attempt = first.prepare(first.editor.snapshot().value)!;
  const pending = readLocalDraft(key);
  expect(stale.prepare(stale.editor.snapshot().value)).toBeUndefined();
  expect(stale.editor.snapshot().status).toBe("conflict");
  expect(readLocalDraft(key)).toEqual(pending);
  const retry = open();
  const clear = open();
  storage.delete(key);
  expect(clear.prepare(clear.editor.snapshot().value)).toBeUndefined();
  expect(storage.size).toBe(0);
  const changed = { ...input, name: "A later draft" };
  writeLocalDraft(key, changed);
  expect(retry.prepare(retry.editor.snapshot().value)).toBeUndefined();
  attempt.confirm();
  expect(readLocalDraft(key)).toEqual(changed);
  for (const patch of [
    { draftKey: key + ":other" }, { idempotencyKey: "create:unknown" }, { hand: [] },
    { input: { ...input, hand: ["secret"] } }, { input: { ...input, back: { toString: "invalid" } } },
  ]) {
    const damaged = { ...(pending as object), ...patch };
    writeLocalDraft(key, damaged);
    const reopened = open();
    expect(reopened.editor.snapshot().status).toBe("conflict");
    expect(reopened.prepare(reopened.editor.snapshot().value)).toBeUndefined();
    expect(readLocalDraft(key)).toEqual(damaged);
  }
});

it("keeps the original attempt in memory if the browser blocks storage", () => {
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("No space"); } } });
  const limited = open();
  const first = limited.prepare(limited.editor.snapshot().value)!;
  expect(limited.editor.snapshot().status).toBe("failed");
  const retry = limited.prepare(limited.editor.snapshot().value)!;
  expect(retry.creation).toEqual({ ...first.creation, replayOnly: true });
  expect(storage.size).toBe(0);
});

it("stores design edits apart from new copies, other records and seats, retaining the original server revision", () => {
  const source = { id: "d:1", updatedAt: "2026-09-12T14:00:00Z", hand: ["secret"], drawCount: 2 };
  const edit = (target = source, base = key) => createCollectionDraft(base, () => input, validDeckDraft, target);
  const first = edit();
  const scope = first.editor.key!;
  expect(scope).toBe(key + ":edit:d%3A1");
  expect(storage.size).toBe(0);
  const draft = { ...input, name: "New name" };
  first.update(first.editor.snapshot().value, draft);
  expect(first.prepareEdit(first.editor.snapshot().value)).toBe(true);
  expect(readLocalDraft(scope)).toEqual({ input: draft, expectedUpdatedAt: source.updatedAt });
  expect(open().editor.snapshot().status).toBe("idle");
  expect(edit({ ...source, id: "d:2" }).editor.snapshot().status).toBe("idle");
  expect(edit(source, key + ":other").editor.snapshot().status).toBe("idle");
  const reopened = edit({ ...source, updatedAt: "2026-09-12T14:01:00Z" });
  const restored = reopened.editor.snapshot();
  expect(restored.status).toBe("restored");
  expect(reopened.prepare(restored.value)).toBeUndefined();
  expect(reopened.prepareEdit(restored.value)).toBe(false);
  const changed = { ...draft, name: "After another GM" };
  reopened.update(restored.value, changed);
  expect(readLocalDraft(scope)).toEqual({ input: changed, expectedUpdatedAt: source.updatedAt });
  expect(first.prepareEdit(first.editor.snapshot().value)).toBe(false);
  first.editor.reset(input, first.editor.snapshot());
  expect(first.editor.snapshot().status).toBe("conflict");
  expect(readLocalDraft(scope)).toEqual({ input: changed, expectedUpdatedAt: source.updatedAt });
  reopened.editor.reset(input, reopened.editor.snapshot());
  expect(storage.size).toBe(0);
});

it("does not treat a pending creation, a hand or an invalid revision as a saved deck edit", () => {
  const source = { id: "deck", updatedAt: "2026-09-12T14:00:00Z" };
  const edit = () => createCollectionDraft(key, () => input, validDeckDraft, source);
  const scope = edit().editor.key!;
  for (const record of [
    input, { input, idempotencyKey: "new" }, { input, expectedUpdatedAt: "later" },
    { input: { ...input, hand: ["secret"] }, expectedUpdatedAt: source.updatedAt },
    { input, expectedUpdatedAt: source.updatedAt, scores: [] },
  ]) {
    writeLocalDraft(scope, record);
    expect(edit().editor.snapshot()).toEqual({ value: input, status: "conflict" });
    expect(readLocalDraft(scope)).toEqual(record);
  }
});

it("guards an initially empty editor against a new edit from a second tab without rewriting it", () => {
  const source = { id: "deck", updatedAt: "2026-09-12T14:00:00Z" };
  const edit = () => createCollectionDraft(key, () => input, validDeckDraft, source);
  const tab = edit();
  const other = edit();
  expect(other.prepareEdit(other.editor.snapshot().value)).toBe(true);
  expect(storage.size).toBe(0);
  const changes = { ...input, name: "Do not delete" };
  tab.update(tab.editor.snapshot().value, changes);
  const scope = tab.editor.key!;
  const written = storage.get(scope);
  expect(other.prepareEdit(other.editor.snapshot().value)).toBe(false);
  expect(other.editor.snapshot().status).toBe("conflict");
  expect(storage.get(scope)).toBe(written);
  expect(readLocalDraft(scope)).toEqual({ input: changes, expectedUpdatedAt: source.updatedAt });
});
