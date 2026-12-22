/** English is the source text, so an untranslated string is still readable. */
export const locales = { en: "English", es: "Español" } as const;
export type Locale = keyof typeof locales;
type Value = string | number | boolean | null | undefined;

const storageKey = "otte.locale";
let messages: Readonly<Record<string, string>> = {};
let current: Locale = "en";

const isLocale = (value: string): value is Locale => Object.hasOwn(locales, value);

/** A saved choice wins over the browser's own languages. */
export function preferredLocale(saved: string | null, languages: readonly string[]): Locale {
  if (saved && isLocale(saved)) return saved;
  return languages.map((language) => language.slice(0, 2).toLowerCase()).find(isLocale) ?? "en";
}

export const locale = () => current;

/** Dates follow the browser's region unless the reader picked another language. */
export const dateLocale = (): string | undefined => current === "en" || navigator.language?.startsWith(current) ? undefined : current;

function savedLocale(): string | null {
  try { return window.localStorage.getItem(storageKey); } catch { return null; }
}

/** Load the words before the first render. The interface never switches language halfway. */
export async function loadLocale(next = preferredLocale(savedLocale(), navigator.languages ?? [])): Promise<void> {
  try {
    messages = next === "en" ? {} : (await import("./locales/es.js")).es;
    current = next;
  } catch {
    // Offline before the words were cached: English still works.
    messages = {};
    current = "en";
  }
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

export function chooseLocale(next: Locale): void {
  try { window.localStorage.setItem(storageKey, next); } catch { /* This visit keeps its current language. */ }
  window.location.reload();
}

/**
 * Translate English source text. `{0}` and `{1}` are replaced by the values that follow it.
 * Add `##` and a note when one English word needs two translations: `Save##roll`.
 */
export function t(text: string, ...values: Value[]): string {
  const message = Object.hasOwn(messages, text) ? messages[text]! : text.split("##", 1)[0]!;
  return values.length ? message.replace(/\{(\d)\}/g, (_, index: string) => {
    const value = values[Number(index)];
    return value === null || value === undefined || typeof value === "boolean" ? "" : String(value);
  }) : message;
}
