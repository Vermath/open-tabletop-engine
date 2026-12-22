import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocale, preferredLocale, t } from "./i18n.js";
import { es } from "./locales/es.js";
import { englishSource } from "./source-text.js";

const root = import.meta.dirname;
const sources = readdirSync(root).filter((name) => /\.tsx?$/.test(name) && !/\.test\.|\.d\.ts$|^(i18n|source-text)\.ts$/.test(name))
  .map((name) => readFileSync(join(root, name), "utf8"));
const used = new Set(sources.flatMap((source) => [...source.matchAll(/\bt\(("(?:[^"\\]|\\.)*")/g)].map((match) => JSON.parse(match[1]!) as string)));
const slots = (text: string) => [...text.matchAll(/\{\d\}/g)].map(([slot]) => slot).sort();

afterEach(() => loadLocale("en"));

describe("translations", () => {
  it("has Spanish for every marked string", () => {
    expect(used.size).toBeGreaterThan(1_000);
    expect([...used].filter((text) => !Object.hasOwn(es, text))).toEqual([]);
  });

  it("keeps every value a sentence needs", () => {
    expect(Object.entries(es).filter(([text, message]) => slots(text).join() !== slots(message).join())).toEqual([]);
  });

  it("drops translations nothing shows any more", () => {
    // Table labels are written once and translated where they are shown. Skills and abilities come from the rules package.
    const rules = readFileSync(join(root, "../../../packages/system-sdk/src/dnd-check-proficiencies.ts"), "utf8");
    const text = [...sources, rules].join("\n");
    const listed = (label: string) => [`"${label}"`, `: ${label}`, `${label.toLowerCase()}`].some((form) => text.includes(form));
    expect(Object.keys(es).filter((label) => !used.has(label) && !listed(label))).toEqual([]);
  });

  it("fills in values and falls back to English", async () => {
    expect(t("Round {0}", 3)).toBe("Round 3");
    expect(t("Save##roll")).toBe("Save");
    await loadLocale("es");
    expect(t("Round {0}", 3)).toBe("Ronda 3");
    expect(t("{0} of {1}", 2, null)).toBe("2 de ");
    expect(t("Ember Hound")).toBe("Ember Hound");
    expect(t("toString")).toBe("toString");
  });

  it("follows a saved choice, then the browser", () => {
    expect(preferredLocale(null, ["fr-FR", "es-MX", "en"])).toBe("es");
    expect(preferredLocale("en", ["es-ES"])).toBe("en");
    expect(preferredLocale("toString", ["de"])).toBe("en");
  });

  it("restores the English source for wiring tests", () => {
    expect(englishSource('<b title={t("Hi")}>{t("{0} of {1}", a, f(b, "x"))}</b>')).toBe('<b title="Hi">{a} of {f(b, "x")}</b>');
    expect(englishSource('x ? t("Yes") : t("{0} no", n)')).toBe('x ? "Yes" : `${n} no`');
  });
});
