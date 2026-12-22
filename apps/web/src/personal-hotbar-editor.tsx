import type { Actor, Item, RollableTable, Token } from "@open-tabletop/core";
import { X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { itemDisplayLabel } from "./actor-sheet-data.js";
import { macroPin, privateMacro, type MacroEntry } from "./dice-macro-state.js";
import { hotbarRolls, useHotbarSheets } from "./hotbar-actor-sheets.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { hotbarItems, validHotbarFormula, type HotbarPage, type HotbarPin } from "./personal-hotbar-state.js";
import { t } from "./i18n.js";

interface EditorProps {
  page: HotbarPage;
  index: number;
  pins: (HotbarPin | undefined)[];
  actors: Actor[];
  items: Item[];
  tokens: Token[];
  selectedActorId?: string;
  selectedTokenId?: string;
  macros: MacroEntry[];
  tables: RollableTable[];
  savedFormulas: string[];
  canManage: boolean;
  canRoll: boolean;
  canDraft: boolean;
  canWriteChat: boolean;
  save(index: number, pin?: HotbarPin): void;
  close(): void;
}

type Source = HotbarPin["kind"] | "personal";

export default function HotbarEditor(props: EditorProps) {
  const [slot, choose] = useState(props.index);
  const dialog = useModalAccessibility<HTMLDivElement>(props.close);
  return createPortal(<div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.close(); }}>
    <div className="modal-dialog hotbar-editor" role="dialog" aria-modal="true" aria-label={t("Edit hotbar")} ref={dialog} tabIndex={-1}>
      <div className="operator-heading"><h2>{t("{0} hotbar", props.page)}</h2>
        <button type="button" className="icon-button" aria-label={t("Close hotbar editor")} onClick={props.close}><X size={16} /></button>
      </div>
      <label>{t("Slot")}<select value={slot} onChange={(event) => choose(Number(event.target.value))}>
        {props.pins.map((pin, index) => <option key={index} value={index}>{index + 1}{pin ? t(" · Assigned") : ""}</option>)}
      </select></label>
      <HotbarPicker key={slot} {...props} index={slot} />
    </div>
  </div>, document.body);
}

