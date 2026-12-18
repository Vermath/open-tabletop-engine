import { measureTokenRange, tokenCenter, type Token } from "@open-tabletop/core";
import { ArrowLeftRight, Eye, Focus, ScanEye, Shield, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { describeRange } from "../ruler/range.js";
import { assetBlobUrl } from "../api.js";
import { formatNumber, titleCaseLabel } from "../sheet-format.js";
import type { FireOptions } from "./control.js";
import { FireDiagram } from "./diagram.js";
import { checkFire, rangeTo, type Mode } from "./rays.js";
import { coverLevelLabel, sceneCoverOverrideBetween } from "./ruling.js";
import "./fire.css";

type Props = FireOptions & { launcher: HTMLButtonElement; close(): void };
const name = (token: Token) => token.name + (token.hidden || token.layer === "gm" ? " (hidden)" : "");

export default function FireDialog({ scene, reviewer, tokens, request, launcher, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sourceId, setSource] = useState(request.kind === "pair" ? request.source : undefined);
  const [targetId, setTarget] = useState(request.kind === "pair" ? request.target : tokens[0]?.id);
  const [mode, setMode] = useState<Mode>("physical");
  const [wide, setWide] = useState(false);
  const pieces = useMemo(() => tokens.filter((token) => token.sceneId === scene.id), [tokens, scene.id]);
  const targets = pieces.filter((token) => token.id !== sourceId);
  const source = pieces.find((token) => token.id === sourceId);
  const target = targets.find((token) => token.id === targetId);
  const area = request.kind === "template" ? request.area : undefined;
  const origin = useMemo(() => source ? tokenCenter(source) : area?.points[0], [source, area]);
  const focus = area ? undefined : target;
  const review = useMemo(() => origin && checkFire({ walls: scene.walls }, origin, area ? pieces : focus ? [focus] : []),
    [scene.walls, origin, area, pieces, focus]);
  const line = target && review?.lines.get(target.id);
  const blocked = request.kind === "template" ? review?.blocked.filter((id) => !request.omitted.includes(id)) : undefined;
  const pair = target && source && measureTokenRange(scene, source, target);
  const range = pair ?? (target && origin && rangeTo(scene, origin, target));
  const height = pair?.rise ? describeRange(pair) : undefined;
  const manual = sceneCoverOverrideBetween(scene, sourceId, targetId);
  const barriers = new Set(line?.rays.flatMap((ray) => {
    const wall = ray[mode]?.wall;
    return wall ? [wall.concealed ? "concealed door" : wall.kind === "terrain" ? "terrain wall" : wall.kind ?? "wall"] : [];
  }));

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (launcher.isConnected) launcher.focus({ preventScroll: true });
    };
  }, [launcher]);

  return createPortal(<dialog className="fire-dialog" aria-label="Line of fire" aria-modal="true" ref={dialog}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <ScanEye size={22} aria-hidden="true" />
      <div><h2>Line of fire</h2><p>GM preview · {scene.name}</p></div>
      <button type="button" className="icon-button" aria-label="Close line of fire" onClick={close}><X size={18} /></button>
    </header>
    {!target || !origin || !line || !range || !review
      ? <p role="alert">The source or target left the scene. Close this preview and choose again.</p>
      : <div className="fire-body">
        <div className="fire-map">
          <div className="fire-choices" role="group" aria-label="Trace obstacle type">
            <button type="button" className="ghost-button" aria-pressed={mode === "physical"} onClick={() => setMode("physical")}>
              <Shield size={16} aria-hidden="true" />Physical
            </button>
            <button type="button" className="ghost-button" aria-pressed={mode === "sight"} onClick={() => setMode("sight")}>
              <Eye size={16} aria-hidden="true" />Sight
            </button>
            <button type="button" className="ghost-button" onClick={() => setWide(!wide)}>
              <Focus size={16} aria-hidden="true" />{wide ? "Frame pair" : "Full map"}
            </button>
          </div>
          <FireDiagram scene={scene} origin={origin} target={target} targets={targets} line={line}
            art={reviewer.map && assetBlobUrl(reviewer.map)} mode={mode} wide={wide} choose={setTarget} />
          <div className="fire-key">
            <span>● Clear</span><span>◆ Blocked</span><span>Tap a figure to inspect</span>
          </div>
        </div>
        <div className="fire-inspector">
          {source && <label>Source
            <select aria-label="Trace source" value={source.id}
              onChange={(e) => {
                if (e.target.value === targetId) setTarget(source.id);
                setSource(e.target.value);
              }}>
              {pieces.map((token) => <option key={token.id} value={token.id}>{name(token)}</option>)}
            </select>
          </label>}
          {area && <strong>{titleCaseLabel(area.templateShape ?? "circle")} origin</strong>}
          <label>Target
            <select aria-label="Trace target" value={target.id} onChange={(event) => setTarget(event.target.value)}>
              {targets.map((token) => {
                const count = review.lines.get(token.id)?.physical;
                return <option key={token.id} value={token.id}>{name(token)}
                  {area && count !== undefined && (" · " + count + "/5 clear")}</option>;
              })}
            </select>
          </label>
          {source && <button type="button" className="ghost-button" onClick={() => { setSource(target.id); setTarget(source.id); }}>
            <ArrowLeftRight size={15} aria-hidden="true" />Swap direction
          </button>}
          <div className="fire-summary" role="status">
            {height ? <><strong>{height.title}</strong><span>{height.detail}</span></>
              : <strong>{formatNumber(range.distance)} {range.unit} to center</strong>}
            <span data-mode="physical">{line.physical} of 5 physical paths clear</span>
            <span data-mode="sight">{line.sight} of 5 sight lines clear</span>
            {barriers.size > 0 && <p>First obstacles · {[...barriers].join(", ")}</p>}
            {review.onWall && <p>Origin lies on a barrier. Review the starting side manually.</p>}
          </div>
          {manual && <p className="fire-manual"><strong>GM ruling · {coverLevelLabel(manual.level)}</strong> {manual.note}</p>}
          <p>Five samples to the center and inset corners. Physical paths use movement barriers. Sight checks walls and windows. Traces follow the flat map. Check wall height, narrow gaps, creatures, light and fog separately.</p>
          {scene.visibilityMode === "dynamic" && scene.daylight && <p>
            {scene.daylight === "night" ? "At night, ordinary sight needs a light." : "Daylight illuminates this scene."} Use the sentry preview to check a token’s actual view.
          </p>}
          {request.kind === "pair" && source && request.choose &&
            <button type="button" className="primary-button" onClick={() => { request.choose?.(source.id, target.id); close(); }}>
              Use pair for ruling
            </button>}
          {request.kind === "template" && blocked && <>
            <p>Spare selected figures with all five physical paths blocked. Review your choices before applying damage.</p>
            <button type="button" className="primary-button" disabled={!blocked.length} onClick={() => { request.spare(blocked); close(); }}>
              Spare blocked ({blocked.length})
            </button>
          </>}
        </div>
      </div>}
  </dialog>, document.body);
}
