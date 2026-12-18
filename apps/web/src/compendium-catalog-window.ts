export const COMPENDIUM_CATALOG_WINDOW_SIZE = 40;

export function compendiumCatalogWindow<T>(entries: readonly T[], requestedPage: number, windowSize = COMPENDIUM_CATALOG_WINDOW_SIZE) {
  const safeWindowSize = Math.max(1, Math.floor(windowSize));
  const pageCount = Math.max(1, Math.ceil(entries.length / safeWindowSize));
  const page = Math.min(Math.max(0, Math.floor(requestedPage)), pageCount - 1);
  const start = page * safeWindowSize;
  const end = Math.min(entries.length, start + safeWindowSize);
  return { items: entries.slice(start, end), page, pageCount, start, end };
}
