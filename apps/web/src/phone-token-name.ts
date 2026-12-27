import type { BoardRect } from "./board-canvas-geometry.js";

type Bounds = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;
const rest = { x: 0, y: 0 };

/** Preserve a clear CSS anchor. Otherwise find the closest open space in the
 * visible part of the map. All inputs are in screen pixels, including at zoom. */
export function phoneNameOffset(name: BoardRect, token: Bounds, frame: Bounds, obstacles: Bounds[], pieces: Bounds[] = []) {
  const { left, top, width, height } = name;
  const minX = frame.left + 2, maxX = frame.right - width - 2;
  const minY = frame.top + 2, maxY = frame.bottom - height - 2;
  if (!width || !height || maxX < minX || maxY < minY ||
    token.right <= frame.left || token.left >= frame.right || token.bottom <= frame.top || token.top >= frame.bottom) return rest;

  const visible = (b: Bounds) => b.right > b.left && b.bottom > b.top &&
    b.right > frame.left && b.bottom > frame.top && b.left < frame.right && b.top < frame.bottom;
  const fixed = [token, ...obstacles.filter(visible)];
  const blocked = [...fixed, ...pieces.filter(visible)];
  if (left >= minX && left <= maxX && top >= minY && top <= maxY && blocked.every(b =>
    left + width + 1 <= b.left || top + height + 1 <= b.top || left >= b.right + 1 || top >= b.bottom + 1)) return rest;

  // Scan the open spans along the edges of the obstacles. On a packed map,
  // keep the selected token, its badges and controls clear, then cover as
  // few neighbours as possible. A sweep avoids testing every x/y/box triple.
  const centerX = (token.left + token.right - width) / 2;
  const centerY = (token.top + token.bottom - height) / 2;
  const forbidden = blocked.length; // More than the total possible neighbour hits.
  let best = rest;
  let fewest = Infinity, distance = Infinity;
  for (const gap of [3, 0]) {
    const rows = new Set([minY, maxY, Math.min(maxY, Math.max(minY, centerY))]);
    const edges = blocked.flatMap((box, index) => {
      const above = box.top - height - gap, below = box.bottom + gap;
      if (above > minY && above < maxY) rows.add(above);
      if (below > minY && below < maxY) rows.add(below);
      const weight = index < fixed.length ? forbidden : 1;
      return [{ x: box.left - width - gap, above, below, delta: weight },
        { x: box.right + gap, above, below, delta: -weight }];
    }).sort((a, b) => a.x - b.x || a.delta - b.delta);
    for (const y of rows) {
      let start = minX, hits = 0;
      const consider = (end: number) => {
        if (start > end || hits >= forbidden || hits > fewest) return;
        const x = Math.min(end, Math.max(start, centerX));
        const score = (x - centerX) ** 2 + (y - centerY) ** 2;
        if (hits < fewest || score < distance) {
          fewest = hits;
          distance = score;
          best = { x: x - left, y: y - top };
        }
      };
      for (const edge of edges) {
        if (edge.x > maxX) break;
        if (y <= edge.above || y >= edge.below) continue;
        consider(edge.x);
        hits += edge.delta;
        start = Math.max(start, edge.x);
      }
      consider(maxX);
    }
    if (fewest === 0) break;
  }
  return best;
}

// Read layout for a bounded set of nearby pieces. Their inline positions are
// map percentages, so panning and zooming do not change the shortlist.
function neighbours(board: HTMLElement, token: HTMLElement, pieces: HTMLElement[]) {
  const limit = 24;
  if (pieces.length <= limit) return pieces;
  const cx = parseFloat(token.style.left) + parseFloat(token.style.width) / 2;
  const cy = parseFloat(token.style.top) + parseFloat(token.style.height) / 2;
  const aspect = board.clientWidth / (board.clientHeight || 1);
  const closest: { node: HTMLElement; distance: number }[] = [];
  for (const node of pieces) {
    const x = parseFloat(node.style.left), y = parseFloat(node.style.top);
    const dx = Math.max(0, x - cx, cx - x - parseFloat(node.style.width));
    const dy = Math.max(0, y - cy, cy - y - parseFloat(node.style.height));
    const distance = (dx * aspect) ** 2 + dy ** 2;
    if (closest.length === limit && distance >= closest[limit - 1]!.distance) continue;
    const index = closest.findIndex(entry => entry.distance > distance);
    closest.splice(index < 0 ? closest.length : index, 0, { node, distance });
    if (closest.length > limit) closest.pop();
  }
  return closest.map(({ node }) => node);
}

// DOMRects include ancestor transforms. CSS offsets and max-width are local
// to the board. Ignore subpixel rounding of the layout dimensions.
const scale = (px: number, layout: number) => layout && px && Math.abs(px - layout) >= 1 ? px / layout : 1;

