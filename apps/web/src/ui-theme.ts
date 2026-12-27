import { tableStorageKey } from "./table-path.js";

export type UiTheme = "midnight" | "ember";

export const uiThemeStorageKey = tableStorageKey("otte:uiTheme");

const uiThemes: readonly UiTheme[] = ["midnight", "ember"];

export function isUiTheme(value: unknown): value is UiTheme {
  return typeof value === "string" && (uiThemes as readonly string[]).includes(value);
}

export function initialUiTheme(read: (key: string) => string | null): UiTheme {
  try {
    const stored = read(uiThemeStorageKey);
    return isUiTheme(stored) ? stored : "midnight";
  } catch {
    return "midnight";
  }
}

export function nextUiTheme(current: UiTheme): UiTheme {
  return current === "midnight" ? "ember" : "midnight";
}

export function uiThemeLabel(theme: UiTheme): string {
  return theme === "midnight" ? "Midnight" : "Ember";
}

/** Keep installed app chrome and the page on the same surface, including
 * before sign-in and when only the offline shell can load. */
export function applyUiTheme(theme: UiTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    const surface = getComputedStyle(root).getPropertyValue("--surface-1").trim();
    if (surface) meta.content = surface;
  }
}

export function restoreUiTheme() {
  applyUiTheme(initialUiTheme(key => localStorage.getItem(key)));
}
