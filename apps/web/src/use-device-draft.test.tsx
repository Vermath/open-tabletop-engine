import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localDraftKey, readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { createDeviceDraft, DeviceDraftNotice, keepSavedDraft, useDeviceDraft } from "./use-device-draft.js";

const key = localDraftKey("test", "one", "campaign");
const values = new Map<string, string>();
function valid(value: unknown): value is string {
  return typeof value === "string" && value.length <= 100;
}

beforeEach(() => {
  values.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (id: string) => values.get(id) ?? null,
    setItem: (id: string, value: string) => { values.set(id, value); },
    removeItem: (id: string) => { values.delete(id); },
  } });
});
afterEach(() => vi.unstubAllGlobals());

it("reads scoped drafts without auto-writing server defaults and supports memory-only edits", () => {
  const first = createDeviceDraft(key, () => "GM note", valid);
  const notify = vi.fn();
  const unsubscribe = first.subscribe(notify);
  expect(values.size).toBe(0);
  first.setValue((value) => value + " 1");
  first.setValue((value) => value + "2");
  expect(notify).toHaveBeenCalledTimes(2);
  expect(first.snapshot()).toEqual({ value: "GM note 12", status: "saved" });
  expect(createDeviceDraft(key, "", valid).snapshot()).toEqual({ value: "GM note 12", status: "restored" });
  const other = createDeviceDraft(localDraftKey("test", "two", "campaign"), "Other", valid);
  expect(other.snapshot()).toEqual({ value: "Other", status: "idle" });
  const memory = createDeviceDraft(undefined, "", valid);
  memory.setValue("Temporary");
  expect(memory.snapshot()).toEqual({ value: "Temporary", status: "idle" });
  expect(values.size).toBe(1);
  unsubscribe();
  expect(first.reset("Saved", first.snapshot())).toBe(true);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(values.size).toBe(0);
  expect(first.snapshot()).toEqual({ value: "Saved", status: "idle" });
});

it("can project or erase persisted data without mutating the working copy", () => {
  const editor = createDeviceDraft(key, "", valid, (text) => text.startsWith("/") ? undefined : text.trim());
  editor.setValue("  ordinary  ");
  expect(readLocalDraft(key)).toBe("ordinary");
  expect(editor.snapshot().value).toBe("  ordinary  ");
  editor.setValue("/private");
  expect(values.size).toBe(0);
  expect(editor.snapshot()).toEqual({ value: "/private", status: "idle" });
});

it("retains the saved copy during oversized edits and checks for conflicts when saving resumes", () => {
  const editor = createDeviceDraft<string>(key, "", valid, text => text.length > 100 ? keepSavedDraft : text);
  editor.setValue("First");
  const paste = "x".repeat(101);
  editor.setValue(paste);
  expect(editor.snapshot()).toEqual({ value: paste, status: "failed" });
  expect(readLocalDraft(key)).toBe("First");
  writeLocalDraft(key, "Other tab");
  editor.setValue("Shortened");
  expect(editor.snapshot().status).toBe("conflict");
  expect(readLocalDraft(key)).toBe("Other tab");
});

it("does not overwrite another tab, clear a later edit, or erase a draft after stale success", () => {
  const editor = createDeviceDraft(key, "", valid);
  editor.setValue("First");
  const submitted = editor.snapshot();
  editor.setValue("Newer");
  expect(editor.reset("", submitted)).toBe(false);
  expect(editor.snapshot().value).toBe("Newer");
  const other = createDeviceDraft(key, "", valid);
  other.setValue("Third");
  editor.setValue("Fourth");
  expect(editor.snapshot()).toEqual({ value: "Fourth", status: "conflict" });
  editor.reset("", editor.snapshot());
  expect(readLocalDraft(key)).toBe("Third");
  const old = other.snapshot();
  writeLocalDraft(key, "Later copy");
  expect(other.reset("", old)).toBe(false);
  expect(readLocalDraft(key)).toBe("Later copy");
  expect(other.snapshot().status).toBe("conflict");
});

