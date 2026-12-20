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
