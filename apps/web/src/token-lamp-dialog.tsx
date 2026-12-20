import { isTokenLamp, MAX_LAMP_RADIUS, type Scene, type Token, type TokenLamp } from "@open-tabletop/core";
import { CircleDot, Flame, Flashlight, Lamp, Power, Sparkles, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { errorMessage } from "./sheet-format.js";
import { compassBearing, compassLabel, lampPreset, lampUnits, presets } from "./token-lamp-presets.js";
import "./token-lamp-dialog.css";

const icons = { Torch: Flame, Lantern: Lamp, Bullseye: Flashlight, Wisp: Sparkles };
const spreads = [360, 180, 120, 90, 60, 45, 30, 15];

interface Props {
  scene: Scene;
  token: Token;
  manager: boolean;
  stale: boolean;
  onSave(lamp: TokenLamp | null): Promise<void>;
  onReload(): void;
  onClose(): void;
}

/** Preview shape only. Live terrain and shadows come from the server after saving. */
function Compass({ lamp, onAim }: { lamp: TokenLamp; onAim?(facing: number): void }) {
  const id = useId().replace(/:/g, "");
  const directional = lamp.angle < 360;
  const angle = lamp.angle * Math.PI / 360;
  const x = 88 * Math.sin(angle), y = -88 * Math.cos(angle);
  const bright = Math.min(1, lamp.brightRadius / Math.max(1, lamp.dimRadius));
  const bearing = lamp.facing + "° " + compassLabel(lamp.facing);
  function direct(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - bounds.left - bounds.width / 2;
    const dy = event.clientY - bounds.top - bounds.height / 2;
    if (Math.hypot(dx, dy) > 8) onAim?.(compassBearing(dx, dy));
  }
  function aimKey(event: KeyboardEvent) {
    const step = event.shiftKey ? 1 : 15;
    if (event.key === "Home") onAim?.(0);
    else if (event.key === "End") onAim?.(359);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") onAim?.((lamp.facing + 360 - step) % 360);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") onAim?.((lamp.facing + step) % 360);
    else return;
    event.preventDefault();
  }
  return <div className="lamp-compass" {...(directional && onAim ? {
    role: "slider", tabIndex: 0, "aria-label": "Aim beam", "aria-valuemin": 0, "aria-valuemax": 359,
    "aria-valuenow": lamp.facing, "aria-valuetext": bearing, onKeyDown: aimKey,
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      direct(event);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) direct(event);
    },
  } : {})}>
    <svg viewBox="-112 -112 224 224" aria-hidden="true">
      <defs>
        <radialGradient id={id}>
          <stop stopColor={lamp.color} />
          <stop offset={bright} stopColor={lamp.color} stopOpacity=".7" />
          <stop offset={Math.min(1, bright + .1)} stopColor={lamp.color} stopOpacity=".42" />
          <stop offset="1" stopColor={lamp.color} stopOpacity=".09" />
        </radialGradient>
      </defs>
      <g stroke="currentColor" strokeWidth=".75" fill="none">
        <circle r="88" opacity=".35" />
        <circle r="44" opacity=".25" />
        <path d="M-88 0H88M0-88V88" opacity=".4" strokeDasharray="2 4" />
        {Array.from({ length: 24 }, (_, i) => <path key={i} d={i % 3 === 0 ? "M0-80V-88" : "M0-85V-88"} transform={"rotate(" + i * 15 + ")"} />)}
      </g>
      <g opacity={lamp.lit ? 1 : .35} transform={"rotate(" + lamp.facing + ")"}>
        <g fill={"url(#" + id + ")"} stroke={lamp.color}>
          {directional ? <path d={"M0 0L" + (-x) + " " + y + "A88 88 0 0 1 " + x + " " + y + "Z"} /> : <circle r="88" />}
        </g>
        {directional && <path d="M-5-78L0-87L5-78Z" fill={lamp.color} />}
        <circle r="6" fill={lamp.color} />
      </g>
      <g fill="currentColor" textAnchor="middle" dominantBaseline="central">
        <text y="-101">N</text><text x="101">E</text><text y="101">S</text><text x="-101">W</text>
      </g>
    </svg>
  </div>;
}

