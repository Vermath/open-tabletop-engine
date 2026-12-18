import { describe, expect, it } from "vitest";
import { inspectLocalDraft, localDraftKey, openDraftCopy, readLocalDraft, removeLocalDraft, writeLocalDraft } from "./local-draft-storage.js";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
}

describe("local draft storage", () => {
  it("scopes draft keys and round-trips versioned values", () => {
    const storage = memoryStorage();
    const key = localDraftKey("character", "campaign/one", "user:one");
    expect(key).toBe("otte:draft:character:v1:campaign%2Fone:user%3Aone");
    writeLocalDraft(key, { name: "Ember" }, storage);
    expect(readLocalDraft<{ name: string }>(key, storage)).toEqual({ name: "Ember" });
    removeLocalDraft(key, storage);
    expect(readLocalDraft(key, storage)).toBeUndefined();
  });

  it("checks the exact version for edits and late clears, including newer unknown formats", () => {
    const storage = memoryStorage();
    const first = openDraftCopy<string>("draft", storage);
    const second = openDraftCopy<string>("draft", storage);
    expect(first.change("one")).toBe("saved");
    expect(second.change("two")).toBe("conflict");
    const raw = storage.getItem("draft")!;
    storage.setItem("draft", raw + " ");
    expect(first.unchanged()).toBe(false);
    expect(first.change()).toBe("conflict");
    expect(storage.getItem("draft")).toBe(raw + " ");
    const current = openDraftCopy<string>("draft", storage);
    const future = JSON.stringify({ version: 3, value: "three" });
    storage.setItem("draft", future);
    expect(current.change("four")).toBe("conflict");
    expect(storage.getItem("draft")).toBe(future);
    expect(openDraftCopy("draft", storage).initial.status).toBe("unsupported");
  });

  it("lets someone clear an unsaved edit when storage is read-only and still empty", () => {
    const storage = memoryStorage();
    const denied = () => { throw new Error("read only"); };
    const draft = openDraftCopy("draft", { ...storage, setItem: denied, removeItem: denied });
    expect(draft.change("unsaved")).toBe("failed");
    expect(draft.change()).toBe("idle");
    storage.setItem("draft", "from another tab");
    expect(draft.change()).toBe("conflict");
    expect(storage.getItem("draft")).toBe("from another tab");
  });

  it("does not mistake denied reads or ignored writes for an empty saved draft", () => {
    const storage = memoryStorage();
    storage.setItem("draft", "secret");
    const denied = openDraftCopy("draft", { ...storage, getItem() { throw new Error("denied"); } });
    expect(denied.change("other")).toBe("failed");
    expect(denied.change()).toBe("failed");
    expect(storage.getItem("draft")).toBe("secret");
    const ignored = openDraftCopy("draft", { ...storage, setItem() {}, removeItem() {} });
    expect(ignored.change("other")).toBe("failed");
    expect(ignored.change()).toBe("failed");
    expect(openDraftCopy(undefined, storage).change("memory")).toBe("idle");
  });

  it("preserves corrupt records for an explicit recovery or discard decision", () => {
    const storage = memoryStorage();
    storage.setItem("bad", "{not json");
    expect(readLocalDraft("bad", storage)).toBeUndefined();
    expect(inspectLocalDraft("bad", storage)).toEqual({ status: "corrupt", rawValue: "{not json" });
    expect(storage.getItem("bad")).toBe("{not json");
  });

  it("preserves unsupported envelope versions and reports unavailable writes", () => {
    const storage = memoryStorage();
    const rawValue = JSON.stringify({ version: 0, value: { name: "Old" } });
    storage.setItem("old", rawValue);
    expect(readLocalDraft("old", storage)).toBeUndefined();
    expect(inspectLocalDraft("old", storage)).toEqual({ status: "unsupported", rawValue, version: 0 });
    expect(storage.getItem("old")).toBe(rawValue);
    expect(writeLocalDraft("missing", { name: "No storage" }, undefined)).toBe(false);
  });

  it("lets editors open and discard when a device exposes storage but blocks access", () => {
    const denied = () => { throw new DOMException("Storage blocked", "SecurityError"); };
    const storage = { getItem: denied, setItem: denied, removeItem: denied };
    expect(inspectLocalDraft("blocked", storage)).toEqual({ status: "missing" });
    expect(readLocalDraft("blocked", storage)).toBeUndefined();
    expect(writeLocalDraft("blocked", { name: "Fire" }, storage)).toBe(false);
    expect(() => removeLocalDraft("blocked", storage)).not.toThrow();
  });
});
