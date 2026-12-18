export function countBy<T>(
  items: readonly T[],
  keyForItem: (item: T) => string,
): Record<string, number> {
  return Object.fromEntries(countMapBy(items, keyForItem));
}

export function countMapBy<T>(
  items: readonly T[],
  keyForItem: (item: T) => string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyForItem(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function topCountEntries(
  counts: Record<string, number>,
  limit: number,
): Array<{ code: string; count: number }> {
  return Object.entries(counts)
    .sort(
      (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
    )
    .slice(0, limit)
    .map(([code, count]) => ({ code, count }));
}
