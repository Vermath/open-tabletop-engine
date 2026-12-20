import { usePaletteTarget } from "./palette-launch.js";
import { Check, CircleDashed, Crosshair, Eraser, Pencil, Plus, Trash2, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { Token, TokenAura } from "@open-tabletop/core";
import { auraOccupants, auraShape, auraStyle, auraStyles, auraUnit, canShowAura, maxAuras, type AuraMap } from "./token-auras.js";
import { marker, replaceAura } from "./token-markers.js";

interface Props {
  scene: AuraMap;
  token: Token;
  tokens: Token[];
  currentUserId: string;
  canEdit: boolean;
  busy: boolean;
  save(change: () => Partial<Token>): Promise<boolean>;
  target(ids: string[], add: boolean): void;
}

function Swatch({ color }: { color?: string }) {
  const style = auraStyle(color);
  return <svg className="aura-swatch" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <circle cx="13" cy="13" r="10" fill="none" stroke={style.color} strokeWidth="2.5" strokeDasharray={style.pattern || undefined} strokeLinecap="round" />
  </svg>;
}

function AuraPreview({ scene, token, aura, inside }: { scene: AuraMap; token: Token; aura: TokenAura; inside: Token[] }) {
  // Fit to the authored shape alone. Nearby or concealed pieces never affect its bounds.
  const shape = auraShape(scene, token, aura.radius);
  const { color, pattern } = auraStyle(aura.color);
  const scale = 70 / Math.max(shape.width, shape.height);
  const cx = token.x + token.width / 2;
  const cy = token.y + token.height / 2;
  const centered = (box: { width: number; height: number }) => ({
    x: 40 - box.width * scale / 2, y: 40 - box.height * scale / 2, width: box.width * scale, height: box.height * scale,
  });
  return <svg className="aura-preview" width="80" height="80" viewBox="0 0 80 80" aria-hidden="true">
    <rect {...centered(shape)} rx={shape.rx * scale} fill={color} fillOpacity=".12" stroke={color}
      strokeDasharray={pattern || undefined} strokeWidth="2" strokeLinecap="round" />
    <rect {...centered(token)} rx={Math.min(token.width, token.height) * scale / 2} fill={color} />
    {inside.map((other) => <circle key={other.id} cx={40 + (other.x + other.width / 2 - cx) * scale}
      cy={40 + (other.y + other.height / 2 - cy) * scale} r="3.5" fill="var(--paper)" stroke="var(--surface-0)" />)}
  </svg>;
}

function Occupants({ inside }: { inside: Token[] }) {
  const names = inside.map((item) => item.name);
  const summary = <small role="status">Inside · {names.length}{names.length ? " · " + names.slice(0, 4).join(", ") : ""}</small>;
  if (names.length <= 4) return summary;
  return <details className="aura-occupants">
    <summary>{summary} <strong>+{names.length - 4} more</strong></summary>
    <small>{names.slice(4).join(", ")}</small>
  </details>;
}

function AuraDraft({ tools, original, close }: { tools: Props; original?: TokenAura; close(): void }) {
  const { scene, token, tokens, busy, save } = tools;
  const unit = auraUnit(scene);
  const unitId = useId();
  const scale = unit === "ft" ? 1 : 10;
  const [name, setName] = useState(original?.name ?? "");
  const [radius, setRadius] = useState(String(original?.radius ?? 10 * scale));
  const [color, setColor] = useState(auraStyle(original?.color).color);
  const amount = Number(radius);
  const valid = radius.trim() !== "" && Number.isSafeInteger(amount) && amount >= 0;
  const preview = { name, id: "preview", radius: amount, color };
  const inside = auraOccupants(scene, token, preview, tokens);
  const ready = valid && name.trim().length > 0 && !busy;
  async function submit() {
    if (!ready) return;
    const done = await save(() => ({ auras: replaceAura(token.auras ?? [], original, { ...marker(name), radius: amount, color }) }));
    if (done) close();
  }
  return <div className="aura-draft" role="group" aria-label={original ? "Edit aura" : "New aura"} onKeyDown={(event) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type !== "color") {
      event.preventDefault();
      void submit();
    }
  }}>
    <div className="marker-line">
      <input aria-label="Aura name" value={name} maxLength={80} placeholder="Aura name" disabled={busy} onChange={(event) => setName(event.target.value)} />
      <button type="button" aria-label="Cancel aura" className="icon-button" disabled={busy} onClick={close}><X size={15} /></button>
    </div>
    <div className="marker-line">
      {valid && canShowAura(scene, token) && <AuraPreview scene={scene} token={token} aura={preview} inside={inside} />}
      <div className="aura-size">
        <label>Radius
          <input type="number" min="0" step="1" disabled={busy} aria-label="Aura radius" aria-describedby={unitId} value={radius}
            aria-invalid={!valid} onChange={(event) => setRadius(event.target.value)} />
          <span id={unitId}>{unit}</span>
        </label>
        <div className="marker-line">{[5, 10, 15, 30].map((size) => <button type="button" key={size} className="ghost-button small"
          aria-label={"Set radius to " + size * scale + " " + unit} aria-pressed={valid && amount === size * scale}
          disabled={busy} onClick={() => setRadius(String(size * scale))}>{size * scale}</button>)}</div>
      </div>
    </div>
    <div className="marker-line aura-colors" role="group" aria-label="Aura outline">
      {auraStyles.map((style) => <button type="button" key={style.color} className="icon-button"
        title={style.name} aria-label={style.name + " outline"} disabled={busy} aria-pressed={style.color === color}
        onClick={() => setColor(style.color)}><Swatch color={style.color} />{color === style.color && <Check size={11} />}</button>)}
      <input type="color" aria-label="Custom aura color" title="Custom color" value={color} disabled={busy} onChange={(event) => setColor(event.target.value)} />
    </div>
    {!valid ? <small role="alert">Use a whole number of zero or more.</small>
      : canShowAura(scene, token) && <Occupants inside={inside} />}
    <button type="button" className="primary-button small" disabled={!ready} onClick={() => void submit()}><Check size={14} /> Save aura</button>
  </div>;
}

