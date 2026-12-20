import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Box = Point & Size;
export type ClipTool = "crop" | "mask" | "highlight" | "ink" | "label";
export type Mark =
  | { tool: "mask" | "highlight"; box: Box }
  | { tool: "ink"; points: Point[]; color: string; width: number }
  | { tool: "label"; point: Point; color: string; text: string; height: number; turns: number };
export type PageEdit = { crop: Box; marks: Mark[]; turns: number };
export type PageHistory = { prior: PageEdit[]; now: PageEdit; later: PageEdit[] };
export const maxMarks = 100;
export const maxStroke = 1800;
export const inkColors = { Ruby: "#c22d4e", Ocean: "#1265a1", Charcoal: "#1e2533", Ivory: "#fff9e5" };
export const highlighter = "#ffd24a";
export const cover = "#141922";

export function pageSize(size: Size, turns: number): Size {
  return turns % 2 ? { width: size.height, height: size.width } : { width: size.width, height: size.height };
}

export function rasterSize(source: Size, requestedScale = 1): Size {
  const { width, height } = source;
  if (!Number.isFinite(width * height) || width <= 0 || height <= 0) throw new Error("Check the page dimensions.");
  const scale = Math.min(requestedScale, pageClipLimits.side / width, pageClipLimits.side / height, Math.sqrt(pageClipLimits.pixels / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export const fullPage = ({ width, height }: Size): Box => ({ x: 0, y: 0, width, height });
export const firstEdits = (paper: Size): PageHistory => ({ prior: [], now: { crop: fullPage(paper), turns: 0, marks: [] }, later: [] });
export const editPage = (history: PageHistory, next: PageEdit): PageHistory =>
  next === history.now ? history : { prior: [...history.prior.slice(-79), history.now], now: next, later: [] };

export function travel(history: PageHistory, redo: boolean): PageHistory {
  const { prior, now, later } = history;
  if (redo) return later.length ? { prior: [...prior, now], now: later[0]!, later: later.slice(1) } : history;
  return prior.length ? { prior: prior.slice(0, -1), now: prior[prior.length - 1]!, later: [now, ...later] } : history;
}

function clamp(value: number, maximum: number, minimum = 0) {
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

export function onPaper(point: Point, size: Size): Point {
  return { x: clamp(point.x, size.width), y: clamp(point.y, size.height) };
}

export function cropField(box: Box, key: keyof Box, input: number, size: Size): Box {
  if (!Number.isFinite(input)) return box;
  const adjusted = { ...box };
  if (key === "x") adjusted.x = clamp(input, size.width - 1);
  if (key === "y") adjusted.y = clamp(input, size.height - 1);
  adjusted.width = clamp(key === "width" ? input : box.width, size.width - adjusted.x, 1);
  adjusted.height = clamp(key === "height" ? input : box.height, size.height - adjusted.y, 1);
  return box[key] === adjusted[key] ? box : adjusted;
}

export function rectangle(start: Point, end: Point): Box {
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
  };
}

export function rotatePage(paper: Size, state: PageEdit, clockwise: boolean): PageEdit {
  const { width, height } = pageSize(paper, state.turns);
  const turns = (value: number) => (value + (clockwise ? 1 : 3)) % 4;
  const point = ({ x, y }: Point): Point => clockwise ? { x: height - y, y: x } : { x: y, y: width - x };
  const box = (item: Box) => rectangle(point(item), point({ x: item.x + item.width, y: item.y + item.height }));
  return {
    turns: turns(state.turns), crop: box(state.crop),
    marks: state.marks.map((mark): Mark => {
      if (mark.tool === "ink") return { ...mark, points: mark.points.map(point) };
      if (mark.tool === "label") return { ...mark, point: point(mark.point), turns: turns(mark.turns) };
      return { ...mark, box: box(mark.box) };
    })
  };
}

export function completeStroke(
  state: PageEdit, size: Size, tool: ClipTool, path: Point[], color: string, label: string, weight: number,
): PageEdit {
  const first = path[0], last = path.at(-1);
  if (!first || !last) return state;
  const box = rectangle(first, last);
  if (tool === "crop") return box.width && box.height ? { ...state, crop: box } : state;
  if (state.marks.length >= maxMarks) return state;
  const unit = Math.max(1, Math.max(size.width, size.height) / 1000);
  let mark: Mark;
  if (tool === "ink") mark = { tool, points: path, color, width: unit * weight };
  else if (tool === "label") {
    if (!label.trim()) return state;
    mark = { tool, text: label.trim(), point: last, turns: 0, color, height: Math.round(unit * (12 + weight * 3)) };
  } else {
    if (!box.width || !box.height) return state;
    mark = { tool, box };
  }
  return { ...state, marks: [...state.marks, mark] };
}