function HotbarPicker({ index, pins, actors, items, tokens, selectedActorId, selectedTokenId, macros, tables, savedFormulas,
  canManage, canRoll, canDraft, canWriteChat, save }: EditorProps) {
  const pin = pins[index];
  const initial = actors.length ? canRoll ? "actor" : "sheet" : canRoll ? "formula" : canDraft ? "chat" : "token";
  const [source, setSource] = useState<Source>(pin?.kind === "macro" && pin.personal ? "personal" : pin?.kind ?? initial);
  const [actorId, setActor] = useState(pin && "actorId" in pin ? pin.actorId : actors.find((actor) => actor.id === selectedActorId)?.id);
  const [choice, choose] = useState(pin?.kind === "actor" ? pin.rollId : pin?.kind === "item" ? pin.itemId :
    pin?.kind === "macro" ? pin.macroId : pin?.kind === "table" ? pin.tableId : pin?.kind === "token" ? pin.tokenId : undefined);
  const [draft, setDraft] = useState<"gm" | "emote">(pin?.kind === "chat" ? pin.draft : "gm");
  const [formula, setFormula] = useState(pin?.kind === "formula" ? pin.formula : savedFormulas[0] ?? "");
  const [audience, setAudience] = useState<RollableTable["visibility"]>(pin?.kind === "table" ? pin.visibility : "public");
  const [search, find] = useState("");
  const actor = actorId ? actors.find((candidate) => candidate.id === actorId) : actors[0];
  const request = canRoll && source === "actor" && actor ? [actor] : [];
  const sheets = useHotbarSheets(request, items, new Set(request.map((row) => row.id)));
  const result = sheets.resultFor(actor?.id);
  const rolls = actor ? hotbarRolls(actor, result?.sheet, canWriteChat) : [];
  const bag = actor ? hotbarItems(actor, items) : [];
  const macroChoices = macros.filter((entry) => entry.scope === (source === "personal" ? "device" : "campaign"));
  const label = source === "actor" ? "Action" : source === "item" ? "Bag item" : source === "token" ? "Token on this map"
    : source === "table" ? "Rollable table" : source === "personal" ? "Personal macro" : "Campaign dice macro";
  const choices = source === "actor" ? rolls.map(({ id, label }) => ({ id, label }))
    : source === "item" ? bag.map((item) => ({ id: item.id, label: itemDisplayLabel(item) }))
    : source === "token" ? tokens.map((token) => ({ id: token.id, label: token.name }))
    : source === "table" ? tables.map((table) => ({ id: table.id, label: table.name }))
    : macroChoices.map((macro) => ({ id: macro.id, label: macro.name + " · " + macro.formula + (privateMacro(macro) ? " · GM only" : "") }));
  const visible = choices.filter((row) => row.label.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = choice ?? visible[0]?.id;
  const id = visible.find((row) => row.id === selected)?.id;
  const table = tables.find((row) => row.id === id);
  const actorSource = source === "actor" || source === "item" || source === "sheet";

  function candidate(): HotbarPin | undefined {
    if (source === "sheet" && actor) return { kind: "sheet", actorId: actor.id };
    if (source === "item" && actor && id) return { kind: "item", actorId: actor.id, itemId: id };
    if (source === "chat" && canDraft) return { kind: "chat", draft };
    if (source === "token" && id) {
      const token = tokens.find((row) => row.id === id);
      if (token) return { kind: "token", tokenId: token.id, sceneId: token.sceneId };
    }
    if (!canRoll) return;
    if (source === "actor" && actor && id) return { kind: "actor", actorId: actor.id, rollId: id };
    if (source === "formula" && validHotbarFormula(formula.trim())) return { kind: "formula", formula: formula.trim() };
    if (source === "table" && table) return { kind: "table", tableId: table.id, visibility: table.visibility === "gm_only" ? "gm_only" : canManage ? audience : "public" };
    const macro = macroChoices.find((row) => row.id === id);
    if ((source === "macro" || source === "personal") && macro) return macroPin(macro);
  }
  const next = candidate();
  return <>
    <label>{t("Shortcut type")}<select value={source} onChange={(event) => {
      const kind = event.target.value as Source;
      setSource(kind);
      find("");
      choose(kind === "token" && tokens.some((row) => row.id === selectedTokenId) ? selectedTokenId : undefined);
    }}>
      <option value="actor" disabled={!canRoll}>{t("Actor action")}</option>
      <option value="sheet">{t("Open sheet")}</option><option value="item">{t("Bag item")}</option>
      <option value="token">{t("Select my token")}</option><option value="chat" disabled={!canDraft}>{t("Chat draft")}</option>
      <option value="formula" disabled={!canRoll}>{t("Dice formula")}</option>
      <option value="macro" disabled={!canRoll}>{t("Campaign dice macro")}</option>
      <option value="personal" disabled={!canRoll}>{t("Personal macro")}</option>
      <option value="table" disabled={!canRoll}>{t("Rollable table")}</option>
    </select></label>
    {actorSource && <label>{t("Actor")}<select value={actor?.id ?? ""} onChange={(event) => { setActor(event.target.value); choose(undefined); find(""); }}>
      {!actor && <option value="" disabled>{actors.length ? t("Choose a character") : t("No controllable actors")}</option>}
      {actors.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select></label>}
    {source === "actor" && actor && !result && <p role="status">{t("Loading character sheet…")}</p>}
    {source === "actor" && result?.error && <button type="button" className="ghost-button" onClick={sheets.retry}>{t("Retry loading character sheet")}</button>}
    {source !== "formula" && source !== "sheet" && source !== "chat" && <>
      {(choices.length > 6 || search) && <input type="search" aria-label={t("Filter shortcuts")} placeholder={t("Filter by name")} value={search}
        onChange={(event) => { find(event.target.value); choose(undefined); }} />}
      <label>{label}<select value={id ?? ""} onChange={(event) => choose(event.target.value)}>
        {!id && <option value="" disabled>{visible.length ? t("Choose a replacement") : t("No matches")}</option>}
        {visible.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
      </select></label>
    </>}
    {source === "chat" && <>
      <label>{t("Draft")}<select value={draft} aria-describedby="hotbar-draft-help" onChange={(event) => setDraft(event.target.value as typeof draft)}>
        <option value="gm">{t("Message GMs · /gm")}</option><option value="emote">{t("Public emote · /me")}</option>
      </select></label>
      <small id="hotbar-draft-help">{t("Opens the composer. You decide when to send.")}</small>
    </>}
    {source === "item" && <p>{t("Open the item card to check quantities and review available actions.")}</p>}
    {source === "formula" && <label>{t("Dice formula")}<input list="hotbar-saved-formulas" value={formula} onChange={(event) => setFormula(event.target.value)} placeholder="1d20+5" />
      <datalist id="hotbar-saved-formulas">{savedFormulas.map((saved) => <option key={saved} value={saved} />)}</datalist></label>}
    {source === "table" && table && <label>{t("Draw audience")}<select value={table.visibility === "gm_only" ? "gm_only" : canManage ? audience : "public"}
      onChange={(event) => setAudience(event.target.value as typeof audience)}>
      {table.visibility === "public" && <option value="public">{t("Public")}</option>}{canManage && <option value="gm_only">{t("GM only")}</option>}
    </select></label>}
    {(source === "macro" || source === "personal") && !macroChoices.length && <p>{t("Save a macro from Chat first.")}</p>}
    <div className="button-row">
      <button type="button" className="primary-button" disabled={!next} onClick={() => next && save(index, next)}>{t("Pin to slot {0}", index + 1)}</button>
      {pin && <button type="button" className="ghost-button" onClick={() => save(index)}>{t("Clear slot")}</button>}
    </div>
  </>;
}