const mapControls = ".map-layer-dock, .scene-canvas-tools, .initiative-strip, .map-active-area, .toolbar, .tool-more-panel, .map-selection-status";
const badges = ".token-conditions, .token-hp, .token-lock, .token-elevation, .token-resize-corner";

/** React callback ref on the primary interactive piece only. Reposition the
 * label, never the piece, camera or condition badges. */
export function watchPhoneName(name: HTMLSpanElement) {
  return watchActiveName(name, false);
}

export function watchGroupName(name: HTMLSpanElement) {
  return watchActiveName(name, true);
}

function watchActiveName(name: HTMLSpanElement, grouped: boolean) {
  const token = name.parentElement;
  const board = name.closest<HTMLElement>(".scene-board");
  const viewport = name.closest(".scene-viewport");
  const table = name.closest(".table-area");
  if (!token || !board || !viewport || !table) return;

  const phone = matchMedia("(max-width: 640px) and (orientation: portrait), (max-width: 1040px) and (max-height: 520px) and (orientation: landscape)");
  const track = () => {
    if (!grouped && !phone.matches) return;
    let offset = rest;
    let pending = 0;
    let controls: Element[] = [];
    let pieces: HTMLElement[] | undefined;
    let nearby: HTMLElement[] | undefined;
    const measure = () => {
      pending = 0;
      const rect = name.getBoundingClientRect();
      const map = board.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const frame = {
        left: Math.max(map.left, view.left), top: Math.max(map.top, view.top),
        right: Math.min(map.right, view.right), bottom: Math.min(map.bottom, view.bottom),
      };
      const obstacles = [...controls, ...token.querySelectorAll(badges)];
      pieces ??= Array.from(board.querySelectorAll<HTMLElement>(":scope > .token:not(.layer-map)")).filter(node => node !== token);
      nearby ??= neighbours(board, token, pieces);
      // A grouped selection keeps neighbouring names visible. Keep the
      // active name clear of those labels as well as the pieces themselves.
      for (const piece of nearby) {
        if (!piece.classList.contains("selected")) continue;
        const label = piece.querySelector(".token-nameplate");
        if (label) obstacles.push(label);
      }
      const sx = scale(map.width, board.offsetWidth), sy = scale(map.height, board.offsetHeight);
      // Remove the previous translation from the read so scrolling back
      // restores the original anchor without a forced write before layout.
      const anchor = { left: rect.left - offset.x * sx, top: rect.top - offset.y * sy, width: rect.width, height: rect.height };
      const next = phoneNameOffset(anchor, token.getBoundingClientRect(), frame,
        obstacles.map(node => node.getBoundingClientRect()), nearby.map(node => node.getBoundingClientRect()));
      offset = { x: next.x / sx, y: next.y / sy };
      const maxWidth = Math.floor((frame.right - frame.left - 4) / sx);
      const width = maxWidth > 0 ? `${maxWidth}px` : "";
      if (name.style.getPropertyValue("--phone-name-width") !== width) name.style.setProperty("--phone-name-width", width);
      const translate = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : "";
      if (name.style.translate !== translate) name.style.translate = translate;
    };
    const schedule = () => { if (!pending) pending = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    for (const node of [board, viewport, name, token]) resize.observe(node);
    // The initiative strip, board actions and toolbar can mount after selection.
    const connect = () => {
      for (const control of controls) resize.unobserve(control);
      controls = [...table.querySelectorAll(mapControls)];
      for (const control of controls) resize.observe(control);
      schedule();
    };
    const changes = new MutationObserver(connect);
    changes.observe(table, { childList: true });
    if (viewport.parentElement) changes.observe(viewport.parentElement, { childList: true });
    const move = new MutationObserver(records => {
      for (const { target, type, attributeName } of records) {
        if (target === board) {
          if (type === "childList") pieces = undefined;
        } else if (target instanceof Element && target.parentElement === board && target.classList.contains("token")) {
          // A piece can switch layers without leaving the DOM.
          if (attributeName === "class") pieces = undefined;
        } else continue;
        nearby = undefined;
        schedule();
      }
    });
    move.observe(board, { attributes: true, attributeFilter: ["style", "class", "data-phone-name"], childList: true, subtree: true });
    viewport.addEventListener("scroll", schedule, { passive: true });
    board.addEventListener("transitionend", schedule);
    connect();
    return () => {
      resize.disconnect();
      changes.disconnect();
      move.disconnect();
      viewport.removeEventListener("scroll", schedule);
      board.removeEventListener("transitionend", schedule);
      cancelAnimationFrame(pending);
      name.style.translate = "";
      name.style.removeProperty("--phone-name-width");
    };
  };
  // Adjacent selected labels can overlap even on wide tables.
  if (grouped) return track();
  let stop = track();
  const rotate = () => { stop?.(); stop = track(); };
  phone.addEventListener("change", rotate);
  return () => {
    phone.removeEventListener("change", rotate);
    stop?.();
  };
}
