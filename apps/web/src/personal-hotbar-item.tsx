import type { Actor, Item } from "@open-tabletop/core";
import { Backpack, Dices, X } from "lucide-react";
import { createPortal } from "react-dom";
import { actorActionOptions, dnd5eSrdItemActionOptions, itemDisplayLabel, itemEquippedLabel, itemPreparedLabel, type ActorSheetQuickRoll } from "./actor-sheet-data.js";
import type { HotbarSheet } from "./hotbar-actor-sheets.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { numericValue, stringValue, titleCaseLabel } from "./sheet-format.js";
import { t } from "./i18n.js";

/** Intersect the live sheet with just this item's actions. Prefix matching
 * alone could treat an item with a longer ID as part of this one. */
export function hotbarItemRolls(actor: Actor, item: Item, sheet?: HotbarSheet): ActorSheetQuickRoll[] {
  if (!sheet || sheet.kind === "declarative-v1" || item.actorId !== actor.id || item.campaignId !== actor.campaignId ||
      item.systemId !== actor.systemId || numericValue(item.data.quantity, 1) <= 0) return [];
  const actions = actor.systemId === "dnd-5e-srd" ? dnd5eSrdItemActionOptions(actor, [item]) : actorActionOptions(actor, [item]);
  const ids = new Set(actions.map((option) => option.rollId));
  return sheet.quickRolls.filter((roll) => ids.has(roll.id));
}

export function HotbarItemCard({ actor, item, rolls, onUse, onSheet, close, loading, retry }: {
  actor: Actor; item: Item; rolls: ActorSheetQuickRoll[];
  onUse(rollId: string): void; onSheet(): void; close(): void; loading: boolean; retry?: () => void;
}) {
  const dialog = useModalAccessibility<HTMLDivElement>(close);
  const description = stringValue(item.data.description) || stringValue(item.data.summary);
  const state = [itemEquippedLabel(item), itemPreparedLabel(item)].filter((label) => !label.endsWith("n/a"));
  return createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-dialog hotbar-editor" role="dialog" aria-modal="true" aria-label={t("Bag item")} ref={dialog} tabIndex={-1}>
      <div className="operator-heading"><Backpack size={20} aria-hidden="true" /><h2>{itemDisplayLabel(item)}</h2>
        <button type="button" className="icon-button" aria-label={t("Close bag item")} onClick={close}><X size={16} /></button>
      </div>
      <p>{[actor.name, titleCaseLabel(item.type), ...state].join(" · ")}</p>
      {description && <p className="hotbar-item-description">{description}</p>}
      {loading && <p role="status">{t("Checking available actions…")}</p>}
      {retry && <button className="ghost-button" type="button" onClick={retry}>{t("Retry loading actions")}</button>}
      {numericValue(item.data.quantity, 1) <= 0 && <p>{t("None left in this bag.")}</p>}
      {rolls.map((roll) => <button type="button" className="primary-button" key={roll.id} onClick={() => onUse(roll.id)}>
        <Dices size={16} aria-hidden="true" /> {roll.label} · {roll.formula}
      </button>)}
      <button className="ghost-button" type="button" onClick={onSheet}>{t("Open {0}’s sheet", actor.name)}</button>
    </div>
  </div>, document.body);
}
