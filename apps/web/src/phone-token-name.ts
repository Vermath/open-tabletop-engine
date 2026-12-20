import type { BoardRect } from "./board-canvas-geometry.js";

type Bounds = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;
const rest = { x: 0, y: 0 };

/** Preserve a clear CSS anchor. Otherwise find the closest open space in the
 * visible part of the map. All inputs are in screen pixels, including at zoom. */
export function phoneNameOffset(name: BoardRect, token: Bounds, frame: Bounds, obstacles: Bounds[]) {
  const { left, top, width, height } = name;
  const minX = frame.left + 2, maxX = frame.right - width - 2;
  const minY = frame.top + 2, maxY = frame.bottom - height - 2;
  if (!width || !height || maxX < minX || maxY < minY ||
    token.right <= frame.left || token.left >= frame.right || token.bottom <= frame.top || token.top >= frame.bottom) return rest;

  const blocked = [token, ...obstacles.filter(b => b.right > b.left && b.bottom > b.top)];
  const clear = (x: number, y: number, gap: number) => blocked.every(b =>
    x + width + gap <= b.left || y + height + gap <= b.top || x >= b.right + gap || y >= b.bottom + gap);
  if (left >= minX && left <= maxX && top >= minY && top <= maxY && clear(left, top, 1)) return rest;

  // A nearest free position is centred on the piece or flush with an edge.
  // Try the actual boundaries instead of walking across the map pixel by pixel.
  const centerX = (token.left + token.right - width) / 2;
  const centerY = (token.top + token.bottom - height) / 2;
  const xs = [centerX], ys = [centerY];
  for (const box of blocked) {
    xs.push(box.left - width - 3, box.right + 3);
    ys.push(box.top - height - 3, box.bottom + 3);
  }
  let best = rest;
  let distance = Infinity;
  for (const anchorX of xs) {
    const x = Math.min(maxX, Math.max(minX, anchorX));
    for (const anchorY of ys) {
      const y = Math.min(maxY, Math.max(minY, anchorY));
      const score = (x - centerX) ** 2 + (y - centerY) ** 2;
      if (score < distance && clear(x, y, 3)) {
        distance = score;
        best = { x: x - left, y: y - top };
      }
    }
  }
  return best;
}

/** React callback ref on the primary interactive piece only. Reposition the
 * label, never the piece, camera or condition badges. */
export function watchPhoneName(name: HTMLSpanElement) {
  const token = name.parentElement;
  const board = name.closest(".scene-board");
  const viewport = name.closest(".scene-viewport");
  const table = name.closest(".table-area");
  if (!token || !board || !viewport || !table) return;

  const phone = matchMedia("(max-width: 640px) and (orientation: portrait)");
  const track = () => {
    if (!phone.matches) return;
    let offset = rest;
    let pending = 0;
    const controls = ".map-layer-dock, .scene-canvas-tools, .initiative-strip";
    const badges = ".token-conditions, .token-hp, .token-lock, .token-elevation, .token-resize-corner";
    const measure = () => {
      pending = 0;
      const rect = name.getBoundingClientRect();
      const map = board.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const frame = {
        left: Math.max(map.left, view.left), top: Math.max(map.top, view.top),
        right: Math.min(map.right, view.right), bottom: Math.min(map.bottom, view.bottom),
      };
      const obstacles = [...table.querySelectorAll(controls), ...token.querySelectorAll(badges)];
      // Remove the previous translation from the read so scrolling back
      // restores the original anchor without a forced write before layout.
      offset = phoneNameOffset({
        left: rect.left - offset.x, top: rect.top - offset.y, width: rect.width, height: rect.height,
      }, token.getBoundingClientRect(), frame, obstacles.map(node => node.getBoundingClientRect()));
      const translate = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : "";
      if (name.style.translate !== translate) name.style.translate = translate;
    };
    const schedule = () => { if (!pending) pending = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    for (const node of [board, viewport, name, token, ...table.querySelectorAll(controls)]) resize.observe(node);
    const move = new MutationObserver(schedule);
    move.observe(token, { attributes: true, attributeFilter: ["style", "data-phone-name"], childList: true });
    // Board actions and the initiative strip may appear after the piece.
    if (viewport.parentElement) move.observe(viewport.parentElement, { childList: true });
    viewport.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      resize.disconnect();
      move.disconnect();
      viewport.removeEventListener("scroll", schedule);
      cancelAnimationFrame(pending);
      name.style.translate = "";
    };
  };
  let stop = track();
  const rotate = () => { stop?.(); stop = track(); };
  phone.addEventListener("change", rotate);
  return () => {
    phone.removeEventListener("change", rotate);
    stop?.();
  };
}
