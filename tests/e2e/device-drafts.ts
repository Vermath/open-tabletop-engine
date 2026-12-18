import type { Page } from "@playwright/test";

/** Refuse one local deletion, then leave retry and other storage untouched. */
export function blockNextDraftRemoval(page: Page, kind: string, editId?: string) {
  return page.evaluate(({ kind, editId }) => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (this === localStorage && key.includes("otte:draft:" + kind + ":") &&
          (!editId || key.endsWith(":edit:" + encodeURIComponent(editId)))) {
        Storage.prototype.removeItem = remove;
        throw new DOMException("Removal blocked", "SecurityError");
      }
      remove.call(this, key);
    };
  }, { kind, editId });
}
