import { castFitsScene, sketchDurationSeconds, type MapSketch, type Scene, type VisionPoint } from "@open-tabletop/core";
import { useLayoutEffect, useState } from "react";
import type { TableSignals } from "../table-signals.js";
import { drawingLabel } from "./stroke.js";
import "./sketch.css";

interface StrokeProps {
  scene: Pick<Scene, "width" | "height">;
  pixel: number;
  points: VisionPoint[];
  color: string;
  label?: string;
  sender?: string;
  erase?: boolean;
}

export function DrawingStroke({ scene, pixel, points, color, label, sender, erase }: StrokeProps) {
  const anchor = points[0];
  if (!anchor) return null;
  const text = sender ?? drawingLabel(label);
  const width = Math.min(scene.width * .9, Math.max(1, Array.from(text ?? "").length) * 8 * pixel);
  const x = Math.max(3 * pixel, Math.min(scene.width - width - 4 * pixel, anchor.x + 6 * pixel));
  const y = Math.min(scene.height - 4 * pixel, anchor.y < 27 * pixel ? anchor.y + 21 * pixel : anchor.y - 9 * pixel);
  const coords = points.map((point) => point.x + "," + point.y).join(" ");
  return <g className={"scene-annotation drawing" + (erase ? " erase" : "")} style={{ color: erase ? "var(--red)" : color }}>
    <polyline className="sketch-outline" points={coords} />
    <polyline points={coords} />
    {text && <text x={x} y={y} style={{ fontSize: 13 * pixel, strokeWidth: 4 * pixel }}
      lengthAdjust="spacingAndGlyphs" textLength={text.length * 8 * pixel > width ? width : undefined}>{text}</text>}
  </g>;
}

interface Mark {
  id: string;
  sender: string;
  sketch: MapSketch;
  expires: number;
}

/** Each mark is an authoritative echo. Switching scenes, going to the
 * background, reconnecting or muting immediately clears every mark. */
export function PartySketches({ scene, pixel, table, still }: {
  scene: Scene; pixel: number; table: TableSignals; still: boolean;
}) {
  const { id, width, height } = scene;
  const [marks, setMarks] = useState<Mark[]>([]);
  useLayoutEffect(() => {
    let timer: number | undefined;
    let current: Mark[] = [];
    function update(next: Mark[]) {
      window.clearTimeout(timer);
      current = next;
      setMarks(next);
      if (next.length) {
        const until = Math.max(0, next[0]!.expires - performance.now());
        timer = window.setTimeout(() => update(current.filter((mark) => mark.expires > performance.now())), Math.ceil(until));
      }
    }
    const clear = () => update([]);
    const stop = table.subscribe((event) => {
      if (!event) return clear();
      if (document.hidden || event.signal.kind !== "sketch" || !castFitsScene(event.signal, { id, width, height })) return;
      update([...current.slice(-11), {
        id: event.id, sketch: event.signal, sender: Array.from(event.displayName).slice(0, 24).join(""),
        expires: performance.now() + sketchDurationSeconds * 1000,
      }]);
    });
    clear();
    document.addEventListener("visibilitychange", clear);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", clear);
      window.clearTimeout(timer);
    };
  }, [table, id, width, height]);
  if (!marks.length) return null;
  return <svg className="annotation-layer party-sketches" viewBox={`0 0 ${width} ${height}`} data-still={still || undefined}
    aria-label="Party sketches" aria-live="polite" aria-relevant="additions">
    {marks.map(({ id: key, sketch, sender }) => <g key={key} role="img" aria-label={sender + " sketched on the map"}
      style={{ animationDuration: sketchDurationSeconds + "s" }}>
      <DrawingStroke scene={scene} pixel={pixel} color={sketch.color} points={sketch.points} sender={sender} />
    </g>)}
  </svg>;
}
