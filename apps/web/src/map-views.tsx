import { BookmarkPlus, Focus, MapPinned, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { castFitsScene, type MapSpotlight } from "@open-tabletop/core";
import { parseBookmarks, viewLimit, viewNameLimit, type Bookmark, type MapView } from "./map-camera.js";
import { t } from "./i18n.js";
import type { TableSignals } from "./table-signals.js";
import "./map-views.css";

type Camera = NonNullable<ReturnType<TableSignals["camera"]["current"]>>;

interface ViewControls {
  table: TableSignals;
  sceneId: string;
  canDirect: boolean;
  disabled: boolean;
  close(): void;
  showMap?: () => void;
}

export function MapViews(props: ViewControls) {
  const { table, sceneId, canDirect, disabled, close, showMap } = props;
  const camera = useSyncExternalStore(table.camera.watch, table.camera.current, table.camera.current);
  const key = camera?.scene.id === sceneId && table.camera.storageKey(camera.scene);
  return <section className="map-views" aria-label={t("Map views")}>
    {canDirect && <button className="ghost-button" type="button" disabled={disabled || (!camera && !showMap)}
      onClick={() => {
        close();
        showMap?.();
        table.aim({ sceneId, effect: "spotlight" });
      }}><Focus size={18} aria-hidden="true"/>{t("Spotlight a place")}</button>}
    {camera && key && <SavedViews key={key} {...props} camera={camera} storageKey={key}/>}
  </section>;
}

function SavedViews({ camera, storageKey, table, sceneId, canDirect, disabled, close }: ViewControls & { camera: Camera; storageKey: string }) {
  const [views, setViews] = useState<Bookmark[]>(() => {
    try { return parseBookmarks(localStorage.getItem(storageKey), camera.scene); }
    catch { return []; }
  });
  const [name, setName] = useState("");
  const [local, setLocal] = useState(true);
  const [notice, setNotice] = useState("");
  const entry = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) setViews(parseBookmarks(event.newValue, camera.scene));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [camera, storageKey]);

  function update(next: Bookmark[], message: string) {
    setViews(next);
    setNotice(message);
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setLocal(true);
    } catch { setLocal(false); }
  }
  function save() {
    const view = camera.read();
    if (!view || table.camera.current() !== camera) return setNotice(t("Open the map to save a view."));
    if (views.length >= viewLimit) return;
    const label = name.trim();
    if (!label || views.some((item) => item.name === label)) {
      setNotice(!label ? t("Name your view first.") : t("That name is in use. Try another."));
      entry.current?.focus();
      return;
    }
    update([...views, { name: label, ...view }], t("Saved {0}.", label));
    setName("");
  }
  return <details className="saved-map-views">
    <summary><MapPinned size={17} aria-hidden="true"/>{t("Saved views")} <span>{views.length}/{viewLimit}</span></summary>
    <p>{local ? t("Private to this browser.") : t("Storage unavailable. Changes last until you leave the map.")}
      {canDirect && " " + t("Spotlights share a location with people who can see it. Names stay private.")}</p>
    {views.map((view) => <div className="map-view-row" key={view.name}>
      <button type="button" className="ghost-button" aria-label={t("Go to {0}", view.name)}
        onClick={() => {
          if (table.camera.current() === camera && camera.show(view)) close();
          else setNotice(t("Open the map to visit this view."));
        }}><span>{view.name}</span><small>{Math.round(view.zoom * 100)}%</small></button>
      {canDirect && <button type="button" className="icon-button" disabled={disabled}
        aria-label={t("Spotlight {0}", view.name)} title={t("Share spotlight")}
        onClick={() => {
          if (table.send({ kind: "spotlight", sceneId, at: view.at, zoom: view.zoom })) close();
        }}><Focus size={17} aria-hidden="true"/></button>}
      <button type="button" className="icon-button" aria-label={t("Remove {0}", view.name)} title={t("Remove saved view")}
        onClick={() => update(views.filter((v) => v !== view), t("Removed {0}.", view.name))}>
        <Trash2 size={16} aria-hidden="true"/></button>
    </div>)}
    {views.length < viewLimit && <form onSubmit={(event) => { event.preventDefault(); save(); }}>
      <input type="text" aria-label={t("Map view name")} maxLength={viewNameLimit} placeholder={t("Name this view")}
        value={name} ref={entry} onChange={(event) => setName(event.target.value)}/>
      <button type="submit" className="ghost-button" disabled={!name.trim()}>
        <BookmarkPlus size={17} aria-hidden="true"/>{t("Save view")}</button>
    </form>}
    <div className="map-view-feedback" role="status">{notice}</div>
  </details>;
}

