import { tokenElevation, type measureTokenRange, type Token, type VisionPoint } from "@open-tabletop/core";

export type Range = ReturnType<typeof measureTokenRange>;
export type Pair = { from: string; to: string };
export const feet = (value: number) => Math.round(value * 100) / 100 + " ft";
const difference = (rise: number) => rise ? feet(Math.abs(rise)) + (rise > 0 ? " up" : " down") : "Same height";

export function describeRange(range: Range) {
  const across = Math.round(range.distance * 100) / 100 + " " + range.unit + " across";
  return range.direct === undefined
    ? { title: difference(range.rise), detail: across }
    : { title: feet(range.direct) + " direct", detail: across + " · " + difference(range.rise) };
}

/** Accept only the current seat's projected board pieces. The panel stores
 * IDs for this interaction and always reads fresh coordinates and heights. */
export function rangePieces(sceneId: string, visible: readonly Token[]) {
  return visible.filter((piece) => piece.sceneId === sceneId && !piece.hidden && (piece.layer ?? "player") === "player");
}

export function startingPair(pieces: Token[], selected?: string): Pair | undefined {
  const from = pieces.find((piece) => piece.id === selected) ?? pieces[0];
  if (!from) return;
  const to = pieces.find((piece) => tokenElevation(piece) !== tokenElevation(from));
  if (to) return { from: from.id, to: to.id };
}

export function swapPair({ from, to }: Pair): Pair { return { from: to, to: from }; }

export function selectPiece(pair: Pair, origin: boolean, id: string): Pair {
  if (id === (origin ? pair.to : pair.from)) return swapPair(pair);
  return origin ? { ...pair, from: id } : { ...pair, to: id };
}

function pieceAt(pieces: Token[], point: VisionPoint, skip?: string) {
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i]!;
    if (piece.id !== skip && point.x >= piece.x && point.x <= piece.x + piece.width &&
      point.y >= piece.y && point.y <= piece.y + piece.height) return piece;
  }
}

/** Tap a target, Shift-tap an origin or drag from one visible piece to
 * another. Stacked pieces can also be chosen individually in the lists. */
export function pickPair(pieces: Token[], pair: Pair, path: VisionPoint[], shift: boolean, pixel: number): Pair | undefined {
  const a = path[0], b = path.at(-1);
  if (!a || !b) return;
  if (Math.hypot(b.x - a.x, b.y - a.y) > 5 * pixel) {
    const source = pieceAt(pieces, a);
    const target = pieceAt(pieces, b, source?.id);
    if (source && target) return { from: source.id, to: target.id };
  }
  const found = pieceAt(pieces, b, shift ? pair.to : pair.from) ?? pieceAt(pieces, b);
  if (found) return selectPiece(pair, shift, found.id);
}

export function nextPair(pieces: Token[], pair: Pair, origin: boolean, delta: number): Pair {
  const choices = pieces.filter((piece) => piece.id !== (origin ? pair.to : pair.from));
  const index = choices.findIndex((piece) => piece.id === (origin ? pair.from : pair.to));
  const next = choices[index < 0 ? 0 : (index + delta + choices.length) % choices.length];
  return next ? selectPiece(pair, origin, next.id) : pair;
}
