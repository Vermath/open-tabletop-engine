import type { Actor, Item, MapAsset, Token } from "@open-tabletop/core";
import { Backpack, Dices, X } from "lucide-react";
import { createPortal } from "react-dom";
import { itemDisplayLabel, itemEquippedLabel, itemPreparedLabel, type ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import { actorActionTargets } from "./action-preview-state.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { numericValue, stringValue, titleCaseLabel } from "./sheet-format.js";
import { t } from "./i18n.js";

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

export function HotbarTargetChoice(props: { actorId: string; action: string; sceneId: string; actors: Actor[]; tokens: Token[]; assets: readonly MapAsset[]; onCancel(): void; onChoose(id: string): void }) {
  const dialog = useModalAccessibility<HTMLDivElement>(props.onCancel);
  const { actors, labels } = actorActionTargets({
    actors: props.actors, tokens: props.tokens, sourceActorId: props.actorId, sceneId: props.sceneId
  });
  const pieces = new globalThis.Map(props.tokens.flatMap((token) => token.sceneId === props.sceneId && token.actorId ? [[token.actorId, token] as const] : []));
  const side = pieces.get(props.actorId)?.disposition;
  // The other side first: that is who gets attacked.
  const targets = [...actors].sort((left, right) => Number(pieces.get(left.id)?.disposition === side) - Number(pieces.get(right.id)?.disposition === side));
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onCancel(); }}>
    <div className="modal-dialog hotbar-editor target-choice" role="dialog" aria-modal="true" aria-label={t("Target for {0}", props.action)} ref={dialog} tabIndex={-1}>
      <div className="operator-heading"><h2>{props.action}</h2>
        <button type="button" className="icon-button" aria-label={t("Cancel")} onClick={props.onCancel}><X size={16} aria-hidden="true" /></button></div>
      <div className="target-choice-list" role="group" aria-label={t("Target")}>
        {targets.map((actor) => <button type="button" key={actor.id} data-disposition={pieces.get(actor.id)?.disposition} onClick={() => props.onChoose(actor.id)}>
          <Portrait name={actor.name} src={actorPortraitImage(actor, pieces.get(actor.id), props.assets)?.src} /><span>{labels[actor.id]}</span>
        </button>)}
      </div>
      <button className="ghost-button" type="button" onClick={() => props.onChoose("")}>{t("Roll without a target")}</button>
    </div></div>;
}
