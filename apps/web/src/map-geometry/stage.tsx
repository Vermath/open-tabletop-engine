import { clampScenePoint, sceneGridSize, type MapAsset, type Scene } from "@open-tabletop/core";
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { previewDoorWalls } from "../door-preview.js";
import { LightPreview, MapBackdrop, SightPreview } from "./background.js";
import { Drawing, Grips, Guide, type Grip } from "./drawing.js";
import { draw, fitPortal, identify, remove, update, type Change, type Feature, type Geometry, type Selection, type Tool } from "./edit.js";
import { endOf, gap, pickRadius, placePoint, roundPoint, startOf, translateWall, wallAt, type Point } from "./placement.js";

export interface StageOptions { grid: boolean; join: boolean; chain: boolean; illuminate: boolean; width: number }
interface Props {
  scene: Scene;
  asset?: MapAsset;
  geometry: Geometry;
  feature?: Feature;
  settings: StageOptions;
  tool: Tool;
  zoom: number;
  anchor?: Point;
  probe?: Point;
  onAnchor(point?: Point): void;
  onChange(change: Change): boolean;
  onSelect(selection?: Selection): void;
  onEnd(): void;
}
interface Gesture {
  id: number;
  start: Point;
  grip?: Grip;
  feature?: Feature;
}
interface Modifiers { shiftKey: boolean; altKey: boolean }