export default function TokenLampDialog({ scene, token, manager, stale, onClose, onSave, onReload }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [lamp, set] = useState<TokenLamp>(() => token.lamp ?? lampPreset(scene, presets[0]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { label, pixels } = lampUnits(scene);
  const readable = (radius: number) => Number((radius / pixels).toFixed(3));
  const directional = lamp.angle !== 360;
  const valid = isTokenLamp(lamp);
  const update = (patch: Partial<TokenLamp>) => set((current) => ({ ...current, ...patch }));
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function save(change: TokenLamp | null) {
    if (busy || stale || (change && !valid)) return;
    setBusy(true);
    setError("");
    try { await onSave(change); }
    catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }

  return <dialog ref={dialog} className="token-lamp-dialog" aria-modal="true" aria-label={"Carried light for " + token.name}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <header><Lamp size={20} aria-hidden="true" /><h2>Carried light</h2><span>{token.name}</span>
      <button type="button" aria-label="Close light" className="icon-button" onClick={onClose} disabled={busy}><X size={16} /></button>
    </header>
    <form onSubmit={(event) => { event.preventDefault(); void save(lamp); }}>
      <fieldset disabled={busy || stale}>
        {manager && <div className="lamp-presets" role="group" aria-label="Light presets">
          {presets.map((preset) => {
            const Icon = icons[preset.name];
            const next = lampPreset(scene, preset, lamp);
            const selected = next.brightRadius === lamp.brightRadius && next.dimRadius === lamp.dimRadius &&
              next.angle === lamp.angle && next.color === lamp.color && next.animation === lamp.animation;
            return <button key={preset.name} type="button" className="ghost-button" aria-pressed={selected}
              onClick={() => set(next)}><Icon size={17} aria-hidden="true" />{preset.name}</button>;
          })}
        </div>}
        <div className="lamp-grid">
          <div className="lamp-aim">
            <Compass lamp={lamp} onAim={stale || busy ? undefined : (facing) => update({ facing })} />
            {directional ? <p>{lamp.facing}° · {compassLabel(lamp.facing)}</p> : <p>All directions</p>}
          </div>
          <div className="lamp-fields">
            <button type="button" className="ghost-button lamp-switch" aria-pressed={lamp.lit}
              onClick={() => update({ lit: !lamp.lit })}><Power size={16} aria-hidden="true" />{lamp.lit ? "Light on" : "Light off"}</button>
            {manager && <>
              <label>Bright ({label})<input type="number" step="any" min="0" value={readable(lamp.brightRadius)}
                onChange={(event) => update({ brightRadius: Number(event.currentTarget.value) * pixels })} /></label>
              <label>Total ({label})<input type="number" step="any" min="0" value={readable(lamp.dimRadius)}
                onChange={(event) => update({ dimRadius: Number(event.currentTarget.value) * pixels })} /></label>
              <label>Spread<select value={lamp.angle} onChange={(event) => update({ angle: Number(event.currentTarget.value) })}>
                {(spreads.includes(lamp.angle) ? spreads : [...spreads, lamp.angle]).map((angle) =>
                  <option key={angle} value={angle}>{angle === 360 ? "360°" : angle + "° beam"}</option>)}
              </select></label>
              <label>Color<input type="color" value={lamp.color} onChange={(event) => update({ color: event.currentTarget.value })} /></label>
              <label className="lamp-wide">Glow<select value={lamp.animation} onChange={(event) => update({ animation: event.currentTarget.value as TokenLamp["animation"] })}>
                <option value="none">Steady</option><option value="flicker">Flicker</option><option value="pulse">Pulse</option>
              </select></label>
            </>}
            {directional && <label className="lamp-wide">Facing
              <input type="range" min="0" max="359" step="1" value={lamp.facing} onChange={(event) => update({ facing: Number(event.currentTarget.value) })} />
            </label>}
            {!manager && <p className="lamp-wide">{readable(lamp.brightRadius)} {label} bright · {readable(lamp.dimRadius)} {label} total</p>}
          </div>
        </div>
        {directional && <p>Drag the compass or use the arrow keys to aim. Hold Shift for one degree.</p>}
        {manager && <label className="lamp-share"><input type="checkbox" checked={lamp.ownerControl}
          onChange={(event) => update({ ownerControl: event.currentTarget.checked })} />Allow owners to switch and aim this light</label>}
        <p className="lamp-note"><CircleDot size={15} aria-hidden="true" />{token.hidden || (token.layer ?? "player") !== "player"
          ? "This light stays dark until the token is visible on the player layer."
          : scene.visibilityMode === "dynamic" ? "The light travels with the token. Walls, fog and each player’s sight limit what it reveals."
          : "This light colors the map. Choose dynamic visibility to make sight depend on light."}</p>
        {!valid && <p role="alert">Choose a total reach at least as large as the bright radius and between 1 and {MAX_LAMP_RADIUS} map pixels.</p>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {stale && !busy && <p role="alert">The token changed. <button className="ghost-button" type="button" onClick={onReload}>Reload light</button></p>}
      <footer>
        {manager && token.lamp && <button type="button" className="ghost-button" disabled={busy || stale} onClick={() => void save(null)}>Remove light</button>}
        <button type="submit" disabled={busy || stale || !valid} className="primary-button">{busy ? "Saving…" : token.lamp ? "Apply light" : "Attach light"}</button>
      </footer>
    </form>
  </dialog>;
}
