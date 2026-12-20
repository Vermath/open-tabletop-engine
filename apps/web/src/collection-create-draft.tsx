import { useState } from "react";
import { newCreationKey, validCreationKey, type CollectionCreation } from "./creation-receipt.js";
import { createDeviceDraft, useDraftEditor } from "./use-device-draft.js";

type Pending<T> = Omit<CollectionCreation, "replayOnly"> & { input: T };
type Validate<T> = (value: unknown) => value is T;

function isPending<T extends object>(value: T | Pending<T>): value is Pending<T> {
  return "idempotencyKey" in value;
}

/** A bare value is an ordinary, editable draft (including older versions).
 * A pending value can only check its own creation until the user explicitly
 * starts another. Never put a server receipt or a private hand on the device. */
export function createCollectionDraft<T extends object>(key: string | undefined, initial: () => T, valid: Validate<T>) {
  type Value = T | Pending<T>;
  const editor = createDeviceDraft<Value>(key, initial, (value): value is Value => {
    if (valid(value)) return true;
    const pending = value as Pending<T>;
    return !!key && pending?.draftKey === key && Object.keys(pending).length === 3 &&
      validCreationKey(pending.idempotencyKey) && valid(pending.input);
  });

  function prepare(reviewed: Value) {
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
  return { editor, prepare };
}

export function useCollectionDraft<T extends object>(key: string | undefined, initial: () => T, valid: Validate<T>) {
  const [bound, rebind] = useState(() => createCollectionDraft(key, initial, valid));
  const current = bound.editor.key === key ? bound : createCollectionDraft(key, initial, valid);
  if (current !== bound) rebind(current);
  const [value, setValue, device] = useDraftEditor(current.editor);
  const pending = isPending<T>(value);
  const draft = pending ? value.input : value;
  return {
    draft, pending, status: device.status,
    setDraft(next: T) {
      if (!pending && current.editor.snapshot().value === value) setValue(next);
    },
    prepare: () => current.prepare(value),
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