it("keeps malformed and newer records untouched while allowing edits in memory", () => {
  for (const raw of ["{", JSON.stringify({ version: 2, value: "future" }), JSON.stringify({ version: 1, value: 42 })]) {
    values.set(key, raw);
    const editor = createDeviceDraft(key, "Safe", valid);
    expect(editor.snapshot()).toEqual({ value: "Safe", status: "conflict" });
    editor.setValue("Unsaved");
    editor.reset("", editor.snapshot());
    expect(values.get(key)).toBe(raw);
  }
});

it("warns about unavailable storage and quota without making the editor unusable", () => {
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("Quota exceeded"); } } });
  const editor = createDeviceDraft(key, "Safe", valid);
  editor.setValue("Still here");
  expect(editor.snapshot()).toEqual({ value: "Still here", status: "failed" });
  expect(renderToStaticMarkup(<DeviceDraftNotice status={editor.snapshot().status} />)).toContain('role="alert"');
});

it("shows a restored device value without publishing or writing on first render", () => {
  function Editor() {
    const [value, , device] = useDeviceDraft(key, "", valid);
    return <><span>{value}</span><DeviceDraftNotice status={device.status} /></>;
  }
  writeLocalDraft(key, "Pending");
  const before = values.get(key);
  const html = renderToStaticMarkup(<Editor />);
  expect(html).toContain("Pending");
  expect(html).toContain("Draft restored from this device");
  expect(values.get(key)).toBe(before);
});

it("keeps a restored draft unreviewed through repeated blocked discards until a real edit", () => {
  writeLocalDraft(key, "Needs review");
  const editor = createDeviceDraft(key, "", valid);
  window.localStorage.removeItem = () => { throw new Error("Blocked"); };
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(editor.discard("", editor.snapshot())).toBe(false);
    expect(editor.snapshot().blockedRemoval).toEqual({ action: "discard", restored: true });
  }
  editor.setValue("Reviewed");
  expect(editor.snapshot()).toEqual({ value: "Reviewed", status: "saved" });
});

it("retires an accepted submission even if local cleanup fails and reports the remaining copy", () => {
  const editor = createDeviceDraft(key, "", valid);
  editor.setValue("Published");
  window.localStorage.removeItem = () => { throw new Error("Blocked"); };
  expect(editor.reset("", editor.snapshot())).toBe(false);
  expect(editor.snapshot()).toEqual({ value: "", status: "failed", blockedRemoval: { action: "cleanup", restored: false } });
  expect(readLocalDraft(key)).toBe("Published");
});

it("leaves the writing visible when removal fails, and retries against only the reviewed copy", () => {
  const editor = createDeviceDraft(key, "", valid);
  editor.setValue("Unfinished");
  const remove = window.localStorage.removeItem;
  window.localStorage.removeItem = () => { throw new Error("Blocked"); };
  expect(editor.discard("", editor.snapshot())).toBe(false);
  expect(editor.snapshot()).toEqual({ value: "Unfinished", status: "failed", blockedRemoval: { action: "discard", restored: false } });
  expect(readLocalDraft(key)).toBe("Unfinished");
  window.localStorage.removeItem = remove;
  expect(editor.discard("", editor.snapshot())).toBe(true);
  expect(editor.snapshot()).toEqual({ value: "", status: "idle" });
  expect(readLocalDraft(key)).toBeUndefined();
  editor.setValue("Update");
  const submitted = editor.snapshot();
  editor.setValue("Local change");
  expect(editor.discard("", submitted)).toBe(false);
  expect(editor.snapshot().value).toBe("Local change");
  writeLocalDraft(key, "Different tab");
  expect(editor.discard("", editor.snapshot())).toBe(false);
  expect(editor.snapshot()).toEqual({ value: "Local change", status: "conflict", blockedRemoval: { action: "discard", restored: false } });
  expect(readLocalDraft(key)).toBe("Different tab");
});
