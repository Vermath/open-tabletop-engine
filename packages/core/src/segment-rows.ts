/** A movement field checks hundreds of local steps against the same map.
 * Keep items in source order so terrain and polygon intersections remain
 * deterministic. Each row also holds the next two rows. This lets a step
 * straddle boundaries without assembling or deduplicating candidate lists. */
export function segmentRows<T>(
  items: readonly T[],
  verticalSpan: (item: T) => [number, number],
  padding: number,
): ((y1: number, y2: number) => readonly T[]) | undefined {
  if (items.length < 32) return;
  const spans = items.map(verticalSpan);
  let top = Infinity, bottom = -Infinity;
  for (const [a, b] of spans) {
    top = Math.min(top, a, b);
    bottom = Math.max(bottom, a, b);
  }
  top -= padding;
  bottom += padding;
  const count = Math.min(40, Math.ceil(Math.sqrt(items.length * 2)));
  const scale = count / (bottom - top);
  if (!Number.isFinite(scale) || scale <= 0) return;
  const at = (y: number) => Math.min(count - 1, Math.max(0, Math.floor((y - top) * scale)));
  const rows = Array.from({ length: count }, (): T[] => []);
  let slots = items.length * 6;
  for (let i = 0; i < spans.length; i++) {
    const [a, b] = spans[i]!;
    const first = Math.max(0, at(Math.min(a, b) - padding) - 2);
    const last = at(Math.max(a, b) + padding);
    // Very tall overlapping segments are cheaper to test directly. Always
    // abandon the entire index when the storage limit would be exceeded.
    if ((slots -= last - first + 1) < 0) return;
    for (let row = first; row <= last; row++) rows[row]!.push(items[i]!);
  }
  const none: T[] = [];
  return (y1, y2) => {
    const low = Math.min(y1, y2);
    const high = Math.max(y1, y2);
    if (high < top || low > bottom) return none;
    const first = at(low);
    return at(high) - first <= 2 ? rows[first]! : items;
  };
}