interface Highlight { id: string; signal: MapSpotlight; sender: string; mine: boolean }

export function SharedSpotlight({ table, sceneId, still }: { table: TableSignals; sceneId: string; still: boolean }) {
  const camera = useSyncExternalStore(table.camera.watch, table.camera.current, table.camera.current);
  if (!camera || camera.scene.id !== sceneId) return null;
  return <Spotlight key={table.camera.storageKey(camera.scene)} table={table} camera={camera} still={still}/>;
}

function Spotlight({ table, camera, still }: { table: TableSignals; camera: Camera; still: boolean }) {
  const [mark, setMark] = useState<Highlight>();
  const [home, setHome] = useState<MapView>();
  const [followed, setFollowed] = useState("");
  const [interacting, setInteracting] = useState(false);
  function dismiss() {
    setMark(undefined);
    setHome(undefined);
    setFollowed("");
    setInteracting(false);
  }
  useEffect(() => {
    dismiss();
    return table.subscribe((event) => {
      if (!event) return dismiss();
      const { id, signal, displayName, userId } = event;
      if (document.hidden || signal.kind !== "spotlight" || !castFitsScene(signal, camera.scene)) return;
      setMark({ id, signal, sender: displayName, mine: userId === table.userId });
    });
  }, [camera, table]);

  // A viewer who follows retains the way back even after the marker fades.
  useEffect(() => {
    if (!mark || interacting) return;
    const timer = window.setTimeout(() => setMark(undefined), 15_000);
    return () => window.clearTimeout(timer);
  }, [mark, interacting]);

  if (!mark && !home) return null;
  function visit(view: MapView) {
    return table.camera.current() === camera && camera.show(view);
  }
  const canFollow = mark && !mark.mine && mark.id !== followed;
  return <>
    {mark && <span key={mark.id} className="map-spotlight" aria-hidden="true" data-still={still || undefined} style={{
      left: mark.signal.at.x / camera.scene.width * 100 + "%", top: mark.signal.at.y / camera.scene.height * 100 + "%",
    }}/>}
    {createPortal(<div className="map-spotlight-notice" role="group" aria-label={t("Map spotlight")}
      onFocus={() => setInteracting(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); dismiss(); } }}>
      <div aria-live="polite"><Focus size={18} aria-hidden="true"/>
        <span>{!mark ? t("Spotlight ended") : mark.mine ? t("You placed a spotlight") : <><strong>{mark.sender}</strong> {t("shared a location")}</>}</span>
      </div>
      {canFollow && <button type="button" className="primary-button" onClick={() => {
        const original = home ?? camera.read();
        if (!original || !visit(mark.signal)) return;
        setHome(original);
        setFollowed(mark.id);
        setInteracting(false);
      }}>{t("Show me")}</button>}
      {home && <button type="button" className="ghost-button" onClick={() => {
        if (visit(home)) dismiss();
      }}><RotateCcw size={15} aria-hidden="true"/>{t("Return to my view")}</button>}
      <button type="button" className="icon-button" aria-label={t("Dismiss spotlight")} onClick={dismiss}><X size={16}/></button>
    </div>, document.body)}
  </>;
}
