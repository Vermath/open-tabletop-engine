import { Check, Plus, Tags } from "lucide-react";
import { useRef, useState } from "react";
import type { Scene, Token } from "@open-tabletop/core";
import { errorMessage } from "./sheet-format.js";
import { conditionIcons, quickMapMarkers } from "./status-icons.js";
import { TokenAuraEditor } from "./token-aura-editor.js";
import { checkedList, listLabel, marker, maxMarkers, parseAuras, parseMarkers } from "./token-markers.js";
import "./token-status-editor.css";

interface Props {
  token: Token;
  tokens: Token[];
  scene?: Scene;
  currentUserId: string;
  canEdit: boolean;
  update(change: Partial<Token>): void | Promise<void | boolean>;
  target(ids: string[], add: boolean): void | Promise<void>;
}

function PasteList({ label, help, stored, busy, save }: { label: string; help: string; stored: string; busy: boolean; save(text: string): Promise<boolean> }) {
  const [draft, setDraft] = useState<{ text: string; previous: string }>();
  const conflict = draft && draft.previous !== stored && draft.text !== stored;
  async function submit() {
    if (!draft || conflict) return;
    if (draft.text === stored || await save(draft.text)) setDraft(undefined);
  }
  return <label>
    <span>{label}</span>
    <input aria-label={label} disabled={busy} value={draft?.text ?? stored} onChange={(event) => setDraft({ text: event.target.value, previous: draft?.previous ?? stored })}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      onBlur={() => void submit()} />
    <small>{help}</small>
    {conflict && <span role="alert">The list changed. <button type="button" className="ghost-button small" onClick={() => setDraft(undefined)}>Load latest</button></span>}
  </label>;
}

export function TokenStatusEditor(props: Props) {
  const { scene, token, canEdit, currentUserId } = props;
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const waiting = useRef(false);
  const [error, setError] = useState("");
  const stored = token.conditions ?? [];
  const chosen = new Set(stored.map(({ id }) => id));
  const markers = canEdit ? [
    ...quickMapMarkers.map((preset) => stored.find((item) => item.id === preset.id) ?? preset),
    ...stored.filter((item) => !quickMapMarkers.some((preset) => preset.id === item.id)),
  ] : stored;
  const atLimit = stored.length >= maxMarkers;
  if (!canEdit && !markers.length && !token.auras?.length) return null;

  async function run(task: () => Promise<boolean | void>) {
    if (waiting.current) return false;
    waiting.current = true;
    setBusy(true);
    setError("");
    try {
      if (await task() === false) throw new Error("The token could not be updated. Review the latest markers and try again.");
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      waiting.current = false;
      setBusy(false);
    }
  }

  function save(change: () => Partial<Token>) {
    return run(async () => {
      if (!canEdit) return false;
      return props.update(change());
    });
  }

  async function addCustom() {
    if (!custom.trim()) return;
    if (await save(() => ({ conditions: checkedList([...stored, marker(custom)], maxMarkers) }))) setCustom("");
  }

  return <div className="token-status-editor">
    {Boolean(markers.length) && <section aria-label="Map markers">
      <div className="marker-line"><Tags size={15} /><strong>Map markers</strong></div>
      <div className="marker-line marker-chips">
        {markers.map((item) => {
          const active = chosen.has(item.id);
          const Icon = active ? Check : conditionIcons.get(item.id);
          return <button key={item.id} type="button" className="condition-chip" aria-pressed={active}
            disabled={!canEdit || busy || (atLimit && !active)} onClick={() => void save(() => ({
              conditions: active ? stored.filter(({ id }) => id !== item.id) : checkedList([...stored, item], maxMarkers)
            }))}>{Icon && <Icon size={13} aria-hidden="true" />}{item.name}</button>;
        })}
      </div>
      {canEdit && <>
        <div className="marker-line">
          <input value={custom} aria-label="Custom map marker" placeholder="Custom marker" maxLength={80} disabled={busy || atLimit}
            onChange={(event) => setCustom(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addCustom(); } }} />
          <button type="button" className="ghost-button small" disabled={busy || atLimit || !custom.trim()}
            onClick={() => void addCustom()}><Plus size={14} /> Add marker</button>
        </div>
        <small>Anyone who sees the token sees these labels. Use the character sheet for rules effects.</small>
      </>}
    </section>}
    {scene && <TokenAuraEditor scene={scene} token={token} tokens={props.tokens} canEdit={canEdit} currentUserId={currentUserId}
      busy={busy} save={save} target={(ids, add) => void run(async () => props.target(ids, add))} />}
    {canEdit && <details className="marker-paste">
      <summary>Paste marker lists</summary>
      <small>Leaving a field replaces its whole list. An empty field clears that list.</small>
      <PasteList busy={busy} label="Token conditions" stored={stored.map((item) => listLabel(item.name, ",")).join(", ")} help="Separate labels with commas."
        save={(text) => save(() => ({ conditions: parseMarkers(text) }))} />
      <PasteList busy={busy} label="Token auras" stored={token.auras?.map((item) => listLabel(item.name, ";") + ":" + item.radius + (item.color ? ":" + item.color : "")).join("; ") ?? ""}
        help="Separate entries such as Guard:15:#38bdf8 with semicolons." save={(text) => save(() => ({ auras: parseAuras(text) }))} />
    </details>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
