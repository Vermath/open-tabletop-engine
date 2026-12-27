import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Flame, Heart, Laugh, Leaf, Lightbulb, Orbit, PartyPopper, Skull, Snowflake, Sparkles, X, Zap, type LucideIcon } from "lucide-react";
import { mapEffects, tableReactions, type LiveTableSignal, type MapEffect, type TableReaction } from "@open-tabletop/core";
import { t } from "./i18n.js";
import { MapViews } from "./map-views.js";
import type { TableSignals } from "./table-signals.js";
import { castColors } from "./moment-colors.js";
import "./table-effects.css";

const reactions = {
  cheer: [PartyPopper, "Cheer", "cheers!", "var(--accent-strong)"],
  love: [Heart, "Love", "sends love", "var(--red)"],
  laugh: [Laugh, "Laugh", "laughs", "var(--teal)"],
  gasp: [Sparkles, "Wow", "is amazed", "var(--turn-next)"],
  idea: [Lightbulb, "Idea", "has an idea", "var(--brass)"],
  doom: [Skull, "Doom", "sees doom ahead", "var(--arcane)"],
} satisfies Record<TableReaction, [LucideIcon, string, string, string]>;

const casts = {
  fire: [Flame, "Fireball"], frost: [Snowflake, "Ice shards"], lightning: [Zap, "Lightning"],
  bloom: [Leaf, "Healing"], void: [Orbit, "Vortex"]
} satisfies Record<MapEffect, [LucideIcon, string]>;

const tint = (color: string) => ({ "--signal-tint": color } as CSSProperties);

function SignalToasts({ table, sceneId }: { table: TableSignals; sceneId?: string }) {
  const [items, setItems] = useState<LiveTableSignal[]>([]);
  useEffect(() => {
    const timers = new Set<number>();
    function clear() {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    }
    const stop = table.subscribe((message) => {
      if (!message) { clear(); setItems([]); return; }
      if (message.signal.kind === "sketch" || message.signal.kind === "spotlight") return;
      if (message.signal.kind === "effect" && message.signal.sceneId !== sceneId) return;
      setItems((prev) => [...prev.slice(-2), message]);
      const id = window.setTimeout(() => {
        setItems((prev) => prev.filter((entry) => entry !== message));
        timers.delete(id);
      }, 3200);
      timers.add(id);
    });
    return () => { stop(); clear(); };
  }, [table, sceneId]);

  return createPortal(<div className="signal-toasts" aria-live="polite" aria-relevant="additions">
    {items.map(({ id, displayName, signal }) => {
      if (signal.kind === "sketch" || signal.kind === "spotlight") return null;
      const [Icon, , description, color] = signal.kind === "reaction" ? reactions[signal.reaction]
        : [...casts[signal.effect], t("casts {0}", t(casts[signal.effect][1])), castColors[signal.effect][1]] as const;
      return <div key={id} style={tint(color)}><Icon size={24} aria-hidden="true"/>
        <span><strong>{displayName}</strong> {signal.kind === "reaction" ? t(description) : description}</span>
      </div>;
    })}
  </div>, document.body);
}

interface Props {
  table: TableSignals;
  canSend: boolean;
  canDirect?: boolean;
  sceneId?: string;
  showMap?: () => void;
}

export function TableEffects({ table, canSend, canDirect, sceneId, showMap }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { muted, connected, aim } = useSyncExternalStore(table.observe, table.state, table.state);
  const disabled = muted || !connected || !canSend;
  const close = () => dialog.current?.close();
  const label = aim ? t("Cancel effect") : t("Reactions and effects");
  return <>
    <button className="ghost-button signal-launcher" type="button" aria-label={label} title={label} aria-haspopup="dialog"
      onClick={() => aim ? table.aim() : dialog.current?.showModal()}>
      {aim ? <X size={18} aria-hidden="true"/> : <Sparkles size={18} aria-hidden="true"/>}
    </button>
    <dialog ref={dialog} className="signal-picker" aria-label={t("Reactions and effects")}>
      <header><h2>{t("Reactions and effects")}</h2>
        <button className="icon-button" type="button" onClick={close} aria-label={t("Close reactions and effects")}><X size={18}/></button></header>
      <h3>{t("React to the table")}</h3>
      <div className="signal-choices">
        {tableReactions.map((name) => {
          const [Icon, title, , color] = reactions[name];
          return <button type="button" key={name} disabled={disabled} style={tint(color)}
            onClick={() => { close(); table.send({ kind: "reaction", reaction: name }); }}>
            <Icon size={24} aria-hidden="true"/>{t(title)}</button>;
        })}
      </div>
      <h3>{t("Cast on the map")}</h3>
      <div className="signal-choices signal-casts">
        {mapEffects.map((effect) => {
          const [Icon, title] = casts[effect];
          return <button type="button" key={effect} disabled={disabled || !sceneId} style={tint(castColors[effect][1])}
            onClick={() => {
              if (!sceneId) return;
              close();
              showMap?.();
              table.aim({ sceneId, effect });
            }}>
            <Icon size={24} aria-hidden="true"/>{t(title)}</button>;
        })}
      </div>
      <p>{!connected ? t("Reconnect to use reactions and effects.") : !canSend ? t("Your role can watch, but can't send reactions or effects.")
        : !sceneId ? t("Open a scene to cast an effect.") : t("Tap for a burst or drag to aim. Only people who can see both points see the cast. Effects never change the game.")}</p>
      {sceneId && <MapViews table={table} sceneId={sceneId} canDirect={Boolean(canDirect && canSend)}
        disabled={disabled} close={close} showMap={showMap}/>}
      <label><input type="checkbox" checked={muted} onChange={(event) => table.mute(event.target.checked)}/> {t("Hide reactions, effects, spotlights and sketches for me")}</label>
    </dialog>
    {typeof document !== "undefined" && <SignalToasts key={sceneId} table={table} sceneId={sceneId}/>}
  </>;
}
