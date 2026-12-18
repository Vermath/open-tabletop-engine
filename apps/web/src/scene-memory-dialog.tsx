import type { Scene, SceneMemoryCommand, SceneMemoryMode } from "@open-tabletop/core";
import { Map, MapPinOff, RotateCcw, UserRound, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "./sheet-format.js";
import "./scene-memory-dialog.css";

export type MemoryChoice = SceneMemoryMode | "off";
const choices = [
  { mode: "off", name: "Off", icon: MapPinOff, text: "Use ordinary fog and lighting. Save no discoveries." },
  { mode: "individual", name: "Each player", icon: UserRound, text: "Each player remembers what their own pieces saw." },
  { mode: "party", name: "Party map", icon: UsersRound, text: "All players on this map share the ground explored by party members." },
] as const;

interface Props {
  scene: Scene;
  current: MemoryChoice;
  onSave(command: SceneMemoryCommand): Promise<void>;
  onClose(): void;
}

export default function SceneMemoryDialog({ scene, current, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState(current);
  const [reset, setReset] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const changing = choice !== current;
  const discarding = current !== "off" && (reset || changing);
  const allowed = (changing || reset) && (!discarding || confirmed) && !busy;
  async function save() {
    if (!allowed) return;
    setBusy(true);
    setError("");
    try { await onSave(reset ? { reset: true } : { mode: choice }); }
    catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }

  return <dialog aria-label="Map memory" aria-modal="true" className="map-memory-dialog" ref={dialog}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <header>
      <Map size={19} aria-hidden="true" />
      <h2>Map memory</h2>
      <button className="icon-button" aria-label="Close map memory" type="button" disabled={busy} onClick={onClose}><X size={16} /></button>
    </header>
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <legend>{scene.name}</legend>
        <p>Moving a piece with vision records the ground it can see. Players see that ground in dim ink. Tokens and actions still require live sight.</p>
        {choices.map(({ mode, name, text, icon: Icon }) => <label key={mode} data-selected={choice === mode} className="map-memory-choice">
          <Icon size={20} aria-hidden="true" />
          <span><strong>{name}</strong><span>{text}</span></span>
          <input type="radio" name="map-memory" aria-label={name} value={mode} checked={choice === mode}
            onChange={() => { setChoice(mode); setReset(false); setConfirmed(false); setError(""); }} />
        </label>)}
        {choice !== "off" && <p role="note">{scene.visibilityMode === "dynamic" ?
          "Players need light or a sense such as darkvision. Hide fog always conceals explored ground." :
          "Unvisited ground goes dark until a player sees it or you reveal it. Hide fog always wins."}</p>}
        {choice === "off" && changing && scene.visibilityMode !== "dynamic" && !scene.fog.some((region) => !region.hidden) &&
          <p role="alert">There is no active fog. Switching off will reveal the entire map.</p>}
        {discarding && <label className="map-memory-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          Clear everyone's discoveries on this map. This cannot be undone.
        </label>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
      <footer>
        {current !== "off" && !changing && <button type="button" className="ghost-button" disabled={busy}
          onClick={() => { setReset(!reset); setConfirmed(false); }}>
          <RotateCcw size={14} />{reset ? "Keep discoveries" : "Clear map"}
        </button>}
        <button type="submit" className="primary-button" disabled={!allowed}>
          {busy ? "Saving…" : reset ? "Clear discoveries" : "Save map memory"}
        </button>
      </footer>
    </form>
  </dialog>;
}