function AuraRow({ tools, aura, edit }: { tools: Props; aura: TokenAura; edit(): void }) {
  const { scene, token, tokens, currentUserId, target, canEdit, busy, save } = tools;
  const [confirm, setConfirm] = useState(false);
  const inside = auraOccupants(scene, token, aura, tokens);
  const targets = inside.filter((item) => item.targetedByUserIds?.includes(currentUserId));
  const unmarked = inside.filter((item) => !item.targetedByUserIds?.includes(currentUserId));
  return <div className="aura-row">
    <div className="marker-line">
      <Swatch color={aura.color} />
      <strong>{aura.name}</strong><span>{aura.radius} {auraUnit(scene)}</span>
      {canEdit && <>
        <button type="button" className="icon-button" aria-label={"Edit aura " + aura.name} title="Edit aura"
          disabled={busy} onClick={edit}><Pencil size={14} /></button>
        <button type="button" className="icon-button" aria-label={"Remove aura " + aura.name} title="Remove aura"
          disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={14} /></button>
      </>}
    </div>
    {confirm && canEdit ? <div className="marker-line">
      <button type="button" className="ghost-button small" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
      <button type="button" className="ghost-button small" disabled={busy}
        onClick={() => void save(() => ({ auras: token.auras?.filter((item) => item.id !== aura.id) }))}>Remove aura</button>
    </div> : canShowAura(scene, token) && <>
      <Occupants inside={inside} />
      {Boolean(inside.length) && <div className="marker-line">
        {Boolean(unmarked.length) && <button type="button" className="ghost-button small" disabled={busy}
          onClick={() => target(unmarked.map((item) => item.id), true)}><Crosshair size={14} /> Target {unmarked.length}</button>}
        {Boolean(targets.length) && <button type="button" className="ghost-button small" disabled={busy}
          onClick={() => target(targets.map((item) => item.id), false)}><Eraser size={14} /> Clear {targets.length}</button>}
      </div>}
    </>}
  </div>;
}

export function TokenAuraEditor(tools: Props) {
  const { scene, token, canEdit, busy } = tools;
  const [draft, setDraft] = useState<{ original?: TokenAura }>();
  const auras = token.auras ?? [];
  const section = useRef<HTMLElement>(null);
  usePaletteTarget("auras", canEdit || auras.length > 0, () => {
    const panel = section.current?.closest("details");
    if (panel) panel.open = true;
    section.current?.focus();
  });
  if (!canEdit && !auras.length) return null;
  return <section aria-label="Auras" className="token-aura-editor" ref={section} tabIndex={-1}>
    <div className="marker-line">
      <CircleDashed size={16} /><strong>Auras</strong>
      {canEdit && !draft && <button type="button" className="ghost-button small" disabled={busy || auras.length >= maxAuras}
        onClick={() => setDraft({})}><Plus size={14} /> Add aura</button>}
    </div>
    {draft && canEdit ? <AuraDraft tools={tools} original={draft.original} close={() => setDraft(undefined)} />
      : auras.map((aura) => <AuraRow key={aura.id} tools={tools} aura={aura} edit={() => setDraft({ original: aura })} />)}
    {(draft || auras.length > 0) && <small>{canShowAura(scene, token)
      ? "From this token’s edge to other visible token centers. Check walls and elevation separately."
      : "Auras appear on visible tokens in the player layer."}</small>}
  </section>;
}
