import { useState } from "react";
import { newCreationKey, validCreationKey, type CollectionCreation } from "./creation-receipt.js";
import { createDeviceDraft, useDraftEditor } from "./use-device-draft.js";

type Pending<T> = Omit<CollectionCreation, "replayOnly"> & { input: T };
type Source = { id: string; updatedAt: string };
type Edit<T> = { expectedUpdatedAt: string; input: T };
type Value<T> = T | Pending<T> | Edit<T>;
type Validate<T> = (value: unknown) => value is T;

function draftKey(scope?: string, source?: Source) {
  return scope && source ? scope + ":edit:" + encodeURIComponent(source.id) : scope;
}

function isEdit<T extends object>(value: Value<T>): value is Edit<T> {
  return "expectedUpdatedAt" in value;
}

function isPending<T extends object>(value: Value<T>): value is Pending<T> {
  return "idempotencyKey" in value;
}

/** A bare value is an ordinary, editable draft (including older versions).
 * A pending value can only check its own creation until the user explicitly
 * starts another. Never put a server receipt or a private hand on the device. */
export function createCollectionDraft<T extends object>(scope: string | undefined, initial: () => T, valid: Validate<T>, source?: Source) {
  const key = draftKey(scope, source);
  const editor = createDeviceDraft<Value<T>>(key, initial, (value): value is Value<T> => {
    if (source) {
      const edit = value as Edit<T>;
      return typeof edit?.expectedUpdatedAt === "string" && Number.isFinite(Date.parse(edit.expectedUpdatedAt)) &&
        Object.keys(edit).length === 2 && valid(edit.input);
    }
    if (valid(value)) return true;
    const pending = value as Pending<T>;
    return !!key && pending?.draftKey === key && Object.keys(pending).length === 3 &&
      validCreationKey(pending.idempotencyKey) && valid(pending.input);
  });

  function update(reviewed: Value<T>, next: T) {
    if (isPending<T>(reviewed) || editor.snapshot().value !== reviewed) return;
    // A stale draft must keep its original revision even if edited again.
    const expectedUpdatedAt = isEdit<T>(reviewed) ? reviewed.expectedUpdatedAt : source?.updatedAt;
    editor.setValue(expectedUpdatedAt ? { expectedUpdatedAt, input: next } : next);
  }

  function prepareEdit(reviewed: Value<T>) {
    const before = editor.snapshot();
    if (!source || reviewed !== before.value || before.status === "conflict" ||
        (isEdit<T>(reviewed) && reviewed.expectedUpdatedAt !== source.updatedAt)) return false;
    if (before.status !== "saved" && before.status !== "restored") return true;
    if (editor.hasStoredCopy(before)) return true;
    // Compare-and-set reports the conflict without clearing the other tab.
    editor.setValue({ ...reviewed });
    return false;
  }

  function prepare(reviewed: Value<T>) {
    if (source || isEdit<T>(reviewed)) return;
    const before = editor.snapshot();
    if (!key || before.value !== reviewed || before.status === "conflict") return;
    const replayOnly = isPending<T>(reviewed);
    const pending = replayOnly ? reviewed : { draftKey: key, idempotencyKey: newCreationKey(), input: reviewed };
    // Reserve even an untouched preset before dispatch. A retry verifies the
    // original copy without refreshing it over a later edit in another tab.
    if (!replayOnly) editor.setValue(pending);
    else if (before.status !== "failed" && !editor.hasStoredCopy(before)) {
      editor.setValue({ ...pending }); // The copy's compare-and-set surfaces the conflict.
      return;
    }
    const submitted = editor.snapshot();
    if (submitted.status === "conflict") return;
    return {
      creation: { draftKey: key, idempotencyKey: pending.idempotencyKey, replayOnly },
      confirm: () => editor.reset(initial(), submitted),
    };
  }
  return { editor, prepare, prepareEdit, update };
}

export function useCollectionDraft<T extends object>(scope: string | undefined, initial: () => T, valid: Validate<T>, source?: Source) {
  const open = () => createCollectionDraft(scope, initial, valid, source);
  const [bound, rebind] = useState(open);
  const current = bound.editor.key === draftKey(scope, source) ? bound : open();
  if (current !== bound) rebind(current);
  const [value, setValue, device] = useDraftEditor(current.editor);
  const pending = isPending<T>(value);
  const editing = isEdit<T>(value);
  const draft = pending || editing ? value.input : value;
  return {
    draft, pending, status: device.status, stale: editing && value.expectedUpdatedAt !== source?.updatedAt,
    setDraft: (next: T) => current.update(value, next),
    prepare: () => current.prepare(value),
    prepareEdit: () => current.prepareEdit(value),
    editAsNew: () => { if (pending && current.editor.snapshot().value === value) setValue(draft); },
    discard: () => device.reset(initial()),
  };
}

export function CreateRecovery({ conflict, editAsNew }: { conflict: boolean; editAsNew(): void }) {
  if (conflict) return <p role="alert">The saved draft changed. Close and reopen this editor to review the latest copy.</p>;
  return <>
    <p role="status">Save unconfirmed. Retry checks the original save. Use Edit as new only for a separate copy.</p>
    <button type="button" className="ghost-button" onClick={editAsNew}>Edit as new</button>
  </>;
}