export function GeometryStage(props: Props) {
  const { geometry, scene, asset, tool, feature, settings, zoom, anchor, onSelect, onAnchor, onChange, onEnd } = props;
  const drawing = useRef<SVGSVGElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const grab = useRef<Gesture | undefined>(undefined);
  const description = useId();
  const [unit, setUnit] = useState(scene.width / 820);
  const [cursor, setCursor] = useState<Point>();
  const [manualSight, setSight] = useState<Point>();
  const sight = tool === "select" ? props.probe : manualSight;
  const preview = useMemo(() => tool === "sight" ? previewDoorWalls(geometry) : geometry, [geometry, tool]);
  const [moving, setMoving] = useState<Feature>();
  const [from, setFrom] = useState<Point>();
  const light = tool === "light" || tool === "darkness";
  const portal = tool === "door" || tool === "window";
  const cell = sceneGridSize(scene);
  const previousZoom = useRef(zoom);

  useLayoutEffect(() => {
    const element = drawing.current;
    if (!element) return;
    const measure = () => {
      const scale = element.getScreenCTM()?.a;
      if (scale && scale > 0) setUnit(1 / scale);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const view = scroll.current;
    if (!view) return;
    const ratio = zoom / previousZoom.current;
    previousZoom.current = zoom;
    if (zoom === 1) return;
    const active = drawing.current?.querySelector('[data-active="true"]');
    if (active && tool === "select") {
      const box = active.getBoundingClientRect(), viewport = view.getBoundingClientRect();
      view.scrollBy(box.x + box.width / 2 - viewport.x - viewport.width / 2, box.y + box.height / 2 - viewport.y - viewport.height / 2);
    } else if (ratio !== 1) {
      view.scrollBy((view.scrollLeft + view.clientWidth / 2) * (ratio - 1), (view.scrollTop + view.clientHeight / 2) * (ratio - 1));
    }
  }, [feature?.id, tool, zoom]);

  function cancel() {
    grab.current = undefined;
    setFrom(undefined);
    setMoving(undefined);
  }

  useLayoutEffect(() => {
    cancel();
    setCursor(undefined);
    if (tool !== "sight") setSight(undefined);
  }, [tool]);

  function point(event: PointerEvent): Point {
    const matrix = drawing.current!.getScreenCTM()!;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return clampScenePoint(scene, local);
  }

  function pick(p: Point, keys: Modifiers, start?: Point, source?: Feature) {
    const shift = keys.shiftKey && tool !== "room";
    const center = source ? !("x1" in source) : light;
    return placePoint(scene, geometry.walls, p, {
      grid: settings.grid && !keys.altKey, join: settings.join && !keys.altKey, unit,
    }, { axisFrom: shift ? start : undefined, center, ignore: source?.id });
  }

  function move(gesture: Gesture, p: Point, keys: Modifiers): Feature {
    const item = gesture.feature!;
    if ("x1" in item) {
      if (gesture.grip === "start") {
        const next = pick(p, keys, endOf(item), item);
        return { ...item, x1: next.x, y1: next.y };
      }
      if (gesture.grip === "end") {
        const next = pick(p, keys, startOf(item), item);
        return { ...item, x2: next.x, y2: next.y };
      }
      const target = { x: item.x1 + p.x - gesture.start.x, y: item.y1 + p.y - gesture.start.y };
      return translateWall(scene, item, pick(target, keys, startOf(item), item));
    }
    if (gesture.grip === "radius") {
      const radius = Math.min(10000, Math.max(1, Math.round(gap(item, p))));
      return { ...item, radius, dimRadius: radius, brightRadius: item.brightRadius && Math.min(item.brightRadius, radius * .99) };
    }
    return { ...item, ...pick(p, keys, item, item) };
  }

  function place(p: Point, keys: Modifiers, start?: Point) {
    if (tool === "select") return;
    if (tool === "sight") { setSight(roundPoint(p)); return; }
    const hit = pick(p, keys, start);
    if (light) { onChange(draw(geometry, scene, tool, hit, hit)); return; }
    if (!start) {
      const host = portal && !keys.altKey && wallAt(geometry.walls, p, pickRadius(scene, unit));
      if (host && portal) {
        onChange(fitPortal(geometry, host, p, tool, settings.width));
        return;
      }
      onAnchor(hit);
      setCursor(hit);
      return;
    }
    if (gap(start, hit) < .5) return;
    const applied = onChange(draw(geometry, scene, tool, start, hit));
    if (applied) onAnchor(settings.chain && (tool === "wall" || tool === "terrain") ? hit : undefined);
  }

  function begin(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !event.isPrimary || grab.current) return;
    const svg = event.currentTarget;
    const target = (event.target as Element).closest<SVGElement>("[data-grip], [data-wall], [data-light]")?.dataset;
    const start = point(event);
    const gesture: Gesture = { id: event.pointerId, start };
    if (tool === "select" && target) {
      gesture.grip = target.grip as Grip | undefined;
      gesture.feature = target.grip ? feature : target.wall !== undefined
        ? geometry.walls[Number(target.wall)] : geometry.lights[Number(target.light)];
      if (gesture.feature) onSelect(identify(gesture.feature));
    }
    svg.focus({ preventScroll: true });
    svg.setPointerCapture(event.pointerId);
    grab.current = gesture;
  }

  function hover(event: PointerEvent<SVGSVGElement>) {
    const gesture = grab.current;
    if (gesture && gesture.id !== event.pointerId) return;
    const hit = point(event);
    if (gesture?.feature && gap(gesture.start, hit) > 2 * unit) setMoving(move(gesture, hit, event));
    if (tool !== "select") {
      const drag = !light && tool !== "sight" && gesture && !anchor && gap(gesture.start, hit) > 3 * unit
        ? pick(gesture.start, event) : undefined;
      setFrom(drag);
      setCursor(tool === "sight" ? hit : pick(hit, event, anchor ?? drag));
    }
  }

  function finish(event: PointerEvent<SVGSVGElement>) {
    const gesture = grab.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    cancel();
    const hit = point(event);
    const moved = gap(gesture.start, hit) > 3 * unit;
    if (tool !== "select") place(hit, event, anchor ?? (moved ? pick(gesture.start, event) : undefined));
    else if (gesture.feature && moved) onChange(update(geometry, move(gesture, hit, event), settings.join && !event.altKey));
    else if (!gesture.feature && !moved) onSelect(undefined);
  }

  function key(event: KeyboardEvent<SVGSVGElement>) {
    if (event.ctrlKey || event.metaKey || grab.current) return;
    const amount = event.shiftKey ? 1 : cell;
    const current = cursor ?? { x: scene.width / 2, y: scene.height / 2 };
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (tool !== "select" && !event.repeat) place(current, event, anchor);
      return;
    }
    if (tool === "select" && feature && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      if (!event.repeat) onChange(remove(geometry, feature));
      return;
    }
    const dx = event.key === "ArrowRight" ? amount : event.key === "ArrowLeft" ? -amount : 0;
    const dy = event.key === "ArrowDown" ? amount : event.key === "ArrowUp" ? -amount : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    if (tool === "select" && feature) {
      const next = "x1" in feature ? translateWall(scene, feature, { x: feature.x1 + dx, y: feature.y1 + dy })
        : { ...feature, ...clampScenePoint(scene, { x: feature.x + dx, y: feature.y + dy }) };
      onChange(update(geometry, next, settings.join && !event.altKey));
    } else {
      const next = clampScenePoint(scene, { x: current.x + dx, y: current.y + dy });
      setCursor(event.shiftKey ? next : pick(next, event, anchor));
    }
  }

  const hint = tool === "select" ? "Drag a line, corner or light. Arrows move the selection. Shift nudges by one pixel."
    : tool === "sight" ? "Choose an eye position to test sight through walls and openings. Fog and darkness are ignored."
    : light ? "Choose a point to place a source. Select it to adjust colour and range."
    : anchor ? "Choose the next corner. Shift keeps a line straight. Escape finishes the stroke."
    : portal ? "Choose a wall to cut an opening or drag to draw a separate span."
    : "Drag or choose two corners. Arrows position the cursor and Enter sets a point.";
  return <>
    <div className="geometry-viewport" ref={scroll}>
      <div className="geometry-fit" style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}>
        <div className="geometry-map" style={{
          width: `min(100cqw, ${100 * scene.width / scene.height}cqh)`, aspectRatio: scene.width + " / " + scene.height,
          "--latch": 4 * unit + "px",
        } as CSSProperties}>
          <MapBackdrop scene={scene} asset={asset} grid={settings.grid} />
          {settings.illuminate && <LightPreview scene={scene} geometry={preview} />}
          {sight && <SightPreview scene={scene} geometry={preview} source={sight} />}
          <svg className="geometry-surface" ref={drawing} viewBox={`0 0 ${scene.width} ${scene.height}`} data-mode={tool}
            role="application" aria-label="Map drawing surface" aria-describedby={description} tabIndex={0}
            onFocus={() => { if (!cursor && tool !== "select") setCursor({ x: scene.width / 2, y: scene.height / 2 }); }}
            onKeyDown={key} onPointerDown={begin} onPointerMove={hover} onPointerUp={finish}
            onLostPointerCapture={cancel} onPointerCancel={cancel}
            onContextMenu={(event) => { event.preventDefault(); cancel(); onEnd(); }}>
            <Drawing geometry={preview} selected={tool === "sight" ? undefined : feature} unit={unit} />
            {tool === "select" && (moving ?? feature) && <Grips feature={(moving ?? feature)!} unit={unit} />}
            <Guide tool={tool} anchor={anchor ?? from} cursor={tool === "select" ? undefined : cursor} moving={moving} unit={unit} sight={sight} />
          </svg>
        </div>
      </div>
    </div>
    <div className="geometry-hint">
      <p id={description}>{hint}</p>
      {cursor && tool !== "select" && <output aria-label="Map cursor">{Math.round(cursor.x)} × {Math.round(cursor.y)}</output>}
    </div>
  </>;
}
