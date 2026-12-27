import { usePaletteTarget } from "./palette-launch.js";
import { isSceneDaylight, isSceneWeather, type MapAsset, type Scene, type SceneDaylight, type SceneWeather } from "@open-tabletop/core";
import { CloudFog, CloudRain, CloudRainWind, Flame, Pause, Play, Snowflake, Sun, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { assetThumbnailUrl } from "./api.js";
import { mapHasMotion, setMapMotionPaused, useMapMotion } from "./scene-motion.js";
import { SceneWeatherLayer } from "./scene-weather.js";
import { DaylightControls, DaylightTint } from "./scene-daylight.js";
import { errorMessage } from "./sheet-format.js";

const effects = {
  clear: { label: "Clear", icon: Sun },
  rain: { label: "Rain", icon: CloudRain },
  storm: { label: "Storm", icon: CloudRainWind },
  snow: { label: "Snow", icon: Snowflake },
  mist: { label: "Mist", icon: CloudFog },
  embers: { label: "Embers", icon: Flame }
} as const;
type Effect = keyof typeof effects;
type SaveWeather = (weather?: SceneWeather, daylight?: SceneDaylight) => Promise<void>;

interface AtmosphereProps {
  scene: Scene;
  asset?: MapAsset;
  userId: string;
  switching?: boolean;
  lampMotion?: boolean;
  canSetDaylight?: boolean;
  onSave?: SaveWeather;
}

export function SceneAtmosphere({ scene, asset, userId, onSave, switching, lampMotion, canSetDaylight }: AtmosphereProps) {
  const [open, setOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const motion = Boolean(lampMotion) || mapHasMotion(scene, asset);
  const mode = useMapMotion(userId, motion || open);
  usePaletteTarget("weather", Boolean(onSave) && !switching, () => setOpen(true));
  if (!motion && !onSave) return null;
  const paused = mode !== "playing";
  const reduced = mode === "reduced";
  const MotionIcon = mode === "paused" ? Play : Pause;
  const action = reduced ? "Map motion paused by reduced motion" : paused ? "Resume map motion for me" : "Pause map motion for me";
  const toggle = <button className={onSave ? "ghost-button" : "icon-button map-atmosphere-button"} type="button"
    aria-label={action} title={action} disabled={reduced} onClick={() => setMapMotionPaused(userId, !paused)}>
    <MotionIcon size={16} aria-hidden="true" />{onSave && action}
  </button>;
  if (!onSave) return toggle;
  const weather = isSceneWeather(scene.weather) ? scene.weather : undefined;
  const daylight = isSceneDaylight(scene.daylight) ? scene.daylight : undefined;
  const { label, icon: Icon } = effects[weather?.kind ?? "clear"];
  return <>
    <button ref={launcher} className="icon-button map-atmosphere-button" type="button" aria-haspopup="dialog" disabled={switching}
      aria-label="Scene weather and motion" title={`Scene weather, lighting and motion · ${label}${weather ? " " + weather.intensity + "%" : ""}${daylight ? " · " + daylight : ""}`}
      data-active={!!weather || !!daylight || undefined} onClick={() => setOpen(true)}>
      <Icon size={18} aria-hidden="true" />
    </button>
    {open && createPortal(<WeatherDialog current={weather} asset={asset} name={scene.name} paused={paused}
      daylight={daylight} dynamic={scene.visibilityMode === "dynamic"} canSetDaylight={canSetDaylight}
      launcher={launcher.current} onSave={onSave} onClose={() => setOpen(false)}>{toggle}</WeatherDialog>, document.body)}
  </>;
}

function sameWeather(left?: SceneWeather, right?: SceneWeather) {
  return left?.kind === right?.kind && left?.intensity === right?.intensity;
}

function WeatherDialog({ current, daylight, dynamic, canSetDaylight, asset, name, paused, launcher, onSave, onClose, children }: {
  current?: SceneWeather; asset?: MapAsset; name: string; paused: boolean; launcher: HTMLButtonElement | null;
  daylight?: SceneDaylight; dynamic: boolean; canSetDaylight?: boolean;
  onSave: SaveWeather; onClose(): void; children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial, setInitial] = useState(current);
  const [initialLight, setInitialLight] = useState(daylight);
  const [light, setLight] = useState(daylight);
  const [kind, setKind] = useState<Effect>(current?.kind ?? "clear");
  const [intensity, setIntensity] = useState(current?.intensity ?? 60);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const draft = kind === "clear" ? undefined : { kind, intensity };
  const conflict = !sameWeather(initial, current) || initialLight !== daylight || (!canSetDaylight && light !== daylight);
  const unchanged = sameWeather(draft, current) && light === daylight;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (!launcher?.isConnected) return;
      // A palette command or a narrower viewport can leave the weather
      // button inside the folded Layers panel. Return to its visible opener.
      const target = launcher.getClientRects().length ? launcher
        : launcher.closest(".map-layer-dock")?.querySelector<HTMLButtonElement>(".map-layer-dock-toggle");
      target?.focus({ preventScroll: true });
    };
  }, [launcher]);

  async function apply() {
    if (pending || conflict || unchanged) return;
    setPending(true);
    setError(undefined);
    try {
      await onSave(draft, light);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  return <dialog ref={dialog} className="scene-weather-dialog" aria-label="Scene weather and motion" aria-modal="true"
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
    <header>
      <div><h2>Weather and lighting</h2><p>{name}</p></div>
      <button className="icon-button" type="button" aria-label="Close scene weather" disabled={pending} onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div className="weather-preview" aria-hidden="true">
      {asset?.mimeType.startsWith("image/") && !asset.image?.animated && asset.lifecycle?.status !== "deleted"
        ? <img src={assetThumbnailUrl(asset)} alt="" />
        : <WeatherValley />}
      <DaylightTint daylight={light} />
      {draft && <SceneWeatherLayer {...draft} width={480} height={160} paused={paused} preview />}
      <span>{paused ? "Still preview" : "Preview"}</span>
    </div>
    {canSetDaylight && <DaylightControls current={light} dynamic={dynamic} pending={pending} onChange={setLight} />}
    <div className="weather-presets" role="group" aria-label="Weather effect">
      {(Object.keys(effects) as Effect[]).map((id) => {
        const { label, icon: Icon } = effects[id];
        return <button key={id} type="button" className="ghost-button" disabled={pending} aria-pressed={kind === id}
          onClick={() => setKind(id)}>
          <Icon size={17} aria-hidden="true" /> {label}
        </button>;
      })}
    </div>
    <label className="weather-intensity">
      Intensity <output>{draft ? intensity + "%" : "Off"}</output>
      <input type="range" min={1} max={100} step={1} value={intensity} aria-label="Weather intensity"
        aria-valuetext={intensity + "%"} disabled={!draft || pending} onChange={(event) => setIntensity(event.target.valueAsNumber)} />
    </label>
    <div className="weather-personal">{children}<p>Applies to map videos, weather and animated lights on this device.</p></div>
    {error && !conflict && <p role="alert">{error}</p>}
    {conflict && !pending && <div role="alert">
      <p>Another editor changed the weather or lighting while you were previewing.</p>
      <button type="button" className="ghost-button" onClick={() => {
        setInitial(current); setKind(current?.kind ?? "clear"); setIntensity(current?.intensity ?? 60); setError(undefined);
        setInitialLight(daylight); setLight(daylight);
      }}>Load current settings</button>
    </div>}
    <footer>
      <p>Applies to everyone on this scene.</p>
      <button type="button" className="primary-button" disabled={pending || conflict || unchanged} onClick={() => void apply()}>
        {pending ? "Applying…" : light === daylight ? "Apply weather" : sameWeather(draft, current) ? "Apply lighting" : "Apply both"}
      </button>
    </footer>
  </dialog>;
}

/** A quiet landscape for grid-only boards, without downloading a second video. */
function WeatherValley() {
  return <svg viewBox="0 0 480 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="310" cy="42" r="20" fill="#fff4cb" />
    <path d="M0 64 63 33 98 60 148 26 257 96 284 72 328 90 369 48 391 63 453 35 480 46V160H0Z" fill="#536885" />
    <path d="m105 61 43-35 44 29-30-9-11 6-9-10zm312-10 36-16 27 11-28-2-9 6-4-6Z" fill="#cbccd0" />
    <path d="M0 70 48 61 149 92 247 108 329 96 453 70 480 71V160H0Z" fill="#31495e" />
    <path d="M0 110H480V160H0Z" fill="#74909a" />
    <path d="M296 113h20m-29 6h38m-13 4h21m-42 4h19m-26 6h22" stroke="#fee0b1" strokeWidth="1.5" />
    <path d="m0 100 112 13 114 33 63 14H0zm480 6-74 10-101 44h175Z" fill="#182b36" />
    {[10, 33, 51, 80, 97, 148, 164, 191, 389, 415, 429, 458, 474].map((x) =>
      <path key={x} transform={`translate(${x} ${115 + Math.min(x, 480 - x) * 0.17}) scale(${0.48 + (x % 11) * 0.085})`}
        d="M-3 0v-12h-19l12-20h-6l10-16h-5L0-75l11 27H6l10 16h-6l12 20H3V0Z" fill="#182b36" />)}
  </svg>;
}
