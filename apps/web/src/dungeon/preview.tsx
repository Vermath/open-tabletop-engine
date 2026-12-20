import { Focus, MapPinned, ScanLine, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Artwork } from "./artwork.js";
import type { DungeonPlan, Room } from "./plan.js";

interface Props {
  plan: DungeonPlan;
  art?: Artwork;
  error: string;
  selected: Room;
  onSelect(number: number): void;
}

export function DungeonPreview({ plan, art, error, selected, onSelect }: Props) {
  const [showRooms, setShowRooms] = useState(true);
  const [geometry, setGeometry] = useState(false);
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const { width, height } = plan;

  useLayoutEffect(() => {
    const view = viewport.current, canvas = map.current;
    if (!view || !canvas || zoom === 1) return;
    const x = (selected.x + selected.w / 2) / width * canvas.clientWidth;
    const y = (selected.y + selected.h / 2) / height * canvas.clientHeight;
    view.scrollTo({ left: x - view.clientWidth / 2, top: y - view.clientHeight / 2 });
  }, [width, height, selected, zoom, art]);

  return <section className="dungeon-preview" aria-label="Dungeon preview">
    <div className="dungeon-tools">
      <div role="group" aria-label="Map overlays">
        <button className="ghost-button" type="button" aria-pressed={showRooms} onClick={() => setShowRooms(!showRooms)}>
          <MapPinned size={16} aria-hidden="true" /> Rooms
        </button>
        <button className="ghost-button" type="button" aria-pressed={geometry} onClick={() => setGeometry(!geometry)}>
          <ScanLine size={16} aria-hidden="true" /> Geometry
        </button>
      </div>
      <div role="group" aria-label="Preview zoom">
        <button className="icon-button" type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}><ZoomOut size={17} /></button>
        <button className="ghost-button" type="button" aria-label="Fit dungeon to window" onClick={() => setZoom(1)}><Focus size={15} aria-hidden="true" /> {zoom * 100}%</button>
        <button className="icon-button" type="button" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(zoom + 0.5)}><ZoomIn size={17} /></button>
      </div>
    </div>
    <div ref={viewport} className="dungeon-viewport" tabIndex={0} aria-label="Scroll dungeon preview" aria-busy={!art && !error}>
      <div className="dungeon-fit">
        {art ? <div ref={map} className="dungeon-paper" style={{ width: `min(${100 * zoom}cqw, ${100 * zoom * width / height}cqh)`, aspectRatio: width + " / " + height }}>
          <img src={art.url} alt={plan.name + ", " + plan.rooms.length + " connected rooms"} draggable={false} />
          {geometry && <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="dungeon-geometry">
            {plan.lights.map(({ x, y, range, color }, i) => <circle key={i} cx={x} cy={y} r={range} fill={color} stroke={color} />)}
            {plan.walls.map(({ x1, y1, x2, y2 }, i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />)}
            {plan.doors.map((door, i) => <line className="dungeon-door" key={i} {...door} />)}
          </svg>}
          {showRooms && plan.rooms.map((room) => <button key={room.number} type="button" className="dungeon-pin"
            title={room.label} aria-label={room.label} aria-pressed={room.number === selected.number}
            style={{ left: (room.x + room.w / 2) * 100 / width + "%", top: (room.y + room.h / 2) * 100 / height + "%" }}
            onClick={() => onSelect(room.number)}>{room.number}</button>)}
        </div> : <p role="status">{error || "Laying stone and lighting the rooms…"}</p>}
      </div>
    </div>
    <p>{geometry ? "Blue lines block movement and sight. Gold marks doors. Circles show light range before shadows."
      : `${width} × ${height} cells · ${plan.rooms.length} rooms · ${plan.doors.length} doors · ${plan.lights.length} lights`}</p>
  </section>;
}
